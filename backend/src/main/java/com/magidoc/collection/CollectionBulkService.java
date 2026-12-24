package com.magidoc.collection;

import com.magidoc.activity.ActivityService;
import com.magidoc.collection.CollectionDtos.BulkDelete;
import com.magidoc.collection.CollectionDtos.BulkMove;
import com.magidoc.collection.CollectionDtos.BulkResult;
import com.magidoc.collection.CollectionDtos.GroupResult;
import com.magidoc.common.ApiException;
import com.magidoc.security.SecurityUtils;
import com.magidoc.workspace.WorkspaceAccessService;
import com.magidoc.workspace.WorkspaceRole;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Changes to many items at once: moving or deleting a multi-selection, and grouping same-name requests into folders.
 * Every change saves a restore point first, so it can be rolled back from the collection's Restore points.
 */
@Service
@RequiredArgsConstructor
public class CollectionBulkService {

    private final ApiCollectionRepository collections;
    private final FolderRepository folders;
    private final ApiRequestRepository requests;
    private final CollectionPageRepository pages;
    private final WorkspaceAccessService access;
    private final CollectionSnapshotService snapshots;
    private final ActivityService activity;

    /** The collection's items, indexed, plus the selection resolved against them. */
    private record Selection(ApiCollection collection, Map<UUID, Folder> folders, Map<UUID, ApiRequest> requests,
                             Map<UUID, CollectionPage> pages, List<Folder> selectedFolders,
                             List<ApiRequest> selectedRequests, List<CollectionPage> selectedPages) {
    }

    @Transactional
    public BulkResult move(UUID collectionId, BulkMove req) {
        Selection s = select(collectionId, req.requestIds(), req.folderIds(), req.pageIds());
        UUID target = req.targetFolderId();
        if (target != null && !s.folders().containsKey(target)) {
            throw ApiException.badRequest("The destination folder isn't in this collection");
        }
        List<Folder> movingFolders = topMost(s.selectedFolders(), s.folders());
        Set<UUID> movingFolderIds = movingFolders.stream().map(Folder::getId).collect(Collectors.toSet());
        for (Folder f : movingFolders) {
            if (target != null && (target.equals(f.getId()) || isInside(target, Set.of(f.getId()), s.folders()))) {
                throw ApiException.badRequest("“" + f.getName() + "” can't be moved into itself or one of its sub-folders");
            }
        }
        // Requests and documents inside a moving folder travel with it.
        List<ApiRequest> movingRequests = s.selectedRequests().stream()
                .filter(r -> !isInside(r.getFolderId(), movingFolderIds, s.folders())).toList();
        List<CollectionPage> movingPages = s.selectedPages().stream()
                .filter(p -> !isInside(p.getFolderId(), movingFolderIds, s.folders())).toList();

        List<Folder> folderChanges = movingFolders.stream().filter(f -> !Objects.equals(f.getParentId(), target)).toList();
        List<ApiRequest> requestChanges = movingRequests.stream().filter(r -> !Objects.equals(r.getFolderId(), target)).toList();
        List<CollectionPage> pageChanges = movingPages.stream().filter(p -> !Objects.equals(p.getFolderId(), target)).toList();
        if (folderChanges.isEmpty() && requestChanges.isEmpty() && pageChanges.isEmpty()) return new BulkResult(0, 0, 0, null, 0);

        int items = folderChanges.size() + requestChanges.size() + pageChanges.size();
        CollectionSnapshot point = snapshots.capture(s.collection(), "Before moving " + plural(items, "item"), true);
        // Moved items go after everything already in the destination.
        int folderOrder = s.folders().values().stream().filter(f -> Objects.equals(f.getParentId(), target))
                .mapToInt(Folder::getSortOrder).max().orElse(-1) + 1;
        for (Folder f : folderChanges) {
            f.setParentId(target);
            f.setSortOrder(folderOrder++);
        }
        int requestOrder = s.requests().values().stream().filter(r -> Objects.equals(r.getFolderId(), target))
                .mapToInt(ApiRequest::getSortOrder).max().orElse(-1) + 1;
        for (ApiRequest r : requestChanges) {
            r.setFolderId(target);
            r.setSortOrder(requestOrder++);
        }
        int pageOrder = s.pages().values().stream().filter(p -> Objects.equals(p.getFolderId(), target))
                .mapToInt(CollectionPage::getSortOrder).max().orElse(-1) + 1;
        for (CollectionPage p : pageChanges) {
            p.setFolderId(target);
            p.setSortOrder(pageOrder++);
        }
        folders.saveAllAndFlush(folderChanges);
        requests.saveAllAndFlush(requestChanges);
        pages.saveAllAndFlush(pageChanges);
        touch(s.collection(), "moved " + plural(items, "item") + " in");
        return new BulkResult(requestChanges.size(), folderChanges.size(), 0, point.getId(), pageChanges.size());
    }

    @Transactional
    public BulkResult delete(UUID collectionId, BulkDelete req) {
        Selection s = select(collectionId, req.requestIds(), req.folderIds(), req.pageIds());
        List<Folder> deletingFolders = topMost(s.selectedFolders(), s.folders());
        Set<UUID> deletingFolderIds = deletingFolders.stream().map(Folder::getId).collect(Collectors.toSet());
        List<ApiRequest> loose = s.selectedRequests().stream()
                .filter(r -> !isInside(r.getFolderId(), deletingFolderIds, s.folders())).toList();
        List<CollectionPage> loosePages = s.selectedPages().stream()
                .filter(p -> !isInside(p.getFolderId(), deletingFolderIds, s.folders())).toList();
        if (deletingFolders.isEmpty() && loose.isEmpty() && loosePages.isEmpty()) return new BulkResult(0, 0, 0, null, 0);

        // Count everything that goes, including the contents of deleted folders.
        int nestedFolders = (int) s.folders().values().stream()
                .filter(f -> !deletingFolderIds.contains(f.getId()) && isInside(f.getParentId(), deletingFolderIds, s.folders())).count();
        int nestedRequests = (int) s.requests().values().stream()
                .filter(r -> isInside(r.getFolderId(), deletingFolderIds, s.folders())).count();
        int nestedPages = (int) s.pages().values().stream()
                .filter(p -> isInside(p.getFolderId(), deletingFolderIds, s.folders())).count();
        int items = deletingFolders.size() + loose.size() + loosePages.size();
        CollectionSnapshot point = snapshots.capture(s.collection(), "Before deleting " + plural(items, "item"), true);

        requests.deleteAll(loose);
        requests.flush();
        pages.deleteAll(loosePages);
        pages.flush();
        // Deleting a folder cascades (in the database) to its sub-folders, requests and documents.
        folders.deleteAll(deletingFolders);
        folders.flush();
        touch(s.collection(), "deleted " + plural(items, "item") + " from");
        return new BulkResult(loose.size() + nestedRequests, deletingFolders.size() + nestedFolders, nestedRequests,
                point.getId(), loosePages.size() + nestedPages);
    }

    /**
     * Puts requests that share a name (e.g. "Login" GET, POST and PATCH) into one folder with that name, inside the
     * folder they're in now. An existing folder with that name there is reused. Requests already inside a folder of
     * their own name are left alone, so running it again changes nothing.
     */
    @Transactional
    public GroupResult groupSameNames(UUID collectionId) {
        ApiCollection c = editable(collectionId);
        List<Folder> fs = new ArrayList<>(folders.findByCollectionIdOrderBySortOrderAscCreatedAtAsc(c.getId()));
        List<ApiRequest> rs = requests.findByCollectionIdOrderBySortOrderAscCreatedAtAsc(c.getId());
        Map<UUID, Folder> byId = fs.stream().collect(Collectors.toMap(Folder::getId, Function.identity()));

        Map<String, List<ApiRequest>> groups = new LinkedHashMap<>();
        for (ApiRequest r : rs) {
            String name = r.getName().trim();
            Folder parent = r.getFolderId() == null ? null : byId.get(r.getFolderId());
            if (name.isEmpty() || (parent != null && parent.getName().trim().equalsIgnoreCase(name))) continue;
            groups.computeIfAbsent(r.getFolderId() + "\u0001" + name.toLowerCase(Locale.ROOT), k -> new ArrayList<>()).add(r);
        }
        List<List<ApiRequest>> toGroup = groups.values().stream().filter(g -> g.size() > 1).toList();
        if (toGroup.isEmpty()) return new GroupResult(0, 0, 0, null);

        CollectionSnapshot point = snapshots.capture(c, "Before grouping same-name requests", true);
        int created = 0;
        int moved = 0;
        for (List<ApiRequest> group : toGroup) {
            UUID parentId = group.get(0).getFolderId();
            String name = CollectionService.truncate(group.get(0).getName().trim(), 150);
            Folder folder = fs.stream()
                    .filter(f -> Objects.equals(f.getParentId(), parentId) && f.getName().trim().equalsIgnoreCase(name))
                    .findFirst().orElse(null);
            if (folder == null) {
                folder = new Folder();
                folder.setCollectionId(c.getId());
                folder.setParentId(parentId);
                folder.setName(name);
                folder.setSortOrder(fs.stream().filter(f -> Objects.equals(f.getParentId(), parentId))
                        .mapToInt(Folder::getSortOrder).max().orElse(-1) + 1);
                folder = folders.saveAndFlush(folder);
                fs.add(folder);
                created++;
            }
            final UUID folderId = folder.getId();
            int order = rs.stream().filter(r -> Objects.equals(r.getFolderId(), folderId) && !group.contains(r))
                    .mapToInt(ApiRequest::getSortOrder).max().orElse(-1) + 1;
            for (ApiRequest r : group) {
                r.setFolderId(folderId);
                r.setSortOrder(order++);
                moved++;
            }
        }
        requests.saveAllAndFlush(rs);
        touch(c, "grouped same-name requests in");
        return new GroupResult(toGroup.size(), created, moved, point.getId());
    }

    // ---------- helpers ----------

    private ApiCollection editable(UUID collectionId) {
        ApiCollection c = collections.findById(collectionId).orElseThrow(() -> ApiException.notFound("Collection"));
        access.require(c.getWorkspaceId(), WorkspaceRole.EDITOR);
        return c;
    }

    private Selection select(UUID collectionId, List<UUID> requestIds, List<UUID> folderIds, List<UUID> pageIds) {
        ApiCollection c = editable(collectionId);
        Map<UUID, Folder> fs = folders.findByCollectionIdOrderBySortOrderAscCreatedAtAsc(c.getId()).stream()
                .collect(Collectors.toMap(Folder::getId, Function.identity(), (a, b) -> a, LinkedHashMap::new));
        Map<UUID, ApiRequest> rs = requests.findByCollectionIdOrderBySortOrderAscCreatedAtAsc(c.getId()).stream()
                .collect(Collectors.toMap(ApiRequest::getId, Function.identity(), (a, b) -> a, LinkedHashMap::new));
        Map<UUID, CollectionPage> ps = pages.findByCollectionIdOrderBySortOrderAscCreatedAtAsc(c.getId()).stream()
                .collect(Collectors.toMap(CollectionPage::getId, Function.identity(), (a, b) -> a, LinkedHashMap::new));
        Set<UUID> fIds = new HashSet<>(folderIds == null ? List.of() : folderIds);
        Set<UUID> rIds = new HashSet<>(requestIds == null ? List.of() : requestIds);
        Set<UUID> pIds = new HashSet<>(pageIds == null ? List.of() : pageIds);
        if (!fs.keySet().containsAll(fIds) || !rs.keySet().containsAll(rIds) || !ps.keySet().containsAll(pIds)) {
            throw ApiException.badRequest("Some selected items are no longer in this collection. Refresh and try again.");
        }
        // Keep sidebar order.
        return new Selection(c, fs, rs, ps,
                fs.values().stream().filter(f -> fIds.contains(f.getId())).toList(),
                rs.values().stream().filter(r -> rIds.contains(r.getId())).toList(),
                ps.values().stream().filter(p -> pIds.contains(p.getId())).toList());
    }

    /** Selected folders that aren't inside another selected folder. */
    private static List<Folder> topMost(List<Folder> selected, Map<UUID, Folder> all) {
        Set<UUID> ids = selected.stream().map(Folder::getId).collect(Collectors.toSet());
        return selected.stream().filter(f -> !isInside(f.getParentId(), ids, all)).toList();
    }

    /** Whether the folder {@code folderId} is one of {@code ancestors} or nested anywhere below one of them. */
    private static boolean isInside(UUID folderId, Set<UUID> ancestors, Map<UUID, Folder> all) {
        Set<UUID> seen = new HashSet<>();
        UUID cursor = folderId;
        while (cursor != null && seen.add(cursor)) {
            if (ancestors.contains(cursor)) return true;
            Folder f = all.get(cursor);
            cursor = f == null ? null : f.getParentId();
        }
        return false;
    }

    private void touch(ApiCollection c, String action) {
        collections.saveAndFlush(c);
        activity.log(c.getWorkspaceId(), SecurityUtils.currentUserId(), action, "collection", c.getName());
    }

    private static String plural(int n, String word) {
        return n + " " + word + (n == 1 ? "" : "s");
    }
}
