package com.magidoc.collection;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.magidoc.activity.ActivityService;
import com.magidoc.collection.CollectionDtos.CollectionDetail;
import com.magidoc.collection.CollectionDtos.CollectionDto;
import com.magidoc.collection.CollectionDtos.CollectionSummary;
import com.magidoc.collection.CollectionDtos.CreateCollection;
import com.magidoc.collection.CollectionDtos.CreateFolder;
import com.magidoc.collection.CollectionDtos.ExportCollection;
import com.magidoc.collection.CollectionDtos.ExportItem;
import com.magidoc.collection.CollectionDtos.FolderDto;
import com.magidoc.collection.CollectionDtos.MergeRequest;
import com.magidoc.collection.CollectionDtos.MergeResult;
import com.magidoc.collection.CollectionDtos.OrganizeResult;
import com.magidoc.collection.CollectionDtos.MoveFolder;
import com.magidoc.collection.CollectionDtos.UpdateCollection;
import com.magidoc.collection.CollectionDtos.UpdateFolder;
import com.magidoc.common.ApiException;
import com.magidoc.common.JsonSupport;
import com.magidoc.security.SecurityUtils;
import com.magidoc.workspace.WorkspaceAccessService;
import com.magidoc.workspace.WorkspaceRole;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.interceptor.TransactionAspectSupport;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class CollectionService {

    private static final int MAX_IMPORT_DEPTH = 20;
    private static final String FORMAT_VERSION = "1.0";

    private final ApiCollectionRepository collections;
    private final FolderRepository folders;
    private final ApiRequestRepository requests;
    private final WorkspaceAccessService access;
    private final CollectionMapper mapper;
    private final JsonSupport json;
    private final ActivityService activity;
    private final CollectionSnapshotService snapshots;
    private final CollectionPageRepository pages;
    private final com.magidoc.user.UserRepository users;

    // ---------- Access helpers (shared with other services) ----------

    @Transactional(readOnly = true)
    public ApiCollection loadWithAccess(UUID collectionId, WorkspaceRole min) {
        ApiCollection c = collections.findById(collectionId).orElseThrow(() -> ApiException.notFound("Collection"));
        access.require(c.getWorkspaceId(), min);
        return c;
    }

    // ---------- Collections ----------

    @Transactional(readOnly = true)
    public List<CollectionSummary> list(UUID workspaceId) {
        access.require(workspaceId, WorkspaceRole.VIEWER);
        List<ApiCollection> list = collections.findByWorkspaceIdOrderByNameAsc(workspaceId);
        Map<UUID, Long> counts = new HashMap<>();
        if (!list.isEmpty()) {
            for (Object[] row : requests.countGroupedByCollection(list.stream().map(ApiCollection::getId).toList())) {
                counts.put((UUID) row[0], ((Number) row[1]).longValue());
            }
        }
        return list.stream().map(c -> new CollectionSummary(c.getId(), c.getWorkspaceId(), c.getName(),
                c.getDescription() == null ? "" : c.getDescription(), counts.getOrDefault(c.getId(), 0L),
                c.getUpdatedAt())).toList();
    }

    @Transactional
    public CollectionDto create(UUID workspaceId, CreateCollection req) {
        access.require(workspaceId, WorkspaceRole.EDITOR);
        ApiCollection c = newCollection(workspaceId, req.name().trim(), req.description(), null, null);
        activity.log(workspaceId, SecurityUtils.currentUserId(), "created", "collection", c.getName());
        return mapper.toDto(c);
    }

    @Transactional(readOnly = true)
    public CollectionDetail detail(UUID collectionId) {
        ApiCollection c = loadWithAccess(collectionId, WorkspaceRole.VIEWER);
        return buildDetail(c);
    }

    @Transactional(readOnly = true)
    public CollectionDetail buildDetail(ApiCollection c) {
        List<FolderDto> fs = folders.findByCollectionIdOrderBySortOrderAscCreatedAtAsc(c.getId()).stream()
                .map(mapper::toDto).toList();
        var rs = requests.findByCollectionIdOrderBySortOrderAscCreatedAtAsc(c.getId()).stream()
                .map(mapper::toDto).toList();
        List<CollectionPage> ps = pages.findByCollectionIdOrderBySortOrderAscCreatedAtAsc(c.getId());
        var people = users.mapByIds(ps.stream().map(CollectionPage::getUpdatedBy).filter(Objects::nonNull).distinct().toList());
        return new CollectionDetail(mapper.toDto(c), fs, rs, ps.stream().map(p -> CollectionPageService.toDto(p, people)).toList());
    }

    @Transactional
    public CollectionDto update(UUID collectionId, UpdateCollection req) {
        ApiCollection c = loadWithAccess(collectionId, WorkspaceRole.EDITOR);
        if (req.name() != null) c.setName(req.name().trim());
        if (req.description() != null) c.setDescription(req.description());
        if (req.variables() != null) c.setVariables(json.write(requireArray(req.variables(), "variables")));
        if (req.auth() != null) c.setAuth(json.write(req.auth()));
        collections.saveAndFlush(c);
        activity.log(c.getWorkspaceId(), SecurityUtils.currentUserId(), "updated", "collection", c.getName());
        return mapper.toDto(c);
    }

    @Transactional
    public void delete(UUID collectionId) {
        ApiCollection c = loadWithAccess(collectionId, WorkspaceRole.EDITOR);
        collections.delete(c);
        activity.log(c.getWorkspaceId(), SecurityUtils.currentUserId(), "deleted", "collection", c.getName());
    }

    @Transactional
    public CollectionDto duplicate(UUID collectionId) {
        ApiCollection c = loadWithAccess(collectionId, WorkspaceRole.EDITOR);
        ExportCollection exported = export(collectionId);
        ExportCollection copy = new ExportCollection(FORMAT_VERSION, truncate(c.getName() + " Copy", 150),
                exported.description(), exported.variables(), exported.auth(), exported.items());
        return importCollection(c.getWorkspaceId(), copy);
    }

    // ---------- Import / export ----------

    @Transactional(readOnly = true)
    public ExportCollection export(UUID collectionId) {
        ApiCollection c = loadWithAccess(collectionId, WorkspaceRole.VIEWER);
        List<Folder> fs = folders.findByCollectionIdOrderBySortOrderAscCreatedAtAsc(c.getId());
        List<ApiRequest> rs = requests.findByCollectionIdOrderBySortOrderAscCreatedAtAsc(c.getId());

        Map<UUID, List<Folder>> foldersByParent = new HashMap<>();
        for (Folder f : fs) foldersByParent.computeIfAbsent(f.getParentId(), k -> new ArrayList<>()).add(f);
        Map<UUID, List<ApiRequest>> requestsByFolder = new HashMap<>();
        for (ApiRequest r : rs) requestsByFolder.computeIfAbsent(r.getFolderId(), k -> new ArrayList<>()).add(r);
        Map<UUID, List<CollectionPage>> pagesByFolder = new HashMap<>();
        for (CollectionPage p : pages.findByCollectionIdOrderBySortOrderAscCreatedAtAsc(c.getId())) {
            pagesByFolder.computeIfAbsent(p.getFolderId(), k -> new ArrayList<>()).add(p);
        }

        return new ExportCollection(FORMAT_VERSION, c.getName(), c.getDescription(),
                json.readArray(c.getVariables()), json.read(c.getAuth(), mapper.defaultCollectionAuth()),
                exportItems(null, foldersByParent, requestsByFolder, pagesByFolder));
    }

    /** Folders, then documents, then requests — the order the sidebar shows. */
    private List<ExportItem> exportItems(UUID parentId, Map<UUID, List<Folder>> foldersByParent,
                                         Map<UUID, List<ApiRequest>> requestsByFolder,
                                         Map<UUID, List<CollectionPage>> pagesByFolder) {
        List<ExportItem> items = new ArrayList<>();
        for (Folder f : foldersByParent.getOrDefault(parentId, List.of())) {
            items.add(new ExportItem("folder", f.getName(), f.getDescription(), null, null, null, null, null, null,
                    null, exportItems(f.getId(), foldersByParent, requestsByFolder, pagesByFolder), null, null, null));
        }
        for (CollectionPage p : pagesByFolder.getOrDefault(parentId, List.of())) {
            items.add(new ExportItem("page", p.getName(), null, null, null, null, null, null, null, null, null, null,
                    p.getContent(), null));
        }
        for (ApiRequest r : requestsByFolder.getOrDefault(parentId, List.of())) {
            var dto = mapper.toDto(r);
            items.add(new ExportItem("request", r.getName(), r.getDescription(), r.getMethod(), r.getUrl(),
                    dto.headers(), dto.queryParams(), dto.body(), dto.auth(), dto.examples(), null,
                    r.getIntegrationStatus() == null ? null : r.getIntegrationStatus().name(), null,
                    r.getTests() == null ? null : dto.tests()));
        }
        return items;
    }

    static boolean isPage(ExportItem item) {
        return "page".equalsIgnoreCase(item.type());
    }

    private CollectionPage newPage(UUID collectionId, UUID folderId, ExportItem item, String name, int order) {
        CollectionPage p = new CollectionPage();
        p.setCollectionId(collectionId);
        p.setFolderId(folderId);
        p.setName(truncate(name, 200));
        p.setContent(item.content() == null ? "" : item.content());
        p.setSortOrder(order);
        p.setCreatedBy(SecurityUtils.currentUserId());
        p.setUpdatedBy(SecurityUtils.currentUserId());
        return p;
    }

    @Transactional
    public CollectionDto importCollection(UUID workspaceId, ExportCollection data) {
        access.require(workspaceId, WorkspaceRole.EDITOR);
        if (data == null || data.name() == null || data.name().isBlank()) {
            throw ApiException.badRequest("Collection name is required");
        }
        ApiCollection c = newCollection(workspaceId, truncate(data.name().trim(), 150), data.description(),
                data.variables() != null && data.variables().isArray() ? json.write(data.variables()) : null,
                data.auth() != null && data.auth().isObject() ? json.write(data.auth()) : null);
        importItems(c.getId(), null, data.items(), 0);
        activity.log(workspaceId, SecurityUtils.currentUserId(), "imported", "collection", c.getName());
        return mapper.toDto(c);
    }

    private void importItems(UUID collectionId, UUID parentId, List<ExportItem> items, int depth) {
        if (items == null) return;
        if (depth > MAX_IMPORT_DEPTH) throw ApiException.badRequest("Folders are nested too deeply");
        int order = 0;
        for (ExportItem item : items) {
            if (item == null) continue;
            String name = item.name() == null || item.name().isBlank() ? "Untitled" : item.name().trim();
            if ("folder".equalsIgnoreCase(item.type())) {
                Folder f = new Folder();
                f.setCollectionId(collectionId);
                f.setParentId(parentId);
                f.setName(truncate(name, 150));
                f.setDescription(item.description());
                f.setSortOrder(order++);
                f = folders.save(f);
                importItems(collectionId, f.getId(), item.items(), depth + 1);
            } else if (isPage(item)) {
                pages.save(newPage(collectionId, parentId, item, name, order++));
            } else {
                requests.save(newRequest(collectionId, parentId, item, name, order++));
            }
        }
    }

    private ApiRequest newRequest(UUID collectionId, UUID folderId, ExportItem item, String name, int order) {
        ApiRequest r = new ApiRequest();
        r.setCollectionId(collectionId);
        r.setFolderId(folderId);
        r.setName(truncate(name, 200));
        r.setMethod(RequestService.normalizeMethod(item.method()));
        r.setUrl(truncate(item.url() == null ? "" : item.url(), 4000));
        r.setDescription(item.description());
        r.setHeaders(arrayOrNull(item.headers()));
        r.setQueryParams(arrayOrNull(item.queryParams()));
        r.setBody(item.body() != null && item.body().isObject() ? json.write(item.body()) : null);
        r.setAuth(item.auth() != null && item.auth().isObject() ? json.write(item.auth()) : null);
        r.setExamples(arrayOrNull(item.examples()));
        r.setTests(item.tests() != null && item.tests().isObject() ? json.write(item.tests()) : null);
        r.setIntegrationStatus(IntegrationStatus.parseOrNull(item.integrationStatus()));
        r.setSortOrder(order);
        return r;
    }

    // ---------- Merge ----------

    /** Counts what a merge changed; returned to the client for a summary. */
    private static final class MergeStats {
        int requestsAdded;
        int requestsUpdated;
        int requestsUnchanged;
        int foldersAdded;
        int pagesAdded;
        int pagesUpdated;
        /** Documents of the collection being merged into; each is matched at most once. */
        List<CollectionPage> existingPages = new ArrayList<>();
        Set<UUID> claimedPages = new HashSet<>();
    }

    /** Imports several collections as ONE new collection: the first is imported, the rest are merged into it. */
    @Transactional
    public MergeResult importMerged(UUID workspaceId, MergeRequest req) {
        access.require(workspaceId, WorkspaceRole.EDITOR);
        ExportCollection first = req.collections().get(0);
        String name = req.name() != null && !req.name().isBlank() ? req.name().trim() : first.name();
        CollectionDto created = importCollection(workspaceId, new ExportCollection(FORMAT_VERSION, name,
                first.description(), first.variables(), first.auth(), first.items()));
        ApiCollection c = collections.findById(created.id()).orElseThrow();
        MergeStats stats = new MergeStats();
        stats.requestsAdded = countRequests(first.items());
        stats.foldersAdded = countFolders(first.items());
        for (ExportCollection other : req.collections().subList(1, req.collections().size())) {
            mergeOne(c, other, stats);
        }
        collections.saveAndFlush(c);
        return new MergeResult(mapper.toDto(c), stats.requestsAdded, stats.requestsUpdated, stats.requestsUnchanged,
                stats.foldersAdded, false, null, stats.pagesAdded, stats.pagesUpdated);
    }

    /**
     * Merges collections into an existing one, preserving ids of matched items (open tabs, history and
     * share links keep working). Folders match by name within the same parent; requests are paired by
     * {@link #matchAndApply}. Incoming request content wins; existing collection variable values are kept and
     * new keys added. A restore point is saved first. With dryRun the merge runs, reports, and is rolled back.
     */
    @Transactional
    public MergeResult merge(UUID collectionId, MergeRequest req, boolean dryRun) {
        ApiCollection c = loadWithAccess(collectionId, WorkspaceRole.EDITOR);
        String before = collectionSignature(c);
        CollectionSnapshot restorePoint = dryRun ? null
                : snapshots.capture(c, "Before merging “" + mergeSourceName(req) + "”", true);
        MergeStats stats = new MergeStats();
        for (ExportCollection in : req.collections()) mergeOne(c, in, stats);
        collections.saveAndFlush(c);
        boolean changed = stats.requestsAdded + stats.requestsUpdated + stats.foldersAdded + stats.pagesAdded + stats.pagesUpdated > 0
                || !before.equals(collectionSignature(c));
        MergeResult result = new MergeResult(mapper.toDto(c), stats.requestsAdded, stats.requestsUpdated,
                stats.requestsUnchanged, stats.foldersAdded, dryRun,
                changed && restorePoint != null ? restorePoint.getId() : null, stats.pagesAdded, stats.pagesUpdated);
        if (dryRun) {
            // Preview: the real merge ran inside this transaction; undo every write.
            TransactionAspectSupport.currentTransactionStatus().setRollbackOnly();
            return result;
        }
        if (!changed) {
            snapshots.discard(restorePoint); // nothing to roll back
            return result;
        }
        activity.log(c.getWorkspaceId(), SecurityUtils.currentUserId(), "merged updates into", "collection", c.getName());
        return result;
    }

    private static String collectionSignature(ApiCollection c) {
        return String.join("\u0001", String.valueOf(c.getName()), String.valueOf(c.getDescription()),
                String.valueOf(c.getVariables()), String.valueOf(c.getAuth()));
    }

    private static String mergeSourceName(MergeRequest req) {
        List<String> names = req.collections().stream().filter(Objects::nonNull).map(ExportCollection::name)
                .filter(n -> n != null && !n.isBlank()).toList();
        if (names.isEmpty()) return "imported file";
        return truncate(names.size() == 1 ? names.get(0) : names.get(0) + " + " + (names.size() - 1) + " more", 150);
    }

    private void mergeOne(ApiCollection c, ExportCollection in, MergeStats stats) {
        if (in == null) return;
        if ((c.getDescription() == null || c.getDescription().isBlank()) && in.description() != null && !in.description().isBlank()) {
            c.setDescription(in.description());
        }
        JsonNode mergedVars = mergeVariables(json.readArray(c.getVariables()), in.variables());
        if (!sameContent(json.readArray(c.getVariables()), mergedVars)) c.setVariables(json.write(mergedVars)); // no-op merges stay no-ops
        String existingAuthType = json.readObject(c.getAuth()).path("type").asText("none");
        if ("none".equals(existingAuthType) && in.auth() != null && in.auth().isObject()
                && !"none".equals(in.auth().path("type").asText("none"))) {
            c.setAuth(json.write(in.auth()));
        }

        List<Folder> fs = new ArrayList<>(folders.findByCollectionIdOrderBySortOrderAscCreatedAtAsc(c.getId()));
        List<ApiRequest> rs = new ArrayList<>(requests.findByCollectionIdOrderBySortOrderAscCreatedAtAsc(c.getId()));
        List<Incoming> pending = new ArrayList<>();
        stats.existingPages = new ArrayList<>(pages.findByCollectionIdOrderBySortOrderAscCreatedAtAsc(c.getId()));
        stats.claimedPages = new HashSet<>();
        collectItems(c.getId(), null, in.items(), fs, pending, stats, 0);
        matchAndApply(c.getId(), pending, rs, stats);
    }

    /** An incoming request and the folder it belongs in (resolved/created already). */
    private static final class Incoming {
        final ExportItem item;
        final String name;
        final String method;
        final UUID folderId;
        final String key;

        Incoming(ExportItem item, String name, String method, UUID folderId) {
            this.item = item;
            this.name = name;
            this.method = method;
            this.folderId = folderId;
            this.key = endpointKey(method, item.url());
        }
    }

    /** Walks the incoming tree: folders are matched by name under the same parent (or created); requests are queued. */
    private void collectItems(UUID collectionId, UUID parentId, List<ExportItem> items, List<Folder> fs,
                              List<Incoming> pending, MergeStats stats, int depth) {
        if (items == null) return;
        if (depth > MAX_IMPORT_DEPTH) throw ApiException.badRequest("Folders are nested too deeply");
        for (ExportItem item : items) {
            if (item == null) continue;
            String name = item.name() == null || item.name().isBlank() ? "Untitled" : item.name().trim();
            if ("folder".equalsIgnoreCase(item.type())) {
                String folderName = truncate(name, 150);
                Folder folder = fs.stream()
                        .filter(f -> Objects.equals(f.getParentId(), parentId) && f.getName().equalsIgnoreCase(folderName))
                        .findFirst().orElse(null);
                if (folder == null) {
                    folder = new Folder();
                    folder.setCollectionId(collectionId);
                    folder.setParentId(parentId);
                    folder.setName(folderName);
                    folder.setDescription(item.description());
                    folder.setSortOrder((int) fs.stream().filter(f -> Objects.equals(f.getParentId(), parentId)).count());
                    folder = folders.save(folder);
                    fs.add(folder);
                    stats.foldersAdded++;
                } else if ((folder.getDescription() == null || folder.getDescription().isBlank())
                        && item.description() != null && !item.description().isBlank()) {
                    folder.setDescription(item.description());
                }
                collectItems(collectionId, folder.getId(), item.items(), fs, pending, stats, depth + 1);
            } else if (isPage(item)) {
                mergePage(collectionId, parentId, item, truncate(name, 200), stats);
            } else {
                pending.add(new Incoming(item, truncate(name, 200), RequestService.normalizeMethod(item.method()), parentId));
            }
        }
    }

    /** A document matches an unclaimed document with the same name in the same folder; incoming content wins. */
    private void mergePage(UUID collectionId, UUID folderId, ExportItem item, String name, MergeStats stats) {
        CollectionPage match = stats.existingPages.stream()
                .filter(p -> !stats.claimedPages.contains(p.getId()) && Objects.equals(p.getFolderId(), folderId)
                        && p.getName().trim().equalsIgnoreCase(name))
                .findFirst().orElse(null);
        if (match != null) {
            stats.claimedPages.add(match.getId());
            if (item.content() != null && !item.content().equals(match.getContent())) {
                match.setContent(item.content());
                match.setUpdatedBy(SecurityUtils.currentUserId());
                pages.save(match);
                stats.pagesUpdated++;
            }
            return;
        }
        int order = stats.existingPages.stream().filter(p -> Objects.equals(p.getFolderId(), folderId))
                .mapToInt(CollectionPage::getSortOrder).max().orElse(-1) + 1;
        CollectionPage created = pages.save(newPage(collectionId, folderId, item, name, order));
        stats.existingPages.add(created);
        stats.claimedPages.add(created.getId());
        stats.pagesAdded++;
    }

    /**
     * Pairs incoming requests with existing ones. Each existing request is used at most once, and stronger evidence is
     * applied to the whole file before weaker evidence is considered:
     * <ol>
     *   <li>same folder + method + name + URL</li>
     *   <li>same folder + method + name (it was edited, e.g. its URL changed)</li>
     *   <li>same folder + method + URL, only when exactly one existing and one incoming request share it (a rename)</li>
     *   <li>any folder + method + name + URL, only when exactly one existing request has all three</li>
     * </ol>
     * Everything else is added as a new request, so two different requests that happen to share a URL
     * (e.g. several uploads to the same endpoint) are never merged into one.
     */
    private void matchAndApply(UUID collectionId, List<Incoming> pending, List<ApiRequest> rs, MergeStats stats) {
        Map<Incoming, ApiRequest> matches = new IdentityHashMap<>();
        Set<UUID> claimed = new HashSet<>();

        // 1 + 2: same folder, same method and name (exact URL first)
        for (boolean exactUrl : new boolean[]{true, false}) {
            for (Incoming in : pending) {
                if (matches.containsKey(in)) continue;
                rs.stream()
                        .filter(r -> !claimed.contains(r.getId()) && Objects.equals(r.getFolderId(), in.folderId)
                                && r.getMethod().equals(in.method) && r.getName().equalsIgnoreCase(in.name)
                                && (!exactUrl || Objects.equals(in.key, endpointKey(r.getMethod(), r.getUrl()))))
                        .findFirst()
                        .ifPresent(r -> {
                            matches.put(in, r);
                            claimed.add(r.getId());
                        });
            }
        }

        // 3: same folder + URL, unambiguous on both sides
        for (Incoming in : pending) {
            if (matches.containsKey(in) || in.key == null) continue;
            long incomingSharing = pending.stream()
                    .filter(o -> !matches.containsKey(o) && Objects.equals(o.folderId, in.folderId) && in.key.equals(o.key))
                    .count();
            List<ApiRequest> cands = rs.stream()
                    .filter(r -> !claimed.contains(r.getId()) && Objects.equals(r.getFolderId(), in.folderId)
                            && in.key.equals(endpointKey(r.getMethod(), r.getUrl())))
                    .toList();
            if (incomingSharing == 1 && cands.size() == 1) {
                matches.put(in, cands.get(0));
                claimed.add(cands.get(0).getId());
            }
        }

        // 4: moved between folders, identified by method + name + URL together
        for (Incoming in : pending) {
            if (matches.containsKey(in) || in.key == null) continue;
            List<ApiRequest> cands = rs.stream()
                    .filter(r -> !claimed.contains(r.getId()) && r.getMethod().equals(in.method)
                            && r.getName().equalsIgnoreCase(in.name) && in.key.equals(endpointKey(r.getMethod(), r.getUrl())))
                    .toList();
            if (cands.size() == 1) {
                matches.put(in, cands.get(0));
                claimed.add(cands.get(0).getId());
            }
        }

        for (Incoming in : pending) {
            ApiRequest match = matches.get(in);
            if (match != null) {
                if (applyIncoming(match, in.item, in.name)) stats.requestsUpdated++;
                else stats.requestsUnchanged++;
            } else {
                int order = (int) rs.stream().filter(r -> Objects.equals(r.getFolderId(), in.folderId)).count();
                ApiRequest created = requests.save(newRequest(collectionId, in.folderId, in.item, in.name, order));
                rs.add(created);
                stats.requestsAdded++;
            }
        }
    }

    /** Incoming content wins; empty incoming fields never wipe existing data. Examples merge by name. */
    private boolean applyIncoming(ApiRequest r, ExportItem item, String name) {
        String before = signature(r);
        r.setName(truncate(name, 200));
        if (item.url() != null && !item.url().isBlank()) r.setUrl(truncate(item.url(), 4000));
        if (item.description() != null && !item.description().isBlank()) r.setDescription(item.description());
        // Only replace JSON fields whose content really differs: each export gives rows fresh ids, and
        // rewriting identical data would churn ids and report false "updates".
        if (item.headers() != null && item.headers().isArray() && !sameContent(json.readArray(r.getHeaders()), item.headers())) {
            r.setHeaders(json.write(item.headers()));
        }
        if (item.queryParams() != null && item.queryParams().isArray()
                && !sameContent(json.readArray(r.getQueryParams()), item.queryParams())) {
            r.setQueryParams(json.write(item.queryParams()));
        }
        // Compare against what the request effectively has (empty = the defaults an export writes out).
        if (item.body() != null && item.body().isObject() && !sameContent(json.read(r.getBody(), mapper.defaultBody()), item.body())) {
            r.setBody(json.write(item.body()));
        }
        if (item.auth() != null && item.auth().isObject() && !sameContent(json.read(r.getAuth(), mapper.defaultRequestAuth()), item.auth())) {
            r.setAuth(json.write(item.auth()));
        }
        if (item.tests() != null && item.tests().isObject()
                && !sameContent(json.read(r.getTests(), mapper.defaultTests()), item.tests())) {
            r.setTests(json.write(item.tests()));
        }
        IntegrationStatus status = IntegrationStatus.parseOrNull(item.integrationStatus());
        if (status != null) r.setIntegrationStatus(status);
        if (item.examples() != null && item.examples().isArray() && !item.examples().isEmpty()) {
            JsonNode existing = json.readArray(r.getExamples());
            Map<String, JsonNode> existingByName = new HashMap<>();
            for (JsonNode ex : existing) existingByName.putIfAbsent(ex.path("name").asText("").toLowerCase(Locale.ROOT), ex);
            ArrayNode merged = json.array();
            Set<String> incomingNames = new HashSet<>();
            for (JsonNode ex : item.examples()) incomingNames.add(ex.path("name").asText("").toLowerCase(Locale.ROOT));
            for (JsonNode ex : existing) {
                if (!incomingNames.contains(ex.path("name").asText("").toLowerCase(Locale.ROOT))) merged.add(ex);
            }
            for (JsonNode ex : item.examples()) {
                JsonNode old = existingByName.get(ex.path("name").asText("").toLowerCase(Locale.ROOT));
                merged.add(old != null && sameContent(old, ex) ? old : ex); // keep the stored one if identical
            }
            if (!sameContent(existing, merged) || existing.size() != merged.size()) r.setExamples(json.write(merged));
        }
        return !before.equals(signature(r));
    }

    /** Keys that differ between two exports of the same data without meaning anything. */
    private static final Set<String> VOLATILE_KEYS = Set.of("id", "createdAt");

    /** Equal after ignoring row ids/timestamps and treating missing, null and "" alike. */
    static boolean sameContent(JsonNode a, JsonNode b) {
        return normalized(a).equals(normalized(b));
    }

    private static JsonNode normalized(JsonNode n) {
        if (n == null || n.isNull() || n.isMissingNode()) return com.fasterxml.jackson.databind.node.NullNode.instance;
        if (n.isObject()) {
            var out = com.fasterxml.jackson.databind.node.JsonNodeFactory.instance.objectNode();
            n.properties().forEach(e -> {
                JsonNode v = e.getValue();
                if (VOLATILE_KEYS.contains(e.getKey()) || v.isNull() || (v.isTextual() && v.asText().isEmpty())) return;
                out.set(e.getKey(), normalized(v));
            });
            return out;
        }
        if (n.isArray()) {
            ArrayNode out = com.fasterxml.jackson.databind.node.JsonNodeFactory.instance.arrayNode();
            n.forEach(v -> out.add(normalized(v)));
            return out;
        }
        return n;
    }

    /** Everything a merge can change on a request, to tell "updated" from "unchanged". */
    private static String signature(ApiRequest r) {
        return String.join("\u0001", String.valueOf(r.getName()), String.valueOf(r.getUrl()),
                String.valueOf(r.getDescription()), String.valueOf(r.getHeaders()), String.valueOf(r.getQueryParams()),
                String.valueOf(r.getBody()), String.valueOf(r.getAuth()), String.valueOf(r.getExamples()),
                String.valueOf(r.getIntegrationStatus()), String.valueOf(r.getTests()));
    }

    /** Existing values win (they are often environment-specific); new keys are appended. */
    private JsonNode mergeVariables(JsonNode existing, JsonNode incoming) {
        ArrayNode out = json.array();
        Set<String> keys = new HashSet<>();
        if (existing != null && existing.isArray()) {
            for (JsonNode v : existing) {
                out.add(v);
                keys.add(v.path("key").asText());
            }
        }
        if (incoming != null && incoming.isArray()) {
            for (JsonNode v : incoming) {
                String key = v.path("key").asText("");
                if (!key.isBlank() && keys.add(key)) out.add(v);
            }
        }
        return out;
    }

    /** "GET {{baseUrl}}/users" — query string, fragment and trailing slashes are ignored. */
    static String endpointKey(String method, String url) {
        if (url == null || url.isBlank()) return null;
        String u = url.trim();
        int cut = u.length();
        int q = u.indexOf('?');
        int h = u.indexOf('#');
        if (q >= 0) cut = Math.min(cut, q);
        if (h >= 0) cut = Math.min(cut, h);
        u = u.substring(0, cut).replaceAll("/+$", "");
        return u.isEmpty() ? null : method + " " + u;
    }

    private static int countRequests(List<ExportItem> items) {
        if (items == null) return 0;
        return items.stream().filter(Objects::nonNull)
                .mapToInt(i -> "folder".equalsIgnoreCase(i.type()) ? countRequests(i.items()) : isPage(i) ? 0 : 1).sum();
    }

    private static int countFolders(List<ExportItem> items) {
        if (items == null) return 0;
        return items.stream().filter(i -> i != null && "folder".equalsIgnoreCase(i.type()))
                .mapToInt(i -> 1 + countFolders(i.items())).sum();
    }

    // ---------- Organize "Folder/Name" names into folders ----------

    /** Mutable counters for {@link #organizeFolderPaths}. */
    private static final class OrganizeStats {
        int foldersMoved;
        int foldersMerged;
        int foldersCreated;
        int requestsMoved;
    }

    /**
     * Turns names like "External User/Quiz" into real folders inside an existing collection: the folder becomes
     * "Quiz" inside "External User" (created if missing, matched case-insensitively), deeper paths create nested
     * folders, and same-named folders are merged. Entities are moved/renamed in place, so request ids (open tabs,
     * history, examples, share links) are preserved. Safe to run repeatedly.
     */
    @Transactional
    public OrganizeResult organizeFolderPaths(UUID collectionId) {
        ApiCollection c = loadWithAccess(collectionId, WorkspaceRole.EDITOR);
        CollectionSnapshot restorePoint = snapshots.capture(c, "Before organizing into folders", true);
        List<Folder> fs = new ArrayList<>(folders.findByCollectionIdOrderBySortOrderAscCreatedAtAsc(c.getId()));
        List<ApiRequest> rs = new ArrayList<>(requests.findByCollectionIdOrderBySortOrderAscCreatedAtAsc(c.getId()));
        OrganizeStats st = new OrganizeStats();

        for (Folder f : new ArrayList<>(fs)) {
            if (!fs.contains(f)) continue; // already merged into another folder
            List<String> parts = FolderPaths.split(f.getName());
            if (parts == null) {
                String plain = FolderPaths.withoutTrailingSlash(f.getName());
                if (!plain.equals(f.getName())) placeFolder(f, f.getParentId(), plain, fs, rs, st);
                continue;
            }
            UUID parent = ensureFolderChain(c.getId(), f.getParentId(), parts.subList(0, parts.size() - 1), fs, st);
            placeFolder(f, parent, parts.get(parts.size() - 1), fs, rs, st);
        }

        for (ApiRequest r : rs) {
            List<String> parts = FolderPaths.split(r.getName());
            if (parts == null) continue;
            UUID parent = ensureFolderChain(c.getId(), r.getFolderId(), parts.subList(0, parts.size() - 1), fs, st);
            r.setFolderId(parent);
            r.setName(truncate(parts.get(parts.size() - 1), 200));
            r.setSortOrder((int) rs.stream().filter(x -> Objects.equals(x.getFolderId(), parent)).count());
            st.requestsMoved++;
        }

        // Apply moves before any deletes run (folder deletes cascade to whatever is still inside them).
        folders.saveAll(fs);
        requests.saveAll(rs);
        folders.flush();
        requests.flush();

        OrganizeResult result = new OrganizeResult(st.foldersMoved, st.foldersMerged, st.foldersCreated, st.requestsMoved);
        if (result.changed()) {
            collections.saveAndFlush(c); // bump updatedAt
            activity.log(c.getWorkspaceId(), SecurityUtils.currentUserId(), "organized folders in", "collection", c.getName());
        } else {
            snapshots.discard(restorePoint); // nothing changed, nothing to roll back
        }
        return result;
    }

    /** Finds or creates the folder chain {@code segments} below {@code parentId}; returns the last folder's id. */
    private UUID ensureFolderChain(UUID collectionId, UUID parentId, List<String> segments, List<Folder> fs, OrganizeStats st) {
        UUID cursor = parentId;
        for (String seg : segments) {
            final UUID under = cursor;
            Folder found = fs.stream()
                    .filter(x -> Objects.equals(x.getParentId(), under) && x.getName().trim().equalsIgnoreCase(seg))
                    .findFirst().orElse(null);
            if (found == null) {
                found = new Folder();
                found.setCollectionId(collectionId);
                found.setParentId(under);
                found.setName(truncate(seg, 150));
                found.setSortOrder((int) fs.stream().filter(x -> Objects.equals(x.getParentId(), under)).count());
                found = folders.save(found);
                fs.add(found);
                st.foldersCreated++;
            }
            cursor = found.getId();
        }
        return cursor;
    }

    /** Moves {@code f} under {@code parentId} as {@code name}, merging into a same-named sibling if one exists. */
    private void placeFolder(Folder f, UUID parentId, String name, List<Folder> fs, List<ApiRequest> rs, OrganizeStats st) {
        Folder existing = fs.stream()
                .filter(x -> x != f && Objects.equals(x.getParentId(), parentId) && x.getName().trim().equalsIgnoreCase(name.trim()))
                .findFirst().orElse(null);
        if (existing == null) {
            if (!Objects.equals(f.getParentId(), parentId)) {
                f.setSortOrder((int) fs.stream().filter(x -> Objects.equals(x.getParentId(), parentId)).count());
            }
            f.setParentId(parentId);
            f.setName(truncate(name, 150));
            st.foldersMoved++;
        } else {
            mergeFolder(f, existing, fs, rs, st);
        }
    }

    /** Moves everything inside {@code source} into {@code target} (recursively merging sub-folders), then deletes it. */
    private void mergeFolder(Folder source, Folder target, List<Folder> fs, List<ApiRequest> rs, OrganizeStats st) {
        for (ApiRequest r : rs) {
            if (Objects.equals(r.getFolderId(), source.getId())) r.setFolderId(target.getId());
        }
        for (Folder child : new ArrayList<>(fs)) {
            if (!Objects.equals(child.getParentId(), source.getId())) continue;
            Folder dup = fs.stream()
                    .filter(x -> x != child && Objects.equals(x.getParentId(), target.getId())
                            && x.getName().trim().equalsIgnoreCase(child.getName().trim()))
                    .findFirst().orElse(null);
            if (dup != null) mergeFolder(child, dup, fs, rs, st);
            else child.setParentId(target.getId());
        }
        if ((target.getDescription() == null || target.getDescription().isBlank()) && source.getDescription() != null) {
            target.setDescription(source.getDescription());
        }
        fs.remove(source);
        // Persist the moves first so the delete's cascade can't take the moved items with it.
        folders.saveAll(fs);
        requests.saveAll(rs);
        folders.flush();
        requests.flush();
        folders.delete(source);
        folders.flush();
        st.foldersMerged++;
    }

    // ---------- Folders ----------

    @Transactional
    public FolderDto createFolder(UUID collectionId, CreateFolder req) {
        ApiCollection c = loadWithAccess(collectionId, WorkspaceRole.EDITOR);
        if (req.parentId() != null) loadFolderIn(c.getId(), req.parentId());
        Folder f = new Folder();
        f.setCollectionId(c.getId());
        f.setParentId(req.parentId());
        f.setName(req.name().trim());
        f.setDescription(req.description());
        f.setSortOrder((int) folders.countByCollectionId(c.getId()));
        f = folders.saveAndFlush(f);
        activity.log(c.getWorkspaceId(), SecurityUtils.currentUserId(), "created", "folder", f.getName());
        return mapper.toDto(f);
    }

    @Transactional
    public FolderDto updateFolder(UUID folderId, UpdateFolder req) {
        Folder f = loadFolderWithAccess(folderId, WorkspaceRole.EDITOR);
        if (req.name() != null) f.setName(req.name().trim());
        if (req.description() != null) f.setDescription(req.description());
        return mapper.toDto(folders.saveAndFlush(f));
    }

    @Transactional
    public FolderDto moveFolder(UUID folderId, MoveFolder req) {
        Folder f = loadFolderWithAccess(folderId, WorkspaceRole.EDITOR);
        if (req.parentId() != null) {
            loadFolderIn(f.getCollectionId(), req.parentId());
            assertNoCycle(f.getId(), req.parentId());
        }
        f.setParentId(req.parentId());
        if (req.sortOrder() != null) f.setSortOrder(req.sortOrder());
        return mapper.toDto(folders.saveAndFlush(f));
    }

    @Transactional
    public void deleteFolder(UUID folderId) {
        Folder f = loadFolderWithAccess(folderId, WorkspaceRole.EDITOR);
        ApiCollection c = collections.findById(f.getCollectionId()).orElseThrow();
        folders.delete(f);
        activity.log(c.getWorkspaceId(), SecurityUtils.currentUserId(), "deleted", "folder", f.getName());
    }

    Folder loadFolderIn(UUID collectionId, UUID folderId) {
        return folders.findById(folderId)
                .filter(f -> f.getCollectionId().equals(collectionId))
                .orElseThrow(() -> ApiException.badRequest("Folder does not belong to this collection"));
    }

    private Folder loadFolderWithAccess(UUID folderId, WorkspaceRole min) {
        Folder f = folders.findById(folderId).orElseThrow(() -> ApiException.notFound("Folder"));
        loadWithAccess(f.getCollectionId(), min);
        return f;
    }

    private void assertNoCycle(UUID folderId, UUID newParentId) {
        Set<UUID> seen = new HashSet<>();
        UUID cursor = newParentId;
        while (cursor != null) {
            if (cursor.equals(folderId)) throw ApiException.badRequest("A folder can't be moved into itself");
            if (!seen.add(cursor)) break;
            cursor = folders.findById(cursor).map(Folder::getParentId).orElse(null);
        }
    }

    // ---------- helpers ----------

    private ApiCollection newCollection(UUID workspaceId, String name, String description, String variables,
                                        String auth) {
        ApiCollection c = new ApiCollection();
        c.setWorkspaceId(workspaceId);
        c.setName(name);
        c.setDescription(description);
        c.setVariables(variables == null ? "[]" : variables);
        c.setAuth(auth);
        c.setCreatedBy(SecurityUtils.currentUserIdOrNull());
        return collections.saveAndFlush(c);
    }

    private String arrayOrNull(com.fasterxml.jackson.databind.JsonNode node) {
        return node != null && node.isArray() ? json.write(node) : null;
    }

    private static com.fasterxml.jackson.databind.JsonNode requireArray(com.fasterxml.jackson.databind.JsonNode n,
                                                                        String field) {
        if (!n.isArray()) throw ApiException.badRequest(field + " must be an array");
        return n;
    }

    static String truncate(String s, int max) {
        return Objects.requireNonNullElse(s, "").length() > max ? s.substring(0, max) : Objects.requireNonNullElse(s, "");
    }
}
