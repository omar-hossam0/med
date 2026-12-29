#!/bin/sh
# Runs once on a fresh PostgreSQL data directory.
# Creates APP_DB_NAME when it differs from POSTGRES_DB (for example when the
# application connects to a restored database such as medora_migrated).
#
# The official postgres entrypoint *sources* this file. It must return, not
# exit: an `exit 0` here ends the entrypoint before the real server starts, so
# the container dies right after init and only comes up on the restart.
set -eu

app_db="${APP_DB_NAME:-$POSTGRES_DB}"

if [ "$app_db" = "$POSTGRES_DB" ]; then
  return 0 2>/dev/null || exit 0
fi

if ! psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -tAc "SELECT 1 FROM pg_database WHERE datname = '$app_db'" | grep -q 1; then
  createdb --username "$POSTGRES_USER" "$app_db"
  echo "Created application database: $app_db"
fi
