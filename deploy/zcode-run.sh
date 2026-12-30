#!/bin/sh
set -eu
cd "$(dirname "$0")"
export NODE_ENV=production
export PORT="${PORT:-8000}"
export PUBLIC_DIR="$PWD/public"
export MIGRATIONS_DIR="$PWD/migrations"
export PGLITE_SNAPSHOT="$PWD/pglite-snapshot"
export SEED_JSON="$PWD/seed-content.json"
export DATA_DIR="${DATA_DIR:-/data}"
exec node server.mjs
