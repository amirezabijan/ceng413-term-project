#!/usr/bin/env bash
# The quality gate. The same script runs on a laptop and in GitHub Actions.
#   ./pipeline.sh              all stages
#   ./pipeline.sh lint sast    only these stages
# Every stage runs, so you see all problems at once. One red stage makes the gate red.
set -u
cd "$(dirname "$0")" || exit 1

TEST_DB=ceng413-test-db
FAILED=()
RESULTS=()

stage_lint() { npm run --silent lint; }

# Needs an empty PostgreSQL database. If none is given, start one in Docker and remove it after.
stage_test() {
  if [ -n "${TEST_DATABASE_URL:-}" ]; then npm test; return; fi
  docker rm -f "$TEST_DB" >/dev/null 2>&1
  docker run -d --name "$TEST_DB" -e POSTGRES_HOST_AUTH_METHOD=trust -p 127.0.0.1:55439:5432 postgres:17.12-alpine >/dev/null || return 1
  local code=1
  for _ in $(seq 30); do
    # -h: during its first start PostgreSQL answers on a local socket before it is really ready.
    if docker exec "$TEST_DB" pg_isready -q -h 127.0.0.1 -U postgres; then code=0; break; fi
    sleep 1
  done
  if [ "$code" -eq 0 ]; then
    TEST_DATABASE_URL=postgres://postgres@127.0.0.1:55439/postgres npm test
    code=$?
  fi
  docker rm -f "$TEST_DB" >/dev/null
  return "$code"
}

# SAST: reads our code and looks for risky patterns, without running it.
stage_sast() { LINT_MODE=security npx --no-install eslint --max-warnings 0 src public; }

# Looks for keys and passwords in every file that Git knows or would add.
stage_secrets() { git ls-files -z --cached --others --exclude-standard | xargs -0 npx --no-install secretlint; }

# Known problems in the libraries that go into the image.
stage_deps() { npm audit --omit=dev --audit-level=high; }

stage_docker() {
  local code=0
  if grep -Eq '^FROM +[^ ]+:latest|^FROM +[^: ]+( |$)' Dockerfile; then
    echo "Dockerfile: the base image has no fixed version"; code=1
  fi
  if ! grep -Eq '^USER +' Dockerfile || grep -Eq '^USER +(root|0)' Dockerfile; then
    echo "Dockerfile: the container runs as root"; code=1
  fi
  return "$code"
}

ALL=(lint test sast secrets deps docker)
[ "$#" -eq 0 ] && set -- "${ALL[@]}"
for name in "$@"; do
  if ! declare -F "stage_$name" >/dev/null; then
    echo "Unknown stage: $name. Choose from: ${ALL[*]}"; exit 2
  fi
  echo; echo "=== STAGE: $name ==="
  if "stage_$name"; then RESULTS+=("PASS  $name"); else RESULTS+=("FAIL  $name"); FAILED+=("$name"); fi
done

echo; echo "=== SUMMARY ==="; printf '%s\n' "${RESULTS[@]}"
if [ "${#FAILED[@]}" -gt 0 ]; then echo "QUALITY GATE: FAILED (${FAILED[*]})"; exit 1; fi
echo "QUALITY GATE: PASSED"
