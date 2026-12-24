package com.magidoc.collection;

import com.magidoc.common.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import lombok.Getter;
import lombok.Setter;

import java.util.UUID;

/** A document (Markdown text) in a collection, at the top level or inside a folder. */
@Entity
@Table(name = "collection_pages")
@Getter
@Setter
public class CollectionPage extends BaseEntity {

    @Column(name = "collection_id", nullable = false)
    private UUID collectionId;

    @Column(name = "folder_id")
    private UUID folderId;

    @Column(nullable = false, length = 200)
    private String name;

    @Column(nullable = false)
    private String content = "";

    @Column(name = "sort_order", nullable = false)
    private int sortOrder;

    /** Optimistic lock: a teammate's save is never silently overwritten. */
    @Version
    @Column(nullable = false)
    private long version;

    @Column(name = "created_by")
    private UUID createdBy;

    @Column(name = "updated_by")
    private UUID updatedBy;
}
