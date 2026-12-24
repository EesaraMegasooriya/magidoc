package com.magidoc.collection;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface CollectionPageRepository extends JpaRepository<CollectionPage, UUID> {

    List<CollectionPage> findByCollectionIdOrderBySortOrderAscCreatedAtAsc(UUID collectionId);
}
