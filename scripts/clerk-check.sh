#!/usr/bin/env bash
# Local environment for the Clerk checklist (docs/CLERK_NEXT16_VALIDATION.md, section 5).
# A throw-away Postgres on 127.0.0.1 and synthetic rows; no model, no sidecar, no paid call, nothing deployed.
#
#   bash scripts/clerk-check.sh up            # database container, .env.local (DATABASE_URL only), migrations
#   bash scripts/clerk-check.sh keys          # checks that YOU put the two Clerk keys in .env.local (never prints them)
#   bash scripts/clerk-check.sh build         # prisma generate + next build (the publishable key is inlined at build time)
#   bash scripts/clerk-check.sh start         # next start on http://localhost:3000 (OPENROUTER_API_KEY forced empty)
#   bash scripts/clerk-check.sh seed ORG1 ORG2   # synthetic runs for two organisation ids (org_...)
#   bash scripts/clerk-check.sh status        # container, database, keys present or not, seeded rows
#   bash scripts/clerk-check.sh e2e           # the real-Clerk browser checks (§5.5) against the running app (BASE_URL, default :3000)
#   bash scripts/clerk-check.sh docker        # item 14: builds the image and runs it on http://localhost:3100 (Ctrl+C to stop)
#   bash scripts/clerk-check.sh down          # removes the container and its data; .env.local is kept (delete it yourself)
#
# The Clerk keys are typed by you into .env.local, which git ignores (.gitignore: .env.*) and the Docker build context
# excludes (.dockerignore). This script never prints or copies them. They leave this machine only to Clerk itself: the app
# talks to the instance, and `e2e` calls the instance's Backend API (read users and organisations, create sign-in tokens
# for the two test users of §5.2; no password).
set -euo pipefail
cd "$(dirname "$0")/.."

NAME="${CLERK_CHECK_CONTAINER:-sca-clerk-pg}"
PORT="${CLERK_CHECK_PG_PORT:-55432}"           # not 5432, to leave any local Postgres alone
ENV_FILE=.env.local
IMAGE=postgres:16-alpine

die() { echo "clerk-check: $*" >&2; exit 1; }
has_key() { grep -Eq "^$1=.{20,}" "$ENV_FILE" 2>/dev/null; }
load_env() { set -a; . "./$ENV_FILE"; set +a; export OPENROUTER_API_KEY=""; }

ignored_check() {
  git check-ignore -q "$ENV_FILE" || die "$ENV_FILE is not ignored by git: stop, do not put keys in it"
  if git ls-files --error-unmatch "$ENV_FILE" >/dev/null 2>&1; then die "$ENV_FILE is tracked by git: stop"; fi
}

up() {
  ignored_check
  if ! docker ps -a --format '{{.Names}}' | grep -qx "$NAME"; then
    pw="$(head -c 18 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 20)"
    docker run -d --name "$NAME" -p "127.0.0.1:$PORT:5432" -e POSTGRES_PASSWORD="$pw" -e POSTGRES_DB=conformance \
      --label sca.purpose=clerk-check "$IMAGE" >/dev/null
    url="postgresql://postgres:$pw@127.0.0.1:$PORT/conformance"
    touch "$ENV_FILE"; chmod 600 "$ENV_FILE"
    grep -v '^DATABASE_URL=' "$ENV_FILE" > "$ENV_FILE.tmp" || true
    { cat "$ENV_FILE.tmp"; echo "DATABASE_URL=$url"; } > "$ENV_FILE"; rm -f "$ENV_FILE.tmp"
    for k in NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY CLERK_SECRET_KEY; do
      grep -q "^$k=" "$ENV_FILE" || echo "$k=" >> "$ENV_FILE"
    done
  else
    docker start "$NAME" >/dev/null
  fi
  for _ in $(seq 1 30); do docker exec "$NAME" pg_isready -U postgres -d conformance >/dev/null 2>&1 && break; sleep 1; done
  load_env
  npx prisma migrate deploy >/dev/null
  echo "database ready on 127.0.0.1:$PORT (container $NAME), migrations applied"
  echo "next: put your two Clerk keys in $ENV_FILE (NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_..., CLERK_SECRET_KEY=sk_test_...), then: bash scripts/clerk-check.sh keys"
}

keys() {
  ignored_check
  ok=1
  has_key NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && grep -q '^NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_' "$ENV_FILE" \
    && echo "publishable key: present (pk_test_…)" || { echo "publishable key: MISSING or not a development key (pk_test_…)"; ok=0; }
  has_key CLERK_SECRET_KEY && grep -q '^CLERK_SECRET_KEY=sk_test_' "$ENV_FILE" \
    && echo "secret key: present (sk_test_…)" || { echo "secret key: MISSING or not a development key (sk_test_…)"; ok=0; }
  grep -Eq '^OPENROUTER_API_KEY=.+' "$ENV_FILE" && echo "note: OPENROUTER_API_KEY is set in $ENV_FILE; this script blanks it when starting the app"
  [ "$ok" = 1 ] || die "add the missing key(s) to $ENV_FILE yourself; never paste them in a chat"
}

build() { keys; load_env; npx prisma generate >/dev/null && npm run build; }
start() { keys; load_env; echo "http://localhost:3000  (Ctrl+C to stop)"; npm start; }

e2e() {
  keys; load_env
  npx playwright test -c playwright.clerk-live.config.mjs "$@"
  echo "evidence: test-results/clerk-live/evidence.json (no key, no e-mail address)"
}

docker_item14() {
  keys; load_env
  local port="${CLERK_CHECK_WEB_PORT:-3100}"
  docker build --build-arg NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY -t sca-web:clerk-check .
  echo "http://localhost:$port  (Ctrl+C to stop; then: docker rmi sca-web:clerk-check)"
  # The port is published on 127.0.0.1 only. The database container is reached through the host gateway: --network host
  # does not reach the host under every engine (Docker Desktop and WSL need an extra setting), a published port does.
  DATABASE_URL="${DATABASE_URL/127.0.0.1/host.docker.internal}"; DATABASE_URL="${DATABASE_URL/localhost/host.docker.internal}"
  export DATABASE_URL
  docker run --rm --name sca-clerk-web --add-host=host.docker.internal:host-gateway -p "127.0.0.1:$port:$port" \
    -e HOSTNAME=0.0.0.0 -e PORT="$port" -e CLERK_SECRET_KEY -e DATABASE_URL -e OPENROUTER_API_KEY= sca-web:clerk-check
}

seed() {
  [ $# -eq 2 ] || die "usage: seed ORG1_ID ORG2_ID (org_... ids from the Clerk dashboard or /settings)"
  for o in "$1" "$2"; do [[ "$o" =~ ^org_[A-Za-z0-9]{10,}$ ]] || die "not a Clerk organisation id: $o"; done
  [ "$1" != "$2" ] || die "the two organisation ids must differ"
  docker exec -i "$NAME" psql -q -v ON_ERROR_STOP=1 -U postgres -d conformance -v org1="$1" -v org2="$2" < docs/clerk-check-seed.sql
  status
}

status() {
  docker ps -a --filter "name=^${NAME}$" --format 'container: {{.Names}} {{.Status}}' | grep . || echo "container: none"
  has_key NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && echo "publishable key: present" || echo "publishable key: missing"
  has_key CLERK_SECRET_KEY && echo "secret key: present" || echo "secret key: missing"
  docker exec "$NAME" psql -tA -U postgres -d conformance -c \
    "select r.id || '  org=' || r.\"orgId\" || '  rows=' || count(e.id) from \"ConformanceRun\" r left join \"EvaluatedRequirement\" e on e.\"runId\"=r.id where r.id like 'clerk-check-%' group by r.id, r.\"orgId\" order by r.id" \
    2>/dev/null | sed 's/^/seeded: /' || true
}

down() {
  docker rm -fv "$NAME" >/dev/null 2>&1 && echo "container $NAME and its data removed" || echo "no container $NAME"
  echo "$ENV_FILE kept: delete it yourself when you are done (rm $ENV_FILE)"
}

case "${1:-}" in
  up) up ;; keys) keys ;; build) build ;; start) start ;; seed) shift; seed "$@" ;; status) status ;; down) down ;;
  e2e) shift; e2e "$@" ;; docker) docker_item14 ;;
  *) sed -n 2,12p "$0"; exit 2 ;;
esac
