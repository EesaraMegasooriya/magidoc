-- Restore points: a full copy of a collection (folders + requests with their ids) taken before risky changes
-- (merge, organize, restore) or on demand, so a collection can be rolled back exactly.
CREATE TABLE collection_snapshots (
    id             UUID PRIMARY KEY,
    collection_id  UUID NOT NULL REFERENCES collections (id) ON DELETE CASCADE,
    label          VARCHAR(200) NOT NULL,
    automatic      BOOLEAN NOT NULL DEFAULT FALSE,
    data           VARCHAR NOT NULL,
    folder_count   INT NOT NULL DEFAULT 0,
    request_count  INT NOT NULL DEFAULT 0,
    created_by     UUID REFERENCES users (id) ON DELETE SET NULL,
    created_at     TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at     TIMESTAMP WITH TIME ZONE NOT NULL
);
CREATE INDEX idx_collection_snapshots_collection ON collection_snapshots (collection_id, created_at);
