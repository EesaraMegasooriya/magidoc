package com.magidoc.collection;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class CollectionDtos {

    private CollectionDtos() {
    }

    public record CollectionSummary(UUID id, UUID workspaceId, String name, String description,
                                    long requestCount, Instant updatedAt) {
    }

    public record CollectionDto(UUID id, UUID workspaceId, String name, String description, JsonNode variables,
                                JsonNode auth, Instant createdAt, Instant updatedAt) {
    }

    public record FolderDto(UUID id, UUID collectionId, UUID parentId, String name, String description,
                            int sortOrder, Instant updatedAt) {
    }

    public record RequestDto(UUID id, UUID collectionId, UUID folderId, String name, String method, String url,
                             String description, JsonNode headers, JsonNode queryParams, JsonNode body,
                             JsonNode auth, JsonNode examples, int sortOrder, Instant updatedAt,
                             IntegrationStatus integrationStatus, JsonNode tests) {
    }

    public record CollectionDetail(CollectionDto collection, List<FolderDto> folders, List<RequestDto> requests,
                                   List<PageDto> pages) {
    }

    /** A document: Markdown text in the collection tree. version is for conflict-safe saving. */
    public record PageDto(UUID id, UUID collectionId, UUID folderId, String name, String content, int sortOrder,
                          long version, Instant updatedAt, String updatedByName) {
    }

    public record CreatePage(@NotBlank @Size(max = 200) String name, UUID folderId, @Size(max = 500_000) String content) {
    }

    /** version must be the version the client last saw; a mismatch means someone else saved first (409). */
    public record UpdatePage(@Size(min = 1, max = 200) String name, @Size(max = 500_000) String content,
                             @NotNull Long version) {
    }

    public record CreateCollection(@NotBlank @Size(max = 150) String name, String description) {
    }

    public record UpdateCollection(@Size(min = 1, max = 150) String name, String description,
                                   JsonNode variables, JsonNode auth) {
    }

    public record CreateFolder(@NotBlank @Size(max = 150) String name, UUID parentId, String description) {
    }

    public record UpdateFolder(@Size(min = 1, max = 150) String name, String description) {
    }

    public record MoveFolder(UUID parentId, Integer sortOrder) {
    }

    public record CreateApiRequest(@NotBlank @Size(max = 200) String name, UUID folderId, String method,
                                   @Size(max = 4000) String url, String description, JsonNode headers,
                                   JsonNode queryParams, JsonNode body, JsonNode auth, JsonNode tests) {
    }

    public record UpdateApiRequest(@Size(min = 1, max = 200) String name, String method,
                                   @Size(max = 4000) String url, String description, JsonNode headers,
                                   JsonNode queryParams, JsonNode body, JsonNode auth, JsonNode examples,
                                   JsonNode tests) {
    }

    public record MoveApiRequest(UUID folderId, Integer sortOrder) {
    }

    /** status: NOT_STARTED, IN_PROGRESS, INTEGRATED, or null to clear. */
    public record SetIntegrationStatus(String status) {
    }

    /** One or more collections to import as a single collection, or to merge into an existing one. */
    public record MergeRequest(@NotEmpty @Size(max = 20) @Valid List<ExportCollection> collections,
                               @Size(max = 150) String name) {
    }

    /**
     * What a merge did (or, with dryRun, would do). requestsUnchanged = matched but already identical.
     * restorePointId is the automatic restore point taken before the merge (null for a dry run or a no-op).
     */
    public record MergeResult(CollectionDto collection, int requestsAdded, int requestsUpdated, int requestsUnchanged,
                              int foldersAdded, boolean dryRun, UUID restorePointId, int pagesAdded, int pagesUpdated) {
    }

    /** Move a multi-selection into a folder (targetFolderId null = top of the collection). */
    public record BulkMove(@Size(max = 2000) List<UUID> requestIds, @Size(max = 2000) List<UUID> folderIds,
                           UUID targetFolderId, @Size(max = 2000) List<UUID> pageIds) {
    }

    public record BulkDelete(@Size(max = 2000) List<UUID> requestIds, @Size(max = 2000) List<UUID> folderIds,
                             @Size(max = 2000) List<UUID> pageIds) {
    }

    /**
     * requests/folders: how many were moved or deleted (deletes include folder contents; insideFolders = requests that
     * went with a deleted folder). restorePointId is null when nothing changed.
     */
    public record BulkResult(int requests, int folders, int insideFolders, UUID restorePointId, int pages) {
    }

    /** groups: names that had several requests; requestsMoved: requests put into those folders. */
    public record GroupResult(int groups, int foldersCreated, int requestsMoved, UUID restorePointId) {
    }

    public record SnapshotSummary(UUID id, String label, boolean automatic, int folderCount, int requestCount,
                                  String createdByName, Instant createdAt) {
    }

    public record CreateSnapshot(@Size(max = 200) String label) {
    }

    /** backupId: the restore point holding the state from just before this restore (to undo it). */
    public record RestoreResult(UUID collectionId, String name, int folderCount, int requestCount, UUID backupId) {
    }

    /** Outcome of turning "Folder/Name" names into real folders inside an existing collection. */
    public record OrganizeResult(int foldersMoved, int foldersMerged, int foldersCreated, int requestsMoved) {
        public boolean changed() {
            return foldersMoved + foldersMerged + foldersCreated + requestsMoved > 0;
        }
    }

    /** Portable, nested export format ("MagiDoc collection v1"). */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record ExportCollection(String magidoc, @NotBlank @Size(max = 150) String name, String description,
                                   JsonNode variables, JsonNode auth, @Valid List<ExportItem> items) {
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record ExportItem(String type, String name, String description, String method, String url,
                             JsonNode headers, JsonNode queryParams, JsonNode body, JsonNode auth,
                             JsonNode examples, List<ExportItem> items, String integrationStatus, String content,
                             JsonNode tests) {
    }
}
