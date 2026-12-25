package com.magidoc.comment;

import com.magidoc.activity.ActivityService;
import com.magidoc.collection.ApiCollection;
import com.magidoc.collection.ApiRequest;
import com.magidoc.collection.ApiRequestRepository;
import com.magidoc.collection.CollectionPage;
import com.magidoc.collection.CollectionPageRepository;
import com.magidoc.collection.CollectionService;
import com.magidoc.common.ApiException;
import com.magidoc.security.SecurityUtils;
import com.magidoc.user.User;
import com.magidoc.user.UserRepository;
import com.magidoc.workspace.WorkspaceAccessService;
import com.magidoc.workspace.WorkspaceRole;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

/**
 * Team comments on requests and documents. Anyone who can see the collection (viewers too) can read and add comments;
 * authors can delete their own, admins any. Comments are never part of exports, snapshots or public docs.
 */
@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
public class CommentController {

    private final CommentRepository comments;
    private final ApiRequestRepository requests;
    private final CollectionPageRepository pages;
    private final CollectionService collectionService;
    private final WorkspaceAccessService access;
    private final UserRepository users;
    private final ActivityService activity;

    public record CommentDto(UUID id, String body, UUID authorId, String authorName, String authorAvatarColor,
                             String authorAvatar, Instant createdAt) {
    }

    public record CreateComment(@NotBlank @Size(max = 4000) String body) {
    }

    private record Target(ApiCollection collection, UUID requestId, UUID pageId, String name) {
    }

    @GetMapping("/requests/{id}/comments")
    @Transactional(readOnly = true)
    public List<CommentDto> forRequest(@PathVariable UUID id) {
        requestTarget(id);
        return toDtos(comments.findByRequestIdOrderByCreatedAtAsc(id));
    }

    @GetMapping("/pages/{id}/comments")
    @Transactional(readOnly = true)
    public List<CommentDto> forPage(@PathVariable UUID id) {
        pageTarget(id);
        return toDtos(comments.findByPageIdOrderByCreatedAtAsc(id));
    }

    @PostMapping("/requests/{id}/comments")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public CommentDto addToRequest(@PathVariable UUID id, @Valid @RequestBody CreateComment req) {
        return add(requestTarget(id), req);
    }

    @PostMapping("/pages/{id}/comments")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public CommentDto addToPage(@PathVariable UUID id, @Valid @RequestBody CreateComment req) {
        return add(pageTarget(id), req);
    }

    @DeleteMapping("/comments/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    public void delete(@PathVariable UUID id) {
        Comment c = comments.findById(id).orElseThrow(() -> ApiException.notFound("Comment"));
        ApiCollection col = collectionService.loadWithAccess(c.getCollectionId(), WorkspaceRole.VIEWER);
        UUID me = SecurityUtils.currentUserId();
        if (!me.equals(c.getAuthorId())) access.require(col.getWorkspaceId(), WorkspaceRole.ADMIN);
        comments.delete(c);
    }

    private CommentDto add(Target t, CreateComment req) {
        String body = req.body().strip();
        if (body.isEmpty()) throw ApiException.badRequest("Write something first");
        Comment c = new Comment();
        c.setCollectionId(t.collection().getId());
        c.setRequestId(t.requestId());
        c.setPageId(t.pageId());
        c.setAuthorId(SecurityUtils.currentUserId());
        c.setBody(body);
        Comment saved = comments.saveAndFlush(c);
        activity.log(t.collection().getWorkspaceId(), c.getAuthorId(), "commented on",
                t.requestId() != null ? "request" : "document", t.name());
        return toDtos(List.of(saved)).get(0);
    }

    private Target requestTarget(UUID id) {
        ApiRequest r = requests.findById(id).orElseThrow(() -> ApiException.notFound("Request"));
        return new Target(collectionService.loadWithAccess(r.getCollectionId(), WorkspaceRole.VIEWER), r.getId(), null, r.getName());
    }

    private Target pageTarget(UUID id) {
        CollectionPage p = pages.findById(id).orElseThrow(() -> ApiException.notFound("Document"));
        return new Target(collectionService.loadWithAccess(p.getCollectionId(), WorkspaceRole.VIEWER), null, p.getId(), p.getName());
    }

    private List<CommentDto> toDtos(List<Comment> list) {
        Map<UUID, User> authors = users.mapByIds(list.stream().map(Comment::getAuthorId).filter(Objects::nonNull).distinct().toList());
        return list.stream().map(c -> {
            User u = c.getAuthorId() == null ? null : authors.get(c.getAuthorId());
            return new CommentDto(c.getId(), c.getBody(), c.getAuthorId(), u == null ? "Deleted user" : u.getName(),
                    u == null ? null : u.getAvatarColor(), u == null ? null : u.getAvatar(), c.getCreatedAt());
        }).toList();
    }
}
