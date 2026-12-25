-- Response tests and "save value from response" rules per request: JSON {assertions: [...], captures: [...]}.
-- NULL means none (existing requests are untouched).
ALTER TABLE api_requests ADD COLUMN tests VARCHAR;
