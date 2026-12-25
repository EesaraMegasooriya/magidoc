-- Comments on a request or a document. Exactly one of request_id / page_id is set; they go when it is deleted.
-- A new table only: no existing row is changed.
CREATE TABLE comments (
    id            UUID PRIMARY KEY,
    collection_id UUID NOT NULL REFERENCES collections (id) ON DELETE CASCADE,
    request_id    UUID REFERENCES api_requests (id) ON DELETE CASCADE,
    page_id       UUID REFERENCES collection_pages (id) ON DELETE CASCADE,
    author_id     UUID REFERENCES users (id) ON DELETE SET NULL,
    body          VARCHAR(4000) NOT NULL,
    created_at    TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at    TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT comments_one_target CHECK ((request_id IS NULL) <> (page_id IS NULL))
);
CREATE INDEX idx_comments_request ON comments (request_id);
CREATE INDEX idx_comments_page ON comments (page_id);
CREATE INDEX idx_comments_collection ON comments (collection_id);
