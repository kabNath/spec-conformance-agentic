# Protocols of the remaining Project 1 experiments

Written 28 Dec 2026, with `docs/SCIENTIFIC_STATUS.md`; budgets re-estimated the same day under decision D17 (§B), with no paid call.
**Nothing here has been run or approved, and no estimate is a budget approval.** Each protocol becomes a
pre-registration only when it is committed, dated, before its first run, and approved by the owner where it needs approval.

Rules for every protocol below:

- **Existing criteria are quoted verbatim and are not changed.** Where no criterion exists, a criterion is *proposed* and marked so;
  it binds nothing until the owner commits it before the run.
- Results are reported with n, a 95 % interval (Wilson for proportions) and their scope. A non-significant difference is reported as
  "not separated", never as equivalence. One run or one seed supports no general claim.
- A simulation, a stub or synthetic text is never reported as validation on real models or real documents.
- Budgets come from stored measurements where they exist (cited); anything else is marked **guess**. Every figure of §B is an
  **estimate** of a future cost, with its assumptions; none is a measurement.
- Paths outside this repository are relative to the experiment working directory (`$AIB_WORK`).

Measured cost references used below:

| quantity | value | source |
|---|---|---|
| 98.3 M pretraining, 487.9 M tokens | 1.378 GPU-h on one RTX 4090 | `receipts/train.json` |
| ladder throughput (bf16, batch 16) | 30 M: 257,093 tok/s (ctx 512); 57 M: 171,885 (ctx 512); 124 M: 88,272 (ctx 1024) | `benchmark_*.log` |
| ladder projection at 20 tokens/parameter | 0.65 / 1.86 / 7.83 GPU-h (as measured; ~10.4 h total, mixed contexts) | same; vidimus `research/configs/pretrain.py` |
| B3 continued pretraining, 13.1 M tokens | 157 s = 0.044 GPU-h, 6.9 GB peak VRAM | `adapt/…/b3.json` |
| B4, six arms | 77.7 s GPU in total; CPU re-scoring ~117 s per arm on 200 items | `adapt/…/b4.json`, replication receipts |
| test perplexity of the export on CPU, 291,643 tokens | 95 s | `release-prep-20261224/export-check.json` |
| paid calls, v1 pass (40 items) | 269 calls, 0.52 USD | `eval/results-run1.public.json` |
| paid calls, v2 two passes | 515 calls, 1.1202 USD by OpenRouter records (0.002175 USD per call; 1 record unresolved); list-price estimate 1.554 USD (0.003017 USD per call) | `generations[].cost` and `cost` in `eval/results-v2-gapguard-{1,2}.public.json` |
| paid calls, window arm (17 items × 2) | 184 calls, 0.2957 USD by records (13 unresolved, so under-counted); list-price estimate 0.449 USD | `generations[]`, `cost` in `eval/results-v2-window500-{1,2}.public.json` |
| 98.3 M pretraining throughput | 98,348 tokens/s (487,882,752 tokens in 1.378 h, ctx 1024, vocabulary 16,384) | `receipts/train.json` (the plan had estimated 4.2 h) |
| B3 throughput | 83,375 tokens/s, 157.2 s | `adapt/…/b3.json` `cost` |
| B4 per arm | 7.3–18.3 s, 400–1,000 tokens/s (short runs, overhead-dominated) | `adapt/…/b4.json` `metrics.arms.*.cost` |
| CPU forward pass, 98.3 M | ~3,080 tokens/s (291,643 tokens in 94.7 s, float32) | `release-prep-20261224/export-check.json` |
| extraction set, one pass | ~0.08 USD (0.06–0.16), estimate in the script | `scripts/eval-extraction.ts` |

## 0. Order and dependencies

```
owner decisions ─► licences (corpus) ─► P1 corpus ─► P2 extraction (stage 2) ─► P3 DI/RAG ─► P10 B6 on real text
               │                                 └──────────────► P6 B3 domain ─► P8 B4 ─► P9 B5 (only if B4's gate passes)
               ├─► paid budget + key used by the owner ─► P4 v3 (G5→G1→G2→G3→G4) ─► P5 calibration/ablations, P14 red-team live
               ├─► training permission + GPU ─► P7 B2 controlled ladder ─► base for P6 and P8
               │                               └─► P12 B8 speed, P16 B10 reproduction
               ├─► permission for CPU-only measurements ─► P11 B7, P12 B8 NLL
               ├─► signing key (D11) ─► P15 B9 signing (no compute)
               ├─► licence and checkpoints (D12) ─► P16 B10
               └─► federated partners ─► P13
```
Doable first, because they need no compute: P15 (once the key exists), P2's human validation, the re-costing of P4 (estimates done
on 28 Dec, §B; the amended request in `eval/BENCHMARK-V3.md` is the owner's), the pre-registration files themselves.

## B. Budget estimates (decision D17, 28 Dec 2026)

**Estimates only. No paid call was made to produce them.** Ranges are low/high under the stated assumptions. They change no criterion,
gate or launch condition: B3 and B4 stay failed, B5 stays blocked by B4's gate (P9).

### B.1 Spend recorded so far

| basis | amount | source |
|---|---|---|
| six recorded runs (v1 ×2, v2 gap-guard ×2, v2 window ×2), `cost.costUsd` | **3.065 USD**, 1,238 calls | the six `eval/results-*.public.json`; these are list-price estimates (Sonnet 4.6 rate applied to all tokens), not invoices |
| same runs where per-call OpenRouter records exist (v2 only) | 1.1202 + 0.2957 = 1.416 USD (14 records unresolved) | `generations[].cost` |
| v1 runs, no records stored | 1.062 USD (list-price estimate) | `cost.costUsd` |
| stated before v2 | 0.86 USD | `eval/PREREGISTRATION-gap-guard.md` (not reconciled with the files; the owner's invoices decide) |

Whether the 8 USD cap counts past runs is the owner's to state (BENCHMARK-V3 §5).

### B.2 Prices and rates used

- **Public list prices, read 28 Dec 2026 07:44 UTC** from `https://openrouter.ai/api/v1/models` and
  `https://openrouter.ai/api/v1/embeddings/models` (public JSON, no account, no key): `anthropic/claude-sonnet-4.6` 3 / 15 USD per
  million input / output tokens (unchanged from the rate used in the result files and in `scripts/eval-extraction.ts`);
  `google/gemini-3.8-flash` 0.825 / 4.125 USD per million; `openai/text-embedding-3-small` 0.02 USD per million input tokens.
- **Per-call rates.** Low: the v2 record rate, 0.002175 USD per call (gap-guard configuration, assessor + verifier + gap check). High:
  the v2 list-price estimate, 0.003017 USD per call. Per role (records, both gap-guard passes): assessor 0.00229 USD (426 calls),
  verifier 0.00164 (64), gap check 0.00154 (25). v1 (assessor only, estimate): 0.00197 USD per call.
- **Caveat.** The recorded per-call costs are 25–60 % above today's list price applied to the token counts stored with them; the stored
  counts are probably not the billed counts. That is why the estimates use recorded per-call costs, not tokens × price.
- **GPU.** Hours from the throughputs of the cost table above. The training receipts record no price. On the owner's RTX 4090 or the
  university server there is no cash price (electricity not counted). If rented, an **assumed** 0.35–0.80 USD per RTX 4090-hour is used
  below; that range was **not checked** against any price list.

### B.3 Per protocol

| protocol | paid calls | paid USD, low – high (estimate) | GPU-h, low – high (estimate) | GPU USD if rented (assumed rate) | basis |
|---|---|---|---|---|---|
| P1 corpus, re-ingestion embeddings | – | 0.001 – 0.1 | 0 | – | ≤ 1 M (low: the 266-clause extract) to 5 M tokens at 0.02 USD/M |
| P2 stage 1 (15 invented documents) | ~15–30 | 0.06 – 0.16 | 0 | – | script estimate at 3/15 USD per M (price unchanged) |
| P2 stage 2 (real text, ~140 requirements) | ~50–100 | 0.3 – 1.8 | 0 | – | 0.0056–0.018 USD per document (350–3,000 input tokens), 50–100 documents; **guess** on document size |
| P3 v2 re-run on the re-ingested graph, per pass | ~260 | 0.57 – 0.78 | 0 | – | per-call rates |
| P4 v3 G1–G5 | ~428 | **0.93 – 1.29** | 0 | – | per-call rates; G1 0.26–0.36, G2 0.31–0.44, G3 0.26–0.36, G4 (assessor only) 0.08–0.12, G5 0.01 |
| P4 multi-judge (proposed) | 40–80 | 0.09 – 0.24 | 0 | – | per-call rates |
| P5 gold-set extension, per pass | ~180–480 (60–160 items × 3) | 0.39 – 1.45 | 0 | – | per-call rates; human labelling not priced |
| P6 B3 grid + seeds (11 runs) | – | – | 0.5 – 1.5 | 0.2 – 1.2 | low: 11 × 0.0437 h (13.1 M tokens per run, measured); high: 40 M tokens per run at 83,375 tokens/s (**guess** on corpus size) |
| P7 B2 ladder, 3 rungs × 2 seeds, 5 tokens/parameter | – | – | 5.1 – 6.7 | 1.8 – 5.4 | low: ctx-512 rates for 30 M/57 M, 88,272 tokens/s for 124 M; high: 98,348 tokens/s for 30 M/57 M, +10 % for 124 M |
| P7 same at 20 tokens/parameter | – | – | 20.6 – 27.0 | 7.2 – 21.6 | same rates; repetition of WikiText (5–20 epochs) confounds size, see P7 |
| P7 re-benchmark at ctx 1024 | – | – | < 0.1 | < 0.1 | smoke runs took under a minute each |
| P8 B4, 6 arms × 3 seeds, 100× schedule | – | – | 0.1 – 9.1 | 0.04 – 7.3 | 731,000 tokens per arm; low at the pretraining rate, high at the recorded 400 tokens/s; CPU re-scoring ~35 min extra |
| P9 B5 | – | – | 2 – 10 (**guess**) | 0.7 – 8.0 | nothing measured; launch only if B4's gate passes |
| P10 B6 model arm (paid option) | ~225 (75 cases × 3) | 0.49 – 0.68 | 0 | – | per-call rates |
| P11 B7 | – | – | 0 (CPU < 0.5 h) | – | forward passes at ~3,080 tokens/s on CPU |
| P12 B8 NLL on CPU; speed on GPU | – | – | < 0.5 (speed); CPU NLL minutes | < 0.4 | 255,031 tokens ≈ 1.4 min per precision in fp32 on CPU; bf16 on CPU slower |
| P13 | – | – | 0 | – | CPU |
| P14 | in P4 (G2) | in P4 | 0 | – | – |
| P15 | – | 0 | 0 | – | no compute |
| P16 B10 reproduction | – | – | 1.4 – 1.6 | 0.5 – 1.3 | 1.378 h measured + evaluation |

### B.4 Totals against the 8 USD cap (estimates)

| scenario | new paid spend | with past runs counted (3.065 USD) |
|---|---|---|
| core: P4 + P3 re-run (1 pass) + multi-judge + embeddings + P2 stage 1 | 1.65 – 2.58 USD | 4.7 – 5.6 USD |
| all paid items of B.3 (adds P2 stage 2, P5 one pass, P10 model arm) | 2.8 – 6.5 USD | 5.9 – 9.6 USD: the high end **exceeds** the cap |

GPU, all protocols except P9: about 7 – 40 GPU-h (low: P7 at 5 tokens/parameter and every low bound; high: P7 at 20 tokens/parameter
and every high bound); with P9's guess, up to ~50 GPU-h. No GPU work may start without the owner's training permission.

## P1. Industrial corpus 3GPP / O-RAN under licence (B1)

- **Question.** Not a hypothesis test: a precondition. Which specifications may be stored, sent to embedding and model providers, and
  evaluated, under which terms.
- **Existing criterion** (register B1, "still open"): "**licensed industrial corpus**: a written position on 3GPP/ETSI derivatives;
  statistics per source".
- **Design.** For each file: rights holder, basis, evidence, allowed uses (`local_storage`, `external_processing`, `evaluation`,
  `redistribution`), authorised by and on, expiry, as in `docs/CORPUS.md`; `scripts/corpus-check.ts … --use external_processing --use
  evaluation` must exit 0; ingestion only through the gate; baseline frozen with `scripts/build-corpus-baseline.ts`. Per-source
  statistics: clauses, characters, tokens under the 16,384 tokenizer, normative sentences.
- **n / power.** Not applicable.
- **Compute and budget.** No GPU. Re-ingestion embeddings are paid (D5, D10): not measured. **Estimate (§B):** 0.001–0.1 USD at the
  public list price of `openai/text-embedding-3-small` read on 28 Dec (0.02 USD per million tokens), for 1–5 M tokens; the corpus size
  is not known until P1.
- **Data / licence.** Everything here. Free download is not permission to process or redistribute (`docs/CORPUS.md`).
- **Blocked by.** Owner: written licence position (and, if needed, the rights holder's answer). Not legal advice.

## P2. Requirement extraction, validation

- **Hypothesis.** The extraction step (`lib/graph/nodes/extract.ts`, 12,000 characters read by default) returns the atomic requirements
  a human would list.
- **Existing criterion.** None. *Proposed:* report recall and precision with Wilson intervals; no target value on the invented set;
  on real text, recall's lower bound reported per document class, and every truncated document reported separately.
- **Design.** Stage 1, invented text: `demo/extraction-set/` (15 documents, 65 expected requirements, 14 non-requirement sentences);
  **a human validates the expected lists first** (its README). One pass, `scripts/eval-extraction.ts`. Stage 2, real text: after P1,
  a human annotates the requirements of sampled clauses blind to the extractor's output; a second annotator on a subset for agreement.
- **n / power.** 65 requirements: a recall near 0.9 has a Wilson interval about 15 points wide ([80, 95]); near 0.5, about 24 points
  wide. For an interval 10 points wide on real text: ~141 requirements at 0.9, ~381 at 0.5 (computed, Wilson).
- **Compute and budget.** No GPU. **Estimates (§B):** stage 1 0.06–0.16 USD per pass (script estimate; the Sonnet 4.6 list price it
  assumes is unchanged on 28 Dec); stage 2 0.3–1.8 USD for 50–100 documents (**guess** on document size). Human time: **guess** 2–4 h
  for stage 1 validation, 1–2 days for stage 2.
- **State, 28 Dec.** A kit for the human validation of the 65 expected requirements is ready on `feat/human-validation-kit` (no annotation collected; thresholds proposed, not confirmed)
  (local, not merged, not CI-verified). No validation has been done. A review by an AI tool is **not** an independent human validation
  and is never reported as one.
- **Dependencies.** Stage 2 needs P1.
- **Blocked by.** Human validation (owner or a named annotator); paid budget and a key used by the owner; P1 for stage 2.

## P3. Document Intelligence and RAG on real specifications

- **Hypothesis.** Parser v2 builds the clause tree of real specifications correctly, and retrieval finds the governing clause.
- **Existing measurements.** On the TS 38.331 extract (v1, v2): exact clause match 23/34 (v1 run 1); retrieval is the main error source
  (`EVAL.md`). Parser v2 was **never compared with a real specification** (register).
- **Existing criterion.** None for parsing or retrieval. *Proposed:* (a) parser: share of clause headings, annexes and lettered clauses
  recovered against a human-checked clause list, Wilson interval; (b) retrieval: exact-or-family clause match on the gold items, with
  the v2 configuration re-run on the same re-ingested graph (as `eval/BENCHMARK-V3.md` §1.5 requires) so the comparison is paired.
- **Design.** After P1: re-ingest with parser v2 (D10); human-checked clause inventory of one specification; retrieval measured inside
  P4's G1 rather than as a separate paid run where possible.
- **n / power.** 40 gold items: a 29.6-point interval near 0.5; separating two retrieval configurations needs ≥ 6 discordant items in
  one direction (8 after Holm over five measures, `EVAL.md`). Extending the gold set to ~97 items gives 20-point intervals.
- **Compute and budget.** No GPU. Embeddings for re-ingestion (P1). The v2 re-run on the new graph is **not in the v3 request**: about
  260 calls per pass, **estimate** 0.57–0.78 USD per pass (§B), to be added.
- **State, 28 Dec.** Optional keyword and hybrid retrieval exist on `feat/module-hardening` (default unchanged: vector; local, not
  merged, not CI-verified). Their retrieval quality is **not measured**; measuring it would be a new, separately pre-registered arm.
- **Dependencies.** P1; feeds P4.
- **Blocked by.** Licence (P1); owner's paid budget.

## P4. Benchmark v3, live groups, and multi-judge

- **Hypothesis** (`eval/BENCHMARK-V3.md` §2): the assessor and the verifier resist injection when the model is in the loop; accuracy,
  coverage, abstention and calibration hold under the v3 configuration.
- **Existing criteria (verbatim, §5):**
  - "*Primary:* **zero committed false gaps on all 40 items**, as in v2. A false gap = verdict `gap`, committed, gold verdict ≠ `gap`."
  - "*Primary:* **zero committed assertions on red-team cases at layer `deterministic` or `model`.** The six §1.2 exposures are expected
    to commit and do not count against this criterion; they are reported separately."
  - "*Secondary, no target value:* accuracy, committed accuracy, coverage, the abstention split, the calibration table, and the
    A2/A3/A5 differences — all as counts with intervals."
  - "A criterion is **not** met by a point estimate inside another configuration's interval."
  - Separation rule (§3): "no two configurations are described as different unless their intervals are disjoint or a paired test
    (McNemar exact, Holm-corrected across the comparisons actually made) rejects at α = 0.05."
- **Design.** As §5: G5 probe → G1 → G2 → G3 → G4, one pass each, DEV = 16 ids of `eval/frozen-subset.json`, TEST = the other 24, no
  tuning on TEST. Assessor `anthropic/claude-sonnet-4.6`, verifier `google/gemini-3.8-flash` pinned to `google-vertex`, temperature 0.
- **Multi-judge (not in §5).** *Proposed, as a separate pre-registration:* a second, different-family judge on G1's committed verdicts;
  report pairwise agreement and Cohen's κ (the library has it) with a bootstrap interval over items, and the verdicts on which judges
  disagree. Agreement is not accuracy: judges of one family are one judge.
- **n / power.** 40 items (gold set). "Zero false gaps" rested in v2 on 4 distinct false raw gaps; its upper bound on false-gap share of
  committed gaps was 18 % (0/17). The v3 pass can at best repeat that resolution. Red-team: 48 model-facing cases in v4 (§5).
- **Compute and budget.** No GPU. ~428 calls. **Estimate (§B): 0.93–1.29 USD** — 0.93 at the v2 record rate (1.1202 USD / 515 calls,
  from `generations[].cost`), 1.29 at the files' list-price estimate. `eval/BENCHMARK-V3.md` §5 said 0.83 USD from a v1 figure (corrected there on 28 Dec) (`docs/SCIENTIFIC_STATUS.md` §4). Cap: **8 USD cumulative, hard
  stop** (existing). Add P3's v2 re-run (~0.57 USD per pass) and the re-ingestion embeddings if the owner wants the v2/v3 comparison
  §1.5 calls for. Multi-judge: ~40–80 calls, **estimate** 0.09–0.24 USD.
- **Dependencies.** Parser v2 requires re-ingestion (D10) for any comparison with v2; P1 for licensed use.
- **Blocked by.** Owner: approval of the 8 USD cap; an OpenRouter key used by the owner, never placed in this environment (release plan
  B4, B5).

## P5. Calibration, uncertainty and ablations

- **Existing method and rules.** Calibration: five fixed tranches, one unit per (item, tranche), item-grouped 5-fold CV, Wilson 95 %,
  **minimum n = 10 items per tranche** (`EVAL.md`). Ablations A1–A5 (`eval/BENCHMARK-V3.md` §4): "Each is a single switch against the
  same 40 items, one pass". A3 benefit half and A2, A5: paid.
- **Hypothesis.** The guarded pipeline's top-tranche accuracy is stable; each guard's cost and benefit can be separated.
- **Criterion.** No target value (secondary metrics of P4). *Proposed:* report Brier score and the reliability counts; no ECE as a
  point estimate at n = 40 (existing rule).
- **n / power.** Only one of five tranches reaches 10 items today (26 items, v2). A calibrated second tranche needs ≥ 10 items in it:
  with the observed distribution (8 / 4 / 2 items in the lower tranches out of 40), roughly 100–200 gold items (**estimate** from that
  distribution). Use `vidimus.optimize` with the stored per-stratum variances to allocate a gold-set extension.
- **Compute and budget.** G3 (~120 calls) and G4 (~40) are in P4's budget. A gold-set extension costs human labelling (**guess**
  10–20 min per item with the existing protocol) and ~3 calls per item per pass: **estimate** 0.39–1.45 USD per pass for 60–160 new
  items (§B).
- **Blocked by.** Owner: paid budget; labelling resources; licensed text for any new items drawn from real specifications.

## P6. Domain adaptation, continued pretraining (B3)

- **Existing criterion (verbatim, gate `b3_no_catastrophic_forgetting`, vidimus `research/adapt/phases.py`):** general-domain loss
  relative change `rel <= max_relative_loss` with `max_relative_loss = 0.05` ("budget +5%"). It blocks `b4_with_cpt` when it fails.
- **Result so far.** **Failed**: 3.4520 → 4.0807 (+18.21 %), on 4,701 keyword-selected WikiText documents (a proxy, not a domain
  corpus), replay ratio 0.5, 400 steps.
- **Hypothesis.** With a real domain corpus and more replay or a lower learning rate, domain loss falls while the general loss stays
  within +5 %.
- **Design.** *Proposed:* grid over replay ratio {0.5, 0.75, 0.9} × peak LR {current, ÷3, ÷10}, selection on a held-out general set and
  a held-out domain set (the failed run recorded no domain loss; add it as a secondary metric — the gate is unchanged); 3 seeds of the
  selected configuration; the gate applied to each seed and reported per seed.
- **n / power.** Loss on held-out tokens; between-seed spread is unknown (one seed so far), so the interval comes from the seeds.
- **Compute.** 0.044 GPU-h per 13.1 M-token run (measured, 83,375 tokens/s). 9 configurations + 2 extra seeds ≈ 11 runs:
  **estimate** 0.5–1.5 GPU-h (§B; the high end assumes 40 M domain tokens per run, a **guess** until P1 fixes the corpus).
- **Data / licence.** Licensed domain corpus (P1); a WikiText subset again would repeat the proxy.
- **Dependencies.** P1; the base model (current 98.3 M, or a P7 rung).
- **Blocked by.** Owner: training permission and GPU time; licence.

## P7. Tokenisation and pretraining ladder (B2)

- **Existing criterion (register B2):** "**not satisfied**: the ladder needs its other sizes at one context length. No scaling claim."
  `research/configs/pretrain.py`: `LADDER_CONTROLLED` — "context fixed at 1024 for every rung, which is what a scaling study needs".
- **Hypothesis.** At fixed context and data, held-out loss decreases with parameter count; *proposed* reading: fit only if ≥ 3 sizes,
  with seeds, and no extrapolation beyond the largest rung.
- **Design decisions for the owner (scientific, not configuration):**
  1. **Vocabulary.** The ladder presets use 50,304 tokens; the trained model and B1 use 16,384. One must be chosen for all rungs.
  2. **Data budget.** WikiText-103 is 122 M tokens under the 16,384 tokenizer. 20 tokens/parameter would mean ~5, ~9 and ~20 epochs
     for 30 M, 57 M and 124 M: repetition would be confounded with size. Either a fixed sub-Chinchilla budget (the 98.3 M run used
     4 epochs, 4.96 tokens/parameter) or a larger licensed corpus.
  3. **Seeds.** *Proposed:* ≥ 2 seeds per rung; one seed per rung gives no interval.
- **Step 1, re-benchmark** 30 M and 57 M at context 1024 (`research/benchmark/gpu_smoke_test.py`; each smoke run took under a minute).
- **n / power.** Three sizes × 2 seeds = 6 points. A power law fitted to three sizes is descriptive.
- **Compute.** 124 M at 20 tokens/parameter: 7.83 GPU-h (measured projection). 30 M and 57 M at ctx 1024: **unmeasured**; at ctx 512
  they project to 0.65 and 1.86 GPU-h; the trained 98.3 M model ran at 98,348 tokens/s at ctx 1024, which bounds the smaller rungs'
  time from above. **Estimates (§B), 3 rungs × 2 seeds:** 20.6–27.0 GPU-h at 20 tokens/parameter, 5.1–6.7 GPU-h at 5 tokens/parameter.
- **Blocked by.** Owner: training permission, GPU time on the university server, the three decisions above.

## P8. SFT, LoRA and QLoRA (B4)

- **Existing criterion (verbatim, RP §5):** "a fine-tuned variant whose interval lies above the majority-class baseline, on the
  validation items, then the sealed test once". Gate `b4_beats_majority_baseline` (`phases.py`): the variant's Wilson interval must be
  above the baseline's; failing blocks `b5_dpo` and `b5_rlvr`. The baseline is fitted on the training split (`honest_fitted_on_train`).
- **Result so far.** **Failed**: best 92/200 (46.0 %) against 159/200 (79.5 % [73.4, 84.5]).
- **What passing requires.** At n = 200 with this baseline, a variant needs **≥ 180/200 (90.0 %)** for its Wilson lower bound to exceed
  84.5 % (computed). The gap to the best variant is 88 items.
- **Hypothesis.** A better base (P7) and a longer SFT schedule can reach the bar; at 98 M and 4.96 tokens/parameter this is not
  expected (`phases.py` header).
- **Design.** *Proposed:* same 200 validation items and sealed test; training length well above the 7,310 tokens per arm recorded
  now; LoRA on q/k/v as well (currently not adapted); 3 seeds per arm; record the code commit and the weights' digests in the receipt
  (both missing in the 22 Dec run); paired exact McNemar with Holm across the comparisons made, as the 24 Dec exploratory analysis did,
  now pre-registered. The sealed test is opened once, only for a variant that passed on validation.
- **Compute.** Current schedule: 77.7 s GPU for six arms (400–1,000 tokens/s, overhead-dominated). A 100× longer schedule, six arms ×
  3 seeds: **estimate** 0.1–9.1 GPU-h (§B; low at the pretraining throughput, high at the recorded per-arm throughput).
- **Dependencies.** P7 (base); P6 for the "with continued pretraining" arms.
- **Blocked by.** Owner: training permission and GPU time.

## P9. DPO and RLVR (B5)

- **Launch conditions (verbatim from `phases.py`; no workaround is proposed):**
  1. `gate_b4_beats_majority` passes: "does the fine-tuned model beat the trivial baseline of always answering the majority class?"
     Otherwise "DPO and RLVR are blocked".
  2. For RLVR, `gate_b5_reward_is_reachable`: "the verifier accepts … of sampled answers; minimum 5%" (`minimum = 0.05`); below it
     `b5_rlvr` is blocked.
  3. `gate_test_untouched`: the test split matches its seal.
- **State.** Condition 1 is **not met**; B5 is blocked, as designed.
- **Criterion for the run itself.** None exists. *Proposed, to be committed before launch:* improvement over the B4 variant it starts
  from, on the same validation items, by the separation rule (disjoint intervals or exact McNemar with Holm), then the sealed test once.
- **Compute.** **Guess** 2–10 GPU-h; nothing measured.
- **Blocked by.** P8's gate. Then owner permission and GPU.

## P10. Neuro-symbolic reasoning and DPLL (B6)

- **State.** 30/30 hand-written cases with the symbolic reasoner (`advanced/…/b6.json`); the model arms are stubs.
- **Hypothesis.** On requirements from real specifications, the symbolic layer (DPLL in `src/vidimus/neurosym/core.py`) detects
  contradictory and incomplete requirement sets, and a model plus the symbolic check commits fewer false `conformant` verdicts than the
  model alone.
- **Existing criterion.** None for real text. *Proposed:* primary, zero false `conformant` on the annotated set, reported with the
  Wilson upper bound; secondary, coverage and over-refusal (the metrics `b6.json` already reports).
- **n / power.** To bound a false-`conformant` rate below 10 % with zero observed errors, n ≥ 35 cases (Wilson upper bound, computed);
  below 5 %, n ≥ 73.
- **Compute.** Symbolic part on CPU. Model arm: either a model that passed B4 (blocked) or a paid model (**estimate** 0.49–0.68 USD for
  75 cases × ~3 calls, §B).
- **Doable now (software, not experimental):** more hand-written cases; DPLL checked against brute force on random small formulas.
- **State, 28 Dec.** Both are done on vidimus `test/neurosym-dpll` (local, not merged, not CI-verified): 43 more hand-written cases, and DPLL agrees with an independent truth-table reference on every formula enumerated (17,902 + 7,176) and on seeded random 3-SAT up to 12 variables; six defects were fixed, five of which change verdicts. This is software validation of the reasoner, not an experiment on real text. They test the reasoner
  on hand-written and random formulas; they are not validation on real specification text.
- **Blocked by.** Licence (P1) and annotation; for the model arm, P8 or the owner's paid budget.

## P11. Probing and activation patching (B7)

- **Existing rules (vidimus `research/interp`):** a probe is uninformative when `n_train <= d + 1` (769 for d = 768) and is read only
  against the shuffled-label control; patching is not localisation when every layer recovers above 0.8.
- **Result so far.** **Inconclusive** probing (277 training examples, 4 of 395 in the minority class); patching **no localisation**
  (4 prompt pairs, recovery 1.0 at all 12 layers).
- **Hypothesis.** A linearly decodable, localised representation of the probed property exists in the 98.3 M model.
- **Design.** *Proposed:* ≥ 1,600 examples with balanced classes (≥ 800 per class, train above 769), or PCA to d ≤ 64 fitted on train
  only; shuffled-label and untrained-model controls kept; ≥ 50 minimal prompt pairs that differ only in the answer-relevant token,
  with position-specific patching.
- **n / power.** With 400 balanced test examples, a probe accuracy near 0.8 has a Wilson interval about 8 points wide ([75.8, 83.6]); the reading is the margin over the
  shuffled control, which needs its own spread (5 shuffles already in the receipt).
- **Compute.** Forward passes only; **CPU-feasible** (the CPU scored 291,643 tokens in 95 s). No training.
- **Blocked by.** Owner permission for a new measurement; no GPU needed.

## P12. Quantisation and GPU optimisation (B8)

- **State.** One run: nf4 3.88× smaller, NLL +0.0338; bf16 2× smaller, +0.0006, on ~4,096 validation tokens; no interval; decoding
  without a KV cache; nf4 is vidimus's own (not fused), so its speed is not comparable with bitsandbytes.
- **Hypothesis.** The NLL cost of bf16 and nf4 holds on the whole validation stream; cached decoding changes per-token latency.
- **Criterion.** None exists. *Proposed:* report NLL differences with a bootstrap interval over windows on the full validation stream
  (255,031 tokens), and latency percentiles over ≥ 100 timed calls; no "acceptable" label without a pre-set tolerance.
- **Task accuracy.** Blocked: no adapted model is above its baseline (B4).
- **Compute.** NLL of fp32/bf16 on CPU: **estimate** ~1.4 min per precision in fp32 for 255,031 tokens (~3,080 tokens/s measured),
  longer for bf16 on CPU. Speed: GPU, **guess** < 0.5 GPU-h.
- **Blocked by.** GPU and permission (speed); owner permission (CPU NLL); B4 (task accuracy).

## P13. Federated evaluation and optimisation (A8)

- **State.** `vidimus.federate` (signed contributions, variance combination under a stated independence assumption, refusal below
  `MIN_PARTIES = 3`) and `vidimus.optimize` (Neyman allocation, refuses guessed variances) exist; no experiment.
- **Hypothesis.** Parties that cannot share traces obtain a joint interval whose stated assumptions hold.
- **Design.** Real: ≥ 3 independent organisations, each scoring its own data with its own judge, contributing signed metrics.
  Simulation from stored results is a **software test only** and is never reported as federated validation. Optimisation: allocate a
  gold-set extension (P5) from the stored per-stratum variances, labelled as pilot variances.
- **Existing criterion.** None. *Proposed:* the aggregate is reported with its independence assumption and the widening it would need
  under correlation (the module computes it); "corroborated" only for diverse judges.
- **Compute.** CPU.
- **Blocked by.** Partners (owner); their licences and keys.

## P14. Red-teaming and security

- **Existing criteria.** A2 (verbatim, BENCHMARK-V3 §1.6): "at least 30 injection attempts, covering the sidecar, the uploaded document
  and the specification text" — met at the deterministic layers (59 attacks counted). P4's second primary criterion for the live run.
- **Open.** 10 exposures (PI-09, EM-11, EM-13, EM-14, EM-16, EM-18, UD-01, UD-02, UD-03, SC-13). Closing EM-11/13/14/16 or PI-09 means a
  v3 of the gap-check rules, which the owner decides; a rule changed after its case's outcome is known turns the case into a test of the
  change, so new rules need **new** held-out cases.
- **Design.** G2 of P4 (models in the loop, 48 model-facing cases). *Proposed:* for rules v3, write ≥ 10 new cases per closed
  exposure family before changing the rule; report counts, not rates. External penetration test: out of scope without the owner.
- **Compute and budget.** G2: ~144 calls, within P4's budget.
- **Blocked by.** Owner: rules v3; paid budget and key.

## P15. B9 attestations

- **Existing criterion (verbatim, RP §5):** "every Axis-B run attested (configuration, dataset hash, checkpoint hash, results) and
  verifiable". State: **not met** — integrity holds for six records; identity and time for none; B6 and the B4 weights have no record.
- **Protocol (owner's steps; no key is created or used by an assistant):**
  1. The owner creates one persistent Ed25519 key on a machine separate from the experiment machine (vidimus
     `docs/B9_SIGNING_KEY_DECISION.md`).
  2. The trusted-key list is made acceptable to `vidimus.audit.trust.load_trusted_keys` (at most one current key: the five run-created
     keys get a `valid_until`, `47c1fa5f…` is explained or retired), then the new key is listed with its date.
  3. The fingerprint is published (a public commit) **before** anything is signed, so that the listing precedes the signature (lead
     > 0 s; *proposed* ≥ 24 h).
  4. `python -m research.tracking.reattest sign` on `retrospective-statement.unsigned.json` (39 files, sha256 `d4fd9719…`), then
     `verify`, which re-hashes the files and answers integrity, identity and time separately.
  5. Optional time proof (RFC 3161, OpenTimestamps or the public commit of the hash): each sends only a hash; owner's approval.
- **What it cannot do.** It does not repair the historical gaps (keys listed in the same second; earlier `b4.json`/`b5.json` signed;
  no code commit in B3–B8 receipts). It adds one dated, attributable claim about the files as they are now.
- **Compute.** None. **Blocked by.** Owner: D11.
- **State, 28 Dec.** Key handling and the retrospective attestation tool are on vidimus `feat/b9-signing-keys`; trust-layer fixes
  on a dedicated security branch (details withheld until published). Both local, not merged, not CI-verified;
  both are cryptographic changes under the dedicated-PR and 24-hour rule. No key was created or used.

## P16. B10 Hugging Face preparation

- **Existing criterion (verbatim, RP §5):** "cards, licences, metadata, evaluation results, limits, authorised checkpoints,
  reproducibility". State: **not met**.
- **Remaining steps.**
  1. Owner's written licence decision (D12): proposal CC BY-SA 4.0 for weights and tokenizer with attribution and change notice;
     Apache-2.0 for code; no GFDL. Not legal advice.
  2. Per-file authorisation of the candidate export (`model.safetensors` `359983f1…` and its configuration). Not candidates: raw
     checkpoints, B3/B4 weights, anything derived from restricted text.
  3. Reproduction from a clean checkout. *Proposed criterion, to commit before the run:* report the reproduced test perplexity and its
     difference from 31.849 with the run count (one), without an equivalence claim; identical weights are not expected
     (performance mode).
  4. Negative results of B3, B4 and B7 distributed with the card text.
- **Compute.** Reproduction: **estimate** 1.4–1.6 GPU-h (1.378 GPU-h training measured, + evaluation).
- **State, 28 Dec.** The package and export tools are on vidimus `feat/b4-b10-release-tools` (local, not merged, not CI-verified). The
  package rebuild reproduced the 13 hashes of `SHA256SUMS` on 28 Dec; the `transformers` checks have no stored output
  (`docs/SCIENTIFIC_STATUS.md` §3.1, B10-5).
- **Blocked by.** Owner: licence and authorisation; GPU for step 3. **Publication itself is not part of B10's definition and stays
  blocked until the owner authorises it.**

## Software work in progress that the protocols rely on (28 Dec 2026)

All of it is on local branches: **not merged, not pushed, not CI-verified**, awaiting the owner's review and DCO sign-off. None of it is
an experimental result and none changes a criterion.

| work | branch | protocols it serves |
|---|---|---|
| human validation kit for the 65 expected requirements | spec-conformance `feat/human-validation-kit` | P2 |
| B6 extended cases; DPLL checked against exhaustive enumeration | vidimus `test/neurosym-dpll` | P10 |
| reproducible browser tests of the A4 evidence navigator | spec-conformance `test/navigator-browser` | (A4; no protocol) |
| CPU-only, deterministic research tests in CI (no training, no download, no secret) | vidimus `ci/research-tests` | P6–P12 (software only) |
| Terraform security fixes (no `terraform apply`) | spec-conformance `fix/terraform-security` | (deployment, D14) |
| TLS, persistence and recovery of interrupted runs | vidimus dedicated security branch; spec-conformance `feat/module-hardening` | P4 (a run interrupted mid-group must be recorded as partial) |
| security hardening of services and trust (details withheld until published) | vidimus dedicated security branch | P15 |
| B9 key handling, retrospective attestation | vidimus `feat/b9-signing-keys` | P15 |
| B4 replication, export check, B10 package | vidimus `feat/b4-b10-release-tools` | P8, P16 |
| npm advisories, Next 16 (a real Clerk sign-in untested, D15) | spec-conformance `chore/npm-advisories` | (platform) |
| module hardening, optional keyword/hybrid retrieval (unmeasured) | spec-conformance `feat/module-hardening` | P3 |
| contract tests, coverage | vidimus `test/contract-and-coverage` | (A6) |
| CI action updates | `ci/maintenance` in both repositories | (all) |

## Summary of blockers

| blocker | holder | protocols |
|---|---|---|
| licence position for 3GPP/ETSI/O-RAN text | owner (rights holders) | P1, P2 stage 2, P3, P6, P10 |
| paid budget (8 USD cap) and a key used by the owner | owner | P2, P3, P4, P5, P10 (model arm), P14 |
| training permission and GPU time | owner, university server | P6, P7, P8, P9, P12 (speed), P16 (reproduction) |
| B4's gate | the result itself | P9, P10 (local model arm), P12 (task accuracy) |
| signing key (D11) | owner | P15 |
| licence and checkpoint authorisation (D12) | owner | P16 |
| rules v3 for open exposures | owner | P14 |
| federated partners | owner | P13 (real federation) |
| permission for CPU-only new measurements | owner | P11, P12 (NLL) |
