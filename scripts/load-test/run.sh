#!/usr/bin/env bash
# Load test: starts a SEPARATE database and app on port 8081, fills it with 5,000 requirements,
# measures the answers, then removes everything. The normal app on 8080 and its data are not touched.
# Usage: ./scripts/load-test/run.sh            (from the project folder)
set -euo pipefail
cd "$(dirname "$0")/../.."

NET=ceng413-load-net
DB=ceng413-load-db
APP=ceng413-load-app
PORT=8081
PASS="load-test-only-$RANDOM"   # throwaway, the database is deleted at the end

cleanup() { docker rm -f "$APP" "$DB" >/dev/null 2>&1 || true; docker network rm "$NET" >/dev/null 2>&1 || true; }
trap cleanup EXIT
cleanup

echo "== Building the app image (the same Dockerfile as always)"
docker build -q -t ceng413-tracker:load-test . >/dev/null

echo "== Starting a separate database and app (same limits as compose.yaml: 0.5 CPU, 256 MB)"
docker network create "$NET" >/dev/null
docker run -d --name "$DB" --network "$NET" --memory 256m \
  -e POSTGRES_USER=tracker -e POSTGRES_DB=tracker -e POSTGRES_PASSWORD="$PASS" \
  postgres:17.12-alpine >/dev/null
until docker exec "$DB" pg_isready -h 127.0.0.1 -U tracker >/dev/null 2>&1; do sleep 1; done

docker run -d --name "$APP" --network "$NET" -p "$PORT:8080" --memory 256m --cpus 0.5 --read-only \
  -e DATABASE_URL="postgres://tracker:$PASS@$DB:5432/tracker" -e LOGIN_PASSWORD="$PASS" \
  ceng413-tracker:load-test >/dev/null
until curl -sf "http://127.0.0.1:$PORT/readyz" >/dev/null; do sleep 1; done   # the app creates the tables

echo "== Filling the database"
start=$(date +%s)
docker exec -i "$DB" psql -q -U tracker -d tracker < scripts/load-test/seed.sql
echo "   done in $(( $(date +%s) - start )) s:"
docker exec "$DB" psql -At -U tracker -d tracker -c "
  SELECT '   ' || (SELECT count(*) FROM requirements) || ' requirements, '
       || (SELECT count(*) FROM test_cases) || ' tests, '
       || (SELECT count(*) FROM test_runs) || ' runs, '
       || (SELECT count(*) FROM step_results) || ' step results'"

echo "== Measuring"
LOGIN_PASSWORD="$PASS" node scripts/load-test/measure.mjs "http://127.0.0.1:$PORT"

echo
echo "== Memory used by the app container (limit 256 MB)"
docker stats --no-stream --format '   {{.MemUsage}}' "$APP"
