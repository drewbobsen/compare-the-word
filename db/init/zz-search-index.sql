-- Full-text search support for /api/search, which queries
-- `search_vector @@ plainto_tsquery('english', ...)`.
--
-- Runs automatically on a fresh database (after seed.sql). On an existing
-- database, run it by hand; it's safe to run repeatedly:
--   docker compose exec db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /docker-entrypoint-initdb.d/zz-search-index.sql'
--
-- Adding the column rewrites the verses table and blocks reads of it until it
-- finishes (about a minute or two for ~1M verses), so run it when traffic is low.

ALTER TABLE verses
  ADD COLUMN IF NOT EXISTS search_vector tsvector
  GENERATED ALWAYS AS (to_tsvector('english', text)) STORED;

CREATE INDEX IF NOT EXISTS verses_search_vector_idx ON verses USING GIN (search_vector);

ANALYZE verses;
