#!/usr/bin/env bash
# Roda as migrations + testes num PostgreSQL local (sem Supabase).
# Uso: PGHOST=... PGPORT=... PGUSER=postgres ./supabase/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB=${TEST_DB:-mercado_test}
psql -q -c "drop database if exists $DB" -c "create database $DB"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f tests/00_supabase_stub.sql
for f in migrations/*.sql; do
  out=$(psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$f" 2>&1) || { echo "$out"; echo "ERRO ao aplicar $f"; exit 1; }
  echo "$out" | grep -v -e wal_level -e 'HINT:  Set wal_level' || true
done
psql -v ON_ERROR_STOP=1 -d "$DB" -f tests/01_business_flows.sql
