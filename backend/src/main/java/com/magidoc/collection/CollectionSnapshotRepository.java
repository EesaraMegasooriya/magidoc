package com.magidoc.collection;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface CollectionSnapshotRepository extends JpaRepository<CollectionSnapshot, UUID> {

    List<CollectionSnapshot> findByCollectionIdOrderByCreatedAtDesc(UUID collectionId);

    Optional<CollectionSnapshot> findByIdAndCollectionId(UUID id, UUID collectionId);
}
