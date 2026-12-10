#!/bin/bash
# Creates (or updates) the read-only database role the API connects as, so the
# API never uses the Postgres superuser.
#
# Runs automatically on a fresh database: it's mounted into
# /docker-entrypoint-initdb.d, and the "zz-" prefix makes it run after seed.sql.
# On an existing database, run it by hand (it's safe to run repeatedly):
#   docker compose exec db bash /docker-entrypoint-initdb.d/zz-api-readonly-role.sh
#
# Environment:
#   API_DB_PASSWORD  required: password for the API role
#   API_DB_USER      optional: role name (default: bible_reader)
#   POSTGRES_USER, POSTGRES_DB  set by the postgres image
set -euo pipefail

API_DB_USER="${API_DB_USER:-bible_reader}"

if [ -z "${API_DB_PASSWORD:-}" ]; then
  echo "zz-api-readonly-role.sh: API_DB_PASSWORD is not set; add it to .env" >&2
  exit 1
fi

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v api_user="$API_DB_USER" -v api_password="$API_DB_PASSWORD" <<'SQL'
SELECT format('CREATE ROLE %I', :'api_user')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'api_user') \gexec

SELECT format('ALTER ROLE %I WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION',
              :'api_user', :'api_password') \gexec

SELECT format('GRANT CONNECT ON DATABASE %I TO %I', current_database(), :'api_user') \gexec
SELECT format('GRANT USAGE ON SCHEMA public TO %I', :'api_user') \gexec
SELECT format('GRANT SELECT ON ALL TABLES IN SCHEMA public TO %I', :'api_user') \gexec

-- Tables created later (e.g. by migrations run as the superuser) are readable too.
SELECT format('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO %I', :'api_user') \gexec
SQL

echo "zz-api-readonly-role.sh: read-only role '$API_DB_USER' is ready"
