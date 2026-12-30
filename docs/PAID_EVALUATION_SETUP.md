# Paid evaluation: configuration and spending limit

Prepared on 31 Dec 2026 without any paid call. It covers what must hold before the first paid call of the remaining
campaigns (P2–P5 of `docs/PROTOCOLS_REMAINING.md`), and how spending is capped.

## Budget

`eval/budget-ledger.json` holds the cap and every recorded spend. The owner set the cap at **8 USD** on 30 Dec 2026. On 31 Dec
2026 they decided that the 3.065 USD of the six historical runs counts against it. **Left: 4.935 USD.** Each campaign adds an
entry with its measured cost (from the OpenRouter generation records where they exist, otherwise the list-price estimate,
said as such).

Estimates from the recorded per-call rates (0.002175–0.003017 USD per call):

| campaigns | calls | USD (estimate) |
|---|---|---|
| P4 v3 G1–G5 | 428 | 0.93–1.29 |
| core: P4 v3 + P3 re-run (1 pass) + multi-judge (80) + P2 stage 1 (30) | 798 | 1.74–2.41 |

If the budget left becomes too small, paid work stops; local work goes on and a request for more is put to the owner.

## Owner's steps (once)

1. In OpenRouter, create a key **for this evaluation only**, with a **credit limit of at most 4.935 USD** (key settings). That
   limit is the real stop: OpenRouter refuses calls beyond it, whatever the evaluation code does.
2. Paste it, in an editor, after `OPENROUTER_API_KEY=` in `.env.local` at the repository root. The file exists with the model
   settings already filled; it is git-ignored and readable by its owner only. Never paste a key in a chat, an issue or a
   commit.
3. The retrieval stages also need the graph and vector stores holding the ingested corpus (`NEO4J_*`, `QDRANT_*`,
   `EVAL_ORG_ID`; see `.env.example`). They are not configured on this machine. Add them to the same file.

## Preflight, before every campaign

```bash
npx tsx --env-file=.env.local scripts/paid-preflight.ts --campaigns p4-v3 --prices --check-key
```

- No model call and no spend.
- `--prices` reads OpenRouter's public model list; no key is sent.
- `--check-key` sends the key to OpenRouter only, to `GET /api/v1/key`, which returns the key's usage and credit limit.
- The key is never printed: only "present" or "missing".

It answers **GO** only if all of these hold:

- the configuration is complete: key, assessor model, a verifier of another family, and a pinned verifier provider;
- the high estimate fits in the budget left;
- the key has a credit limit that is no higher than the budget left and no lower than the high estimate.

Otherwise it answers **NO-GO**, with the reasons, and exits with status 1.

State on 31 Dec 2026: **NO-GO, key missing.** The list prices read that day were unchanged from 28 Dec: Sonnet 4.6 at 3 / 15
USD and Gemini 3.8 Flash at 0.825 / 4.125 USD per million input / output tokens.
