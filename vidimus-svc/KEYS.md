# Sidecar signing key

| Setting | Meaning |
|---|---|
| `VIDIMUS_KEYS_DIR` (default `/data/vidimus-keys`) | directory with `<fingerprint>.priv.pem`; mount a **persistent volume** here |
| `VIDIMUS_SIGNING_KEY_PEM` | the key itself (unencrypted Ed25519 PKCS#8 PEM, real or `\n`-escaped newlines) for platforms without volumes. Wins over the directory. Never logged; store it in a secrets manager |
| `VIDIMUS_ALLOW_EPHEMERAL=1` | **local development only**: generate a key on first start. Without a key and without this flag the service **refuses to start** |
| `VIDIMUS_TRUSTED_KEYS` | path of `trusted-keys.json` (default: next to `main.py`) |

`GET /pubkey` → `{key_id, public_key, algorithm}`. Every `/attest` response carries `key_id` and `issued_at`, both inside the signed payload.

**Rotation** (`trusted-keys.json`): set `valid_until` on the old entry, append the new key with `valid_until: null` and
`valid_from`. Never delete a retired key. `trust.verify_attestation` accepts a retired key only for attestations issued inside its
window and refuses unknown keys. `issued_at` is asserted by the signer, so a leaked old key could backdate: revoke by
ending its window before the abuse and republishing the file. `revoked_at` and `compromised_from` are refused in this file,
because `/verify` would not apply them.

**Run manifests are stricter.** `/manifest/reconcile` reports the validity of a signature (`signatures`) and the trust in its
signer (`signer_trust`) separately. Once a key is retired, a date declared by the signer is not enough: `signer_trust` fails
for every run it signed, even one dated inside its window, unless a time proof shows otherwise, and this service has none.
The reconciliation saved with a run at the time keeps its result. An empty trust list trusts nobody.

| Setting | Meaning |
|---|---|
| `VIDIMUS_MAX_CLOCK_SKEW_SECONDS` (default `5`, at most `60`) | difference tolerated between the clock of the app, which dates the start of the assessment, and the clock of this service, which dates the commitment |

Tests: `python vidimus-svc/test_keys.py`; docker-level: `bash vidimus-svc/test_restart.sh`.
