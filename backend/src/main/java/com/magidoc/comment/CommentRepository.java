package com.magidoc.comment;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface CommentRepository extends JpaRepository<Comment, UUID> {

    List<Comment> findByRequestIdOrderByCreatedAtAsc(UUID requestId);

    List<Comment> findByPageIdOrderByCreatedAtAsc(UUID pageId);
}
