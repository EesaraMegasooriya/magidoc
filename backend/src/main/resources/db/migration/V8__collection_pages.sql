-- Documents: Markdown pages that live in a collection's folder tree next to its requests.
CREATE TABLE collection_pages (
    id            UUID PRIMARY KEY,
    collection_id UUID NOT NULL REFERENCES collections (id) ON DELETE CASCADE,
    folder_id     UUID REFERENCES folders (id) ON DELETE CASCADE,
    name          VARCHAR(200) NOT NULL,
    content       VARCHAR NOT NULL DEFAULT '',
    sort_order    INT NOT NULL DEFAULT 0,
    version       BIGINT NOT NULL DEFAULT 0,
    created_by    UUID REFERENCES users (id) ON DELETE SET NULL,
    updated_by    UUID REFERENCES users (id) ON DELETE SET NULL,
    created_at    TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at    TIMESTAMP WITH TIME ZONE NOT NULL
);
CREATE INDEX idx_collection_pages_collection ON collection_pages (collection_id);
CREATE INDEX idx_collection_pages_folder ON collection_pages (folder_id);
