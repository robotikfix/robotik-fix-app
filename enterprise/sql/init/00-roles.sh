#!/bin/bash
# Robotik Enterprise — one-time database bootstrap (run by the PostgreSQL superuser).
# The official postgres Docker image runs this automatically on first start
# (it is mounted into /docker-entrypoint-initdb.d). On a server without Docker, run:
#   sudo -u postgres env RF_OWNER_PASSWORD=... RF_APP_PASSWORD=... RF_JOBS_PASSWORD=... RF_DB=robotik bash 00-roles.sh
#
# Three roles, none of them superuser and none allowed to bypass row-level security:
#   robotik_owner  owns the tables; used ONLY to run migrations (Flyway, at API start-up)
#   robotik_app    the Java API; every query runs inside one organisation (row-level security)
#   robotik_jobs   the Python background jobs; same rules, one organisation at a time
set -euo pipefail
: "${RF_OWNER_PASSWORD:?set RF_OWNER_PASSWORD}"
: "${RF_APP_PASSWORD:?set RF_APP_PASSWORD}"
: "${RF_JOBS_PASSWORD:?set RF_JOBS_PASSWORD}"
DB="${RF_DB:-${POSTGRES_DB:-robotik}}"
PSQL=(psql -v ON_ERROR_STOP=1 --username "${POSTGRES_USER:-postgres}")

"${PSQL[@]}" --dbname postgres <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'robotik_owner') THEN
    CREATE ROLE robotik_owner LOGIN NOSUPERUSER NOCREATEROLE NOBYPASSRLS PASSWORD '${RF_OWNER_PASSWORD}';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'robotik_app') THEN
    CREATE ROLE robotik_app LOGIN NOSUPERUSER NOCREATEROLE NOBYPASSRLS PASSWORD '${RF_APP_PASSWORD}';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'robotik_jobs') THEN
    CREATE ROLE robotik_jobs LOGIN NOSUPERUSER NOCREATEROLE NOBYPASSRLS PASSWORD '${RF_JOBS_PASSWORD}';
  END IF;
END \$\$;
SQL

if ! "${PSQL[@]}" --dbname postgres -tAc "SELECT 1 FROM pg_database WHERE datname='${DB}'" | grep -q 1; then
  "${PSQL[@]}" --dbname postgres -c "CREATE DATABASE \"${DB}\" OWNER robotik_owner"
fi
"${PSQL[@]}" --dbname "${DB}" <<SQL
ALTER DATABASE "${DB}" OWNER TO robotik_owner;
REVOKE ALL ON DATABASE "${DB}" FROM PUBLIC;
GRANT CONNECT ON DATABASE "${DB}" TO robotik_owner, robotik_app, robotik_jobs;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT ALL ON SCHEMA public TO robotik_owner;
SQL
echo "Robotik roles ready in database ${DB}."
