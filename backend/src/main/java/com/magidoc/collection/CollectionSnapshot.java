package com.magidoc.collection;

import com.magidoc.common.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.Setter;

import java.util.UUID;

@Entity
@Table(name = "collection_snapshots")
@Getter
@Setter
public class CollectionSnapshot extends BaseEntity {

    @Column(name = "collection_id", nullable = false)
    private UUID collectionId;

    @Column(nullable = false, length = 200)
    private String label;

    /** True when MagiDoc took it before a change; false when a person saved it. */
    @Column(nullable = false)
    private boolean automatic;

    /** JSON of {@link CollectionSnapshotService.SnapshotData}. */
    @Column(nullable = false)
    private String data;

    @Column(name = "folder_count", nullable = false)
    private int folderCount;

    @Column(name = "request_count", nullable = false)
    private int requestCount;

    @Column(name = "created_by")
    private UUID createdBy;
}
