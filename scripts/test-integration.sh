#!/usr/bin/env bash
# Integration tests on throw-away Postgres, Neo4j, Qdrant and the signing sidecar (Docker). No paid call: the model is a stand-in.
#   VIDIMUS_REF=<branch|commit> scripts/test-integration.sh      builds the sidecar image with that vidimus (empty = the pin)
#   SIDECAR_IMAGE=vidimus-svc:local scripts/test-integration.sh  uses an image that is already built
#   scripts/test-integration.sh <command...>                     runs that command on the migrated stack instead of the tests
# 1. the real migrations apply to an empty database, and the result matches prisma/schema.prisma;
# 2. trace + rejected-quote storage; 3. tests/integration: ingestion, a full run, the evidence navigator, organisation isolation.
# The stores live in memory (--tmpfs): they are thrown away, and flushing them to disk dominated the run time.
# Ports are chosen by Docker and bound to 127.0.0.1; every container is removed at the end.
set -euo pipefail
cd "$(dirname "$0")/.."
ID="sca-it-$$"
PW="$(python3 -c 'import secrets; print(secrets.token_hex(16))')"
export VIDIMUS_AUTH_TOKEN="$(python3 -c 'import secrets; print(secrets.token_hex(32))')"
TRUST="$(mktemp -d)"; chmod 755 "$TRUST"   # the sidecar reads its list of trusted signers from here
cleanup() {
  rc=$?
  if [ "$rc" != 0 ]; then for s in pg neo qd svc; do echo "--- $s (last lines)"; docker logs --tail 15 "$ID-$s" 2>&1 || true; done; fi
  rm -rf "$TRUST"
  docker rm -fv "$ID-pg" "$ID-neo" "$ID-qd" "$ID-svc" >/dev/null 2>&1 || true
}
trap cleanup EXIT

IMG="${SIDECAR_IMAGE:-}"
if [ -z "$IMG" ]; then IMG=vidimus-svc:it; docker build -q -f vidimus-svc/Dockerfile --build-arg "VIDIMUS_REF=${VIDIMUS_REF:-}" -t "$IMG" . >/dev/null; fi
docker run -d --name "$ID-pg"  -p 127.0.0.1::5432 -e POSTGRES_PASSWORD="$PW" -e POSTGRES_DB=conformance --tmpfs /var/lib/postgresql/data postgres:16-alpine -c fsync=off >/dev/null
docker run -d --name "$ID-neo" -p 127.0.0.1::7687 -e NEO4J_AUTH="neo4j/$PW" -e NEO4J_server_memory_heap_max__size=512m --tmpfs /data --tmpfs /logs neo4j:5 >/dev/null
docker run -d --name "$ID-qd"  -p 127.0.0.1::6333 -e QDRANT__TELEMETRY_DISABLED=true --tmpfs /qdrant/storage qdrant/qdrant:v1.18.0 >/dev/null   # same version as docker-compose.yml and ops/fly/qdrant.fly.toml
docker run -d --name "$ID-svc" -p 127.0.0.1::4319 -e VIDIMUS_AUTH_TOKEN -e VIDIMUS_ALLOW_EPHEMERAL=1 \
  -v "$TRUST:/trust:ro" -e VIDIMUS_TRUSTED_KEYS=/trust/trusted-keys.json "$IMG" >/dev/null
port() { docker port "$ID-$1" "$2/tcp" | head -1 | sed 's/.*://'; }
export DATABASE_URL="postgresql://postgres:$PW@127.0.0.1:$(port pg 5432)/conformance"
export NEO4J_URI="bolt://127.0.0.1:$(port neo 7687)" NEO4J_USER=neo4j NEO4J_PASSWORD="$PW"
export QDRANT_URL="http://127.0.0.1:$(port qd 6333)" VIDIMUS_URL="http://127.0.0.1:$(port svc 4319)"
# Nothing here may reach a provider, whatever the caller's environment holds.
unset OPENROUTER_API_KEY OPENAI_API_KEY QDRANT_API_KEY CORPUS_BASELINE_FILE
export OPENROUTER_MODEL=stand-in/assessor OPENROUTER_VERIFIER_MODEL=other/verifier GAP_GUARD=verifier

wait_for() { local what="$1"; shift; for _ in $(seq 1 90); do "$@" >/dev/null 2>&1 && return 0; sleep 1; done; echo "FAIL: $what did not come up" >&2; exit 1; }
wait_for Postgres docker exec "$ID-pg" pg_isready -h 127.0.0.1 -U postgres -d conformance
wait_for Qdrant curl -fsS "$QDRANT_URL/readyz"
wait_for "the sidecar" curl -fsS "$VIDIMUS_URL/health"
# Pin the key the sidecar just generated, as an operator would: reconciliation fails a run signed by an unlisted key.
curl -fsS "$VIDIMUS_URL/pubkey" | python3 -c 'import json,sys; k=json.load(sys.stdin); print(json.dumps({"schema":"vidimus-svc.trusted-keys.v1","keys":[{"key_id":k["key_id"],"public_key":k["public_key"],"valid_from":"2020-01-01T00:00:00Z","valid_until":None}]}))' > "$TRUST/trusted-keys.json"
chmod 644 "$TRUST/trusted-keys.json"
wait_for Neo4j docker exec "$ID-neo" cypher-shell -u neo4j -p "$PW" "RETURN 1"

if [ $# -gt 0 ]; then npx prisma migrate deploy >/dev/null; "$@"; exit; fi   # another command on the same stack

echo "== migrations apply to an empty database and match the schema"
npx prisma migrate deploy | tail -2
npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --exit-code
[ "$(docker exec "$ID-pg" psql -qtA -U postgres -d conformance -c "SELECT count(*) FROM pg_indexes WHERE indexname='ApiKey_one_active_per_org'")" = 1 ] \
  || { echo "FAIL: the one-active-key-per-organisation index is missing" >&2; exit 1; }

echo "== trace and rejected quotes in Postgres"
npx tsx scripts/test-trace-db.ts

echo "== ingestion, run, evidence navigator, isolation"
npx vitest run --config vitest.integration.config.ts
echo "PASS"
