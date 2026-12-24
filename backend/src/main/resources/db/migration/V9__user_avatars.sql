-- Illustrated profile pictures: a short avatar code ("v1:<seed>") the web app draws from. NULL = initials.
ALTER TABLE users ADD COLUMN avatar VARCHAR(40);
