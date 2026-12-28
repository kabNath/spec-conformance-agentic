# Self-hosting (`docker compose up`)

```bash
git clone https://github.com/kabNath/spec-conformance-agentic && cd spec-conformance-agentic
cp .env.example .env            # OPENROUTER_API_KEY, OPENROUTER_MODEL, OPENROUTER_VERIFIER_MODEL (another model family); passwords if you want
echo "VIDIMUS_AUTH_TOKEN=$(openssl rand -hex 32)" >> .env   # shared secret of the app and the signing sidecar; compose refuses to start without it
docker compose up -d --build    # app :3000, migrations run first
docker compose run --rm migrate npx tsx scripts/create-api-key.ts <orgId>   # prints the API key once
curl localhost:3000/api/healthz
```

What runs: the app (the only published port, 3000), the signing sidecar, Postgres, Qdrant, Neo4j. Everything except the app is on a Docker network with `internal: true` and publishes no port; `scripts/test-network-isolation.sh --live` proves it (and CI runs it). The containers run as non-root users.

**API-only without Clerk.** `/api/v1`, `/api/mcp` and `/api/healthz` authenticate with an API key and do not need Clerk. The web UI needs the Clerk variables (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`); without them its pages return 500.

**Ingest a specification** before checking anything. `npm run ingest` (see the README) writes to Neo4j and Qdrant and needs the specification text, which is not in the images. It is **not yet automated inside this stack**: run it from a machine that can reach both services, e.g. with the development overlay (`docs/SELF_HOSTING.md`, "Local development") and `NEO4J_URI` / `QDRANT_URL` pointing at `localhost`.

**Vidimus version.** The sidecar needs `vidimus.service`, `vidimus.metrics` and `vidimus.audit.manifest`. The commit pinned in `vidimus-svc/requirements.txt` (`51e80ec`, vidimus 0.1.0a4, the merge commit of vidimus PR #6) has them, so a plain `docker compose up -d --build` builds the pinned version. `VIDIMUS_REF=<branch or commit>` still replaces the pin for one build, to test another vidimus on purpose; an image built that way is not the declared version. If the pin is ever moved to a commit that lacks one of them, the build stops at `preflight.py` and says which.

**Run manifests** (what their report establishes, and the clock setting: `vidimus-svc/KEYS.md`) are kept in the `vidimusmanifests` volume. Losing it loses the commitments made before each run. Elsewhere, set `VIDIMUS_MANIFEST_REQUIRE_MOUNT=1` so that the sidecar refuses to start without a volume there. AWS App Runner (`infra/terraform`) has no persistent volume, so it cannot keep them: do not use it for a pilot as it stands.

**Limits to know.** A run is executed inside the upload request: if the process is killed, the run stays "running" and keeps nothing. A failure of a provider, by contrast, keeps the verdicts already made and signs a manifest that says `failed`. `MAX_UPLOAD_MB` and `EXTRACT_MAX_WINDOWS` are explained in `.env.example`.

**Spans.** With `VIDIMUS_OTLP_ENDPOINT` and `VIDIMUS_OTLP_TOKEN` set, each run sends one request with its steps (names, durations, counts, error class; no document content). Point it at vidimus' `secure_otlp_receiver`, not at a receiver without authentication.

## Signing key

Default: the sidecar generates an Ed25519 key on first start and keeps it in the `vidimuskeys` volume. Attestations then verify (integrity) but `signer_trusted` is false, because that key is not in `vidimus-svc/trusted-keys.json`. For the same reason the run page reports a failed `signer_trust` check, beside valid `signatures`, until the key is listed there.

To sign with your own key:

1. `openssl genpkey -algorithm ed25519 -out secrets/vidimus-signing-key.pem` (`secrets/` and `*.pem` are git-ignored).
2. Compute its key id (SHA-256 of the raw public key) and add `{key_id, public_key, valid_from, valid_until: null}` to `vidimus-svc/trusted-keys.json`; rebuild the sidecar image.
3. `docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d` (mounts the key as a secret, forbids generating one).

The project's own production key is **not** in this repository and is not needed to run the stack.

## Local development

`docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres qdrant neo4j vidimus` publishes the backing services on `127.0.0.1` for `npm run dev`. Never use that file on a server.
