package com.magidoc.collection;

import com.magidoc.activity.ActivityService;
import com.magidoc.collection.CollectionDtos.CreatePage;
import com.magidoc.collection.CollectionDtos.PageDto;
import com.magidoc.collection.CollectionDtos.UpdatePage;
import com.magidoc.common.ApiException;
import com.magidoc.security.SecurityUtils;
import com.magidoc.user.User;
import com.magidoc.user.UserRepository;
import com.magidoc.workspace.WorkspaceRole;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

/** Documents (Markdown pages) inside collections. Moving and deleting many at once lives in CollectionBulkService. */
@Service
@RequiredArgsConstructor
public class CollectionPageService {

    private final CollectionPageRepository pages;
    private final CollectionService collectionService;
    private final UserRepository users;
    private final ActivityService activity;

    @Transactional
    public PageDto create(UUID collectionId, CreatePage req) {
        ApiCollection c = collectionService.loadWithAccess(collectionId, WorkspaceRole.EDITOR);
        if (req.folderId() != null) collectionService.loadFolderIn(c.getId(), req.folderId());
        CollectionPage p = new CollectionPage();
        p.setCollectionId(c.getId());
        p.setFolderId(req.folderId());
        p.setName(req.name().trim());
        p.setContent(req.content() == null ? "" : req.content());
        p.setSortOrder(pages.findByCollectionIdOrderBySortOrderAscCreatedAtAsc(c.getId()).stream()
                .filter(x -> Objects.equals(x.getFolderId(), req.folderId()))
                .mapToInt(CollectionPage::getSortOrder).max().orElse(-1) + 1); // after the folder's other documents
        UUID me = SecurityUtils.currentUserId();
        p.setCreatedBy(me);
        p.setUpdatedBy(me);
        p = pages.saveAndFlush(p);
        activity.log(c.getWorkspaceId(), me, "created", "document", p.getName());
        return toDto(p, names(List.of(p)));
    }

    @Transactional
    public PageDto update(UUID pageId, UpdatePage req) {
        CollectionPage p = load(pageId);
        ApiCollection c = collectionService.loadWithAccess(p.getCollectionId(), WorkspaceRole.EDITOR);
        if (req.version() != p.getVersion()) {
            throw ApiException.conflict("Someone else saved this document. Reload to see their changes, or overwrite with yours.");
        }
        if (req.name() != null) {
            String name = req.name().trim();
            if (name.isEmpty()) throw ApiException.badRequest("Name can't be empty");
            p.setName(name);
        }
        if (req.content() != null) p.setContent(req.content());
        p.setUpdatedBy(SecurityUtils.currentUserId());
        p = pages.saveAndFlush(p);
        activity.log(c.getWorkspaceId(), SecurityUtils.currentUserId(), "updated", "document", p.getName());
        return toDto(p, names(List.of(p)));
    }

    @Transactional
    public void delete(UUID pageId) {
        CollectionPage p = load(pageId);
        ApiCollection c = collectionService.loadWithAccess(p.getCollectionId(), WorkspaceRole.EDITOR);
        pages.delete(p);
        activity.log(c.getWorkspaceId(), SecurityUtils.currentUserId(), "deleted", "document", p.getName());
    }

    private CollectionPage load(UUID id) {
        return pages.findById(id).orElseThrow(() -> ApiException.notFound("Document"));
    }

    Map<UUID, User> names(Collection<CollectionPage> list) {
        return users.mapByIds(list.stream().map(CollectionPage::getUpdatedBy).filter(Objects::nonNull).distinct().toList());
    }

    static PageDto toDto(CollectionPage p, Map<UUID, User> people) {
        User by = p.getUpdatedBy() == null ? null : people.get(p.getUpdatedBy());
        return new PageDto(p.getId(), p.getCollectionId(), p.getFolderId(), p.getName(), p.getContent(), p.getSortOrder(),
                p.getVersion(), p.getUpdatedAt(), by == null ? null : by.getName());
    }
}
