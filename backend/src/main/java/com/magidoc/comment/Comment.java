package com.magidoc.comment;

import com.magidoc.common.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.Setter;

import java.util.UUID;

/** A team comment on a request or a document. */
@Entity
@Table(name = "comments")
@Getter
@Setter
public class Comment extends BaseEntity {

    @Column(name = "collection_id", nullable = false)
    private UUID collectionId;

    @Column(name = "request_id")
    private UUID requestId;

    @Column(name = "page_id")
    private UUID pageId;

    @Column(name = "author_id")
    private UUID authorId;

    @Column(nullable = false, length = 4000)
    private String body;
}
