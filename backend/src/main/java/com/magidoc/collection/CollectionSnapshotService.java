package com.magidoc.collection;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.magidoc.activity.ActivityService;
import com.magidoc.collection.CollectionDtos.RestoreResult;
import com.magidoc.collection.CollectionDtos.SnapshotSummary;
import com.magidoc.common.ApiException;
import com.magidoc.common.JsonSupport;
import com.magidoc.security.SecurityUtils;
import com.magidoc.user.User;
import com.magidoc.user.UserRepository;
import com.magidoc.workspace.WorkspaceAccessService;
import com.magidoc.workspace.WorkspaceRole;
import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

/**
 * Restore points for collections. A snapshot is a complete copy of the collection (settings, folders and requests
 * with their ids), so restoring puts every item back exactly as it was: open tabs, history links and share links
 * keep working for items that existed then. Restoring first saves the current state, so a restore can be undone too.
 */
@Service
@RequiredArgsConstructor
public class CollectionSnapshotService {

    /** Restore points kept per collection; older ones are removed automatically. */
    static final int KEEP = 25;
    private static final int DATA_VERSION = 3; // 2: documents (pages) included; 3: request tests included

    private final CollectionSnapshotRepository snapshots;
    private final ApiCollectionRepository collections;
    private final FolderRepository folders;
    private final ApiRequestRepository requests;
    private final CollectionPageRepository pages;
    private final WorkspaceAccessService access;
    private final UserRepository users;
    private final JsonSupport json;
    private final JdbcTemplate jdbc;
    private final EntityManager em;
    private final ActivityService activity;

    /** pages is null in restore points saved before documents existed: restoring those leaves documents alone. */
    record SnapshotData(int version, String name, String description, String variables, String auth,
                        List<FolderSnap> folders, List<RequestSnap> requests, List<PageSnap> pages) {
    }

    record PageSnap(UUID id, UUID folderId, String name, String content, int sortOrder) {
    }

    record FolderSnap(UUID id, UUID parentId, String name, String description, int sortOrder) {
    }

    record RequestSnap(UUID id, UUID folderId, String name, String method, String url, String description,
                       String headers, String queryParams, String body, String auth, String examples, int sortOrder,
                       String integrationStatus, String tests) {
    }

    /** Saves the collection's current state. Call inside the changing transaction, before changing anything. */
    @Transactional
    public CollectionSnapshot capture(ApiCollection c, String label, boolean automatic) {
        return capture(c, label, automatic, null);
    }

    private CollectionSnapshot capture(ApiCollection c, String label, boolean automatic, UUID keep) {
        List<Folder> fs = folders.findByCollectionIdOrderBySortOrderAscCreatedAtAsc(c.getId());
        List<ApiRequest> rs = requests.findByCollectionIdOrderBySortOrderAscCreatedAtAsc(c.getId());
        SnapshotData data = new SnapshotData(DATA_VERSION, c.getName(), c.getDescription(), c.getVariables(), c.getAuth(),
                fs.stream().map(f -> new FolderSnap(f.getId(), f.getParentId(), f.getName(), f.getDescription(),
                        f.getSortOrder())).toList(),
                rs.stream().map(r -> new RequestSnap(r.getId(), r.getFolderId(), r.getName(), r.getMethod(), r.getUrl(),
                        r.getDescription(), r.getHeaders(), r.getQueryParams(), r.getBody(), r.getAuth(), r.getExamples(),
                        r.getSortOrder(), r.getIntegrationStatus() == null ? null : r.getIntegrationStatus().name(),
                        // "" (not null) when the request has no tests, so null can only mean "restore point from before tests existed".
                        r.getTests() == null ? "" : r.getTests())).toList(),
                pages.findByCollectionIdOrderBySortOrderAscCreatedAtAsc(c.getId()).stream().map(p -> new PageSnap(p.getId(),
                        p.getFolderId(), p.getName(), p.getContent(), p.getSortOrder())).toList());

        CollectionSnapshot s = new CollectionSnapshot();
        s.setCollectionId(c.getId());
        s.setLabel(CollectionService.truncate(label, 200));
        s.setAutomatic(automatic);
        s.setFolderCount(fs.size());
        s.setRequestCount(rs.size());
        s.setCreatedBy(SecurityUtils.currentUserId());
        try {
            s.setData(json.mapper().writeValueAsString(data));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Could not save a restore point", e);
        }
        s = snapshots.saveAndFlush(s);
        prune(c.getId(), keep);
        return s;
    }

    /** Removes a restore point that turned out to be unnecessary (the change it guarded did nothing). */
    @Transactional
    public void discard(CollectionSnapshot s) {
        snapshots.delete(s);
    }

    private void prune(UUID collectionId, UUID keep) {
        List<CollectionSnapshot> all = snapshots.findByCollectionIdOrderByCreatedAtDesc(collectionId);
        for (int i = KEEP; i < all.size(); i++) {
            if (!all.get(i).getId().equals(keep)) snapshots.delete(all.get(i));
        }
    }

    @Transactional(readOnly = true)
    public List<SnapshotSummary> list(UUID collectionId) {
        ApiCollection c = collections.findById(collectionId).orElseThrow(() -> ApiException.notFound("Collection"));
        access.require(c.getWorkspaceId(), WorkspaceRole.VIEWER);
        List<CollectionSnapshot> all = snapshots.findByCollectionIdOrderByCreatedAtDesc(collectionId);
        Map<UUID, User> people = users.mapByIds(all.stream().map(CollectionSnapshot::getCreatedBy).filter(Objects::nonNull).toList());
        return all.stream().map(s -> summary(s, people)).toList();
    }

    @Transactional
    public SnapshotSummary create(UUID collectionId, String label) {
        ApiCollection c = editable(collectionId);
        String name = label == null || label.isBlank() ? "Restore point" : label.trim();
        CollectionSnapshot s = capture(c, name, false);
        activity.log(c.getWorkspaceId(), SecurityUtils.currentUserId(), "saved a restore point of", "collection", c.getName());
        return summary(s, users.mapByIds(s.getCreatedBy() == null ? List.of() : List.of(s.getCreatedBy())));
    }

    @Transactional
    public RestoreResult restore(UUID collectionId, UUID snapshotId) {
        ApiCollection c = editable(collectionId);
        CollectionSnapshot target = snapshots.findByIdAndCollectionId(snapshotId, collectionId)
                .orElseThrow(() -> ApiException.notFound("Restore point"));
        SnapshotData data;
        try {
            data = json.mapper().readValue(target.getData(), SnapshotData.class);
        } catch (JsonProcessingException e) {
            throw ApiException.badRequest("This restore point can't be read");
        }
        String targetLabel = target.getLabel();
        CollectionSnapshot backup = capture(c, "Before restoring “" + targetLabel + "”", true, target.getId());
        apply(c.getId(), data);
        activity.log(c.getWorkspaceId(), SecurityUtils.currentUserId(), "restored", "collection",
                data.name() + " → " + targetLabel);
        ApiCollection restored = collections.findById(collectionId).orElseThrow();
        return new RestoreResult(restored.getId(), restored.getName(), data.folders().size(), data.requests().size(),
                backup.getId());
    }

    /**
     * Writes the snapshot back with plain SQL so the original ids are kept. Order matters for the foreign keys:
     * missing folders are created first, then everything is updated into place, and only then are items that
     * didn't exist in the snapshot deleted (by then nothing from the snapshot is inside them).
     */
    private void apply(UUID collectionId, SnapshotData data) {
        em.flush();
        em.clear();
        Timestamp now = Timestamp.from(Instant.now());

        Set<UUID> currentFolders = new HashSet<>(jdbc.queryForList(
                "SELECT id FROM folders WHERE collection_id = ?", UUID.class, collectionId));
        Set<UUID> currentRequests = new HashSet<>(jdbc.queryForList(
                "SELECT id FROM api_requests WHERE collection_id = ?", UUID.class, collectionId));
        Set<UUID> snapFolders = new HashSet<>();
        Set<UUID> snapRequests = new HashSet<>();

        for (FolderSnap f : data.folders()) {
            snapFolders.add(f.id());
            if (!currentFolders.contains(f.id())) {
                jdbc.update("INSERT INTO folders (id, collection_id, parent_id, name, description, sort_order, created_at, updated_at) "
                        + "VALUES (?, ?, NULL, ?, ?, ?, ?, ?)", f.id(), collectionId, f.name(), f.description(), f.sortOrder(), now, now);
            }
        }
        for (FolderSnap f : data.folders()) {
            jdbc.update("UPDATE folders SET parent_id = ?, name = ?, description = ?, sort_order = ?, updated_at = ? WHERE id = ?",
                    f.parentId(), f.name(), f.description(), f.sortOrder(), now, f.id());
        }
        for (RequestSnap r : data.requests()) {
            snapRequests.add(r.id());
            if (currentRequests.contains(r.id())) {
                jdbc.update("UPDATE api_requests SET folder_id = ?, name = ?, method = ?, url = ?, description = ?, headers = ?, "
                                + "query_params = ?, body = ?, auth = ?, examples = ?, sort_order = ?, integration_status = ?, "
                                + "tests = CASE WHEN ? THEN tests ELSE ? END, updated_at = ? WHERE id = ?",
                        r.folderId(), r.name(), r.method(), r.url(), r.description(), r.headers(), r.queryParams(), r.body(),
                        r.auth(), r.examples(), r.sortOrder(), r.integrationStatus(),
                        r.tests() == null, emptyToNull(r.tests()), now, r.id());
            } else {
                jdbc.update("INSERT INTO api_requests (id, collection_id, folder_id, name, method, url, description, headers, "
                                + "query_params, body, auth, examples, sort_order, integration_status, tests, created_at, updated_at) "
                                + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                        r.id(), collectionId, r.folderId(), r.name(), r.method(), r.url(), r.description(), r.headers(),
                        r.queryParams(), r.body(), r.auth(), r.examples(), r.sortOrder(), r.integrationStatus(),
                        emptyToNull(r.tests()), now, now);
            }
        }
        for (UUID id : currentRequests) {
            if (!snapRequests.contains(id)) jdbc.update("DELETE FROM api_requests WHERE id = ?", id);
        }
        if (data.pages() != null) {
            Set<UUID> currentPages = new HashSet<>(jdbc.queryForList(
                    "SELECT id FROM collection_pages WHERE collection_id = ?", UUID.class, collectionId));
            Set<UUID> snapPages = new HashSet<>();
            UUID me = SecurityUtils.currentUserId();
            for (PageSnap p : data.pages()) {
                snapPages.add(p.id());
                if (currentPages.contains(p.id())) {
                    // Bump the version so an editor open on the old text sees that it changed.
                    jdbc.update("UPDATE collection_pages SET folder_id = ?, name = ?, content = ?, sort_order = ?, "
                                    + "version = version + 1, updated_by = ?, updated_at = ? WHERE id = ?",
                            p.folderId(), p.name(), p.content(), p.sortOrder(), me, now, p.id());
                } else {
                    jdbc.update("INSERT INTO collection_pages (id, collection_id, folder_id, name, content, sort_order, version, "
                                    + "created_by, updated_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)",
                            p.id(), collectionId, p.folderId(), p.name(), p.content(), p.sortOrder(), me, me, now, now);
                }
            }
            for (UUID id : currentPages) {
                if (!snapPages.contains(id)) jdbc.update("DELETE FROM collection_pages WHERE id = ?", id);
            }
        }
        for (UUID id : currentFolders) {
            if (!snapFolders.contains(id)) jdbc.update("DELETE FROM folders WHERE id = ?", id);
        }
        jdbc.update("UPDATE collections SET name = ?, description = ?, variables = ?, auth = ?, updated_at = ? WHERE id = ?",
                data.name(), data.description(), data.variables(), data.auth(), now, collectionId);
        em.clear();
    }

    private ApiCollection editable(UUID collectionId) {
        ApiCollection c = collections.findById(collectionId).orElseThrow(() -> ApiException.notFound("Collection"));
        access.require(c.getWorkspaceId(), WorkspaceRole.EDITOR);
        return c;
    }

    private static SnapshotSummary summary(CollectionSnapshot s, Map<UUID, User> people) {
        User by = s.getCreatedBy() == null ? null : people.get(s.getCreatedBy());
        return new SnapshotSummary(s.getId(), s.getLabel(), s.isAutomatic(), s.getFolderCount(), s.getRequestCount(),
                by == null ? null : by.getName(), s.getCreatedAt());
    }

    private static String emptyToNull(String s) {
        return s == null || s.isEmpty() ? null : s;
    }
}
