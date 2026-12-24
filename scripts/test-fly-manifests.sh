#!/usr/bin/env bash
# Run manifests survive the replacement of the Fly sidecar machine: the REAL image (stage `fly`) with the environment of
# ops/fly/sidecar.fly.toml, on a Docker volume prepared like a new disk (root:root, 0755, lost+found). No Fly account, no deploy.
#   VIDIMUS_REF=<branch|commit> scripts/test-fly-manifests.sh      (empty = the pin of vidimus-svc/requirements.txt)
# It does not prove how Fly itself mounts the volume or writes the secret file: that is for the first deployment.
set -euo pipefail
cd "$(dirname "$0")/.."
ID="sca-flym-$$"; IMG="$ID:fly"; PLAIN="$ID:default"; T="$(mktemp -d)"
cleanup() { rc=$?; [ "$rc" = 0 ] || docker logs --tail 15 "$ID" 2>&1 || true
  docker rm -f "$ID" >/dev/null 2>&1 || true; docker volume rm "$ID" >/dev/null 2>&1 || true
  docker image rm "$IMG" "$PLAIN" >/dev/null 2>&1 || true; rm -rf "$T"; }
trap cleanup EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }

docker build -q -f vidimus-svc/Dockerfile --build-arg "VIDIMUS_REF=${VIDIMUS_REF:-}" --target fly -t "$IMG" . >/dev/null
docker build -q -f vidimus-svc/Dockerfile --build-arg "VIDIMUS_REF=${VIDIMUS_REF:-}" -t "$PLAIN" . >/dev/null
python3 -c '
import tomllib; c = tomllib.load(open("ops/fly/sidecar.fly.toml", "rb"))
print("\n".join(f"{k}={v}" for k, v in c["env"].items()))' > "$T/env"
echo "VIDIMUS_AUTH_TOKEN=$(python3 -c 'import secrets; print(secrets.token_hex(32))')" >> "$T/env"
DIR="$(sed -n 's/^VIDIMUS_MANIFEST_DIR=//p' "$T/env")"; KEY="$(sed -n 's/^VIDIMUS_SIGNING_KEY_FILE=//p' "$T/env")"
# A throw-away key that only root can read: the strictest form the secret file can take.
docker volume create "$ID" >/dev/null
docker run --rm --user root --entrypoint sh -v "$ID:/v" "$PLAIN" -c 'mkdir /v/lost+found && chmod 700 /v/lost+found && chown root:root /v && chmod 755 /v'
docker run --rm --entrypoint python "$PLAIN" -c '
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey as K; from cryptography.hazmat.primitives import serialization as s
print(K.generate().private_bytes(s.Encoding.PEM, s.PrivateFormat.PKCS8, s.NoEncryption()).decode(), end="")' > "$T/key.pem"
chmod 600 "$T/key.pem"

start() {  # a new container, i.e. a fresh root file system, on the same volume
  docker rm -f "$ID" >/dev/null 2>&1 || true
  docker run -d --name "$ID" --env-file "$T/env" -v "$ID:$DIR" --entrypoint sh "$IMG" -c \
    "until [ -f /tmp/go ]; do sleep 0.1; done; exec /usr/local/bin/fly-entrypoint.sh uvicorn main:app --host 0.0.0.0 --port 4319" >/dev/null
  docker exec -i "$ID" sh -c "mkdir -p '$(dirname "$KEY")' && umask 077 && cat > '$KEY' && touch /tmp/go" < "$T/key.pem"
  for _ in $(seq 1 60); do docker exec "$ID" python -c "import urllib.request as u; u.urlopen('http://127.0.0.1:4319/health', timeout=2)" 2>/dev/null && return 0; sleep 0.5; done
  fail "the sidecar did not come up"
}
api() { docker exec -i "$ID" python - "$@" <<'PY'
import json, os, sys, urllib.error, urllib.request
method, path, *body = sys.argv[1:]
r = urllib.request.Request("http://127.0.0.1:4319" + path, method=method, data=body[0].encode() if body else None,
    headers={"content-type": "application/json", "authorization": "Bearer " + os.environ["VIDIMUS_AUTH_TOKEN"]})
try: res = urllib.request.urlopen(r, timeout=10); print(res.status, json.dumps(json.load(res), sort_keys=True))
except urllib.error.HTTPError as e: print(e.code, e.read().decode())
PY
}
H="$(printf 'a%.0s' $(seq 64))"
expected() { printf '{"run_id":"run-1","org_id_sha256":"%s","source_document_sha256":"%s","extractor_version":"v","extractor_config_sha256":"%s","spec_id":"S","spec_version":"1","spec_release":"R","items":[["r-1","%s"]]}' "$H" "$H" "$H" "$1"; }

echo "== without the volume, or with one the service cannot write, it refuses to start"
docker run --rm --env-file "$T/env" -e VIDIMUS_ALLOW_EPHEMERAL=1 -e VIDIMUS_SIGNING_KEY_FILE= -v "$ID:$DIR" "$PLAIN" > "$T/plain" 2>&1 && fail "the default image started on a root-owned volume"
grep -q "not writable by uid 10001" "$T/plain" || { cat "$T/plain"; fail "unexpected reason"; }
docker run --rm --env-file "$T/env" -e VIDIMUS_ALLOW_EPHEMERAL=1 -e VIDIMUS_SIGNING_KEY_FILE= "$IMG" > "$T/nomount" 2>&1 && fail "started without a volume"
grep -q "is not a mounted volume" "$T/nomount" || { cat "$T/nomount"; fail "unexpected reason"; }

echo "== first machine: not root, commits a run"
start
[ "$(docker exec "$ID" sh -c "awk '/^Uid/{print \$2,\$3,\$4}' /proc/1/status")" = "10001 10001 10001" ] || fail "the service does not run as uid 10001"
[ "$(docker exec "$ID" sh -c "awk '/^CapEff/{print \$2}' /proc/1/status")" = 0000000000000000 ] || fail "the service kept capabilities"
first="$(api POST /manifest/expected "$(expected "$H")")"; [ "${first%% *}" = 200 ] || fail "commit: $first"
stored="$(api GET /manifest/expected/run-1)"; pub="$(api GET /pubkey)"
docker exec "$ID" sh -c "grep -rl 'PRIVATE KEY' '$DIR'" 2>/dev/null && fail "the signing key reached the volume"

echo "== the machine is replaced: same volume, new root file system"
start
[ "$(api GET /manifest/expected/run-1)" = "$stored" ] || fail "the committed manifest was lost or altered"
[ "$(api GET /pubkey)" = "$pub" ] || fail "the signing key changed"
other="$(api POST /manifest/expected "$(expected "$(printf 'b%.0s' $(seq 64))")")"; [ "${other%% *}" = 409 ] || fail "the expectation was revised after a restart: $other"
done_="$(api POST /manifest/complete '{"run_id":"run-1","verdict_ids":["r-1"],"committed_count":1,"abstention_count":0,"merkle_root":"'"$H"'","calibration_version":"v","started_at":"2026-01-01T00:00:00Z","completed_at":"2026-01-01T00:00:01Z","status":"complete"}')"
[ "${done_%% *}" = 200 ] || fail "the run could not be completed after the restart: $done_"
rec="$(api POST /manifest/reconcile '{"run_id":"run-1"}')"; [ "${rec%% *}" = 200 ] || fail "reconcile: $rec"
echo "PASS"
