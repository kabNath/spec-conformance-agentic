# Pre-registration: campaign C2, B3, B4, B7 and B8 on the corrected base

Written and committed on 31 Dec 2026 **before any stage of this campaign ran**. On 31 Dec 2026 the owner authorised repeating
B3, B4, B7 and B8 on the 98.3 M model re-trained with the corrected learning-rate schedule. They asked that the old checkpoints
and results be kept intact, and that the new experiments form a separate campaign with their own configurations, measures and
evidence. B5 (DPO, RLVR) runs only if B4 actually meets its criteria.

Code: `research/launch/c2.py` and the new `--train-seed` option of `research/adapt/pipeline.py`. Both are on the Vidimus
branch `exp/c2-corrected-base`, at `e55fb26`, which is based on `feat/b9-signing-keys`. The branch is not merged: Vidimus
requires the owner's DCO sign-off. Every receipt records the commit it ran from.

## Why

The 21 Dec pretraining run restarted its learning-rate schedule every 200 steps (`docs/results/B2-ladder-2026-12-30.md`). The
historical B3, B4, B7 and B8 results describe that faulty model. C2 asks whether they change when the only difference is the
base model.

## Base and preserved history

- **Base:** `runs/ladder/124m-s1234-rerun` (B2 ladder, 98,342,400 parameters, 4,963 steps, full-pass validation loss 3.0149).
  Its checkpoint has SHA-256 `171b31e36ea37e8f80b1f4d92f17c751f1d7b45eb70c1e858f542ffbdd232525`. The runner refuses any
  other file.
- **History, read only:** the adaptation run `adapt/20261222T032523Z` and the B7/B8 run `advanced/manual-20261222T054307Z`
  are neither modified nor re-scored. C2 writes only under its own directory `c2/`, in the experiment workspace outside the
  repositories.

## Protocol

### Primary run: the historical protocol, unchanged

These are the arguments of the 22 Dec adaptation run: seed 1234; B3 with 400 steps, batch 8 × accumulation 4, learning rate
1e-4, replay ratio 0.5, 10 evaluation batches; B4 with full fine-tuning, LoRA and QLoRA (rank 8), one epoch, 2,000 training
items, 200 scored validation items, learning rate 1e-4. B4 has the same two arms, without and with continued pretraining. The
arm with continued pretraining starts from the C2 B3 checkpoint whatever B3's gate says, as on 22 Dec.

- **Tasks:** `prepare` is run again with seed 1234. Its task files, test seal and B3 texts are compared byte for byte with the
  historical ones. If any differ, C2 uses copies of the historical files, so the 200 scored items are the same as on 22 Dec,
  and the difference is reported.
- **Test split:** sealed, never scored. The seal check is part of B4's gates.

### Replicates

Two further runs, `r1` and `r2`, with `--train-seed 1` and `--train-seed 2`. They use the same tasks, the same scored items and
the same arguments. Only the order of the training items and the initial adapter weights change; the B3 training stream is
re-seeded too. They give a spread between three runs, not a confidence interval.

### B7 and B8

- **B7:** probe, ablation and patching with the runner's defaults (last-token pooling, 64 sequences, 8 pairs, seed 0, 999
  permutations), on the C2 validation tasks (the same file as on 22 Dec if `prepare` is identical).
  - **Secondary:** the same probe with a 64-dimensional projection (`--project-dim 64`), which leaves the n ≤ d + 1 regime
    that made every historical layer inconclusive.
- **B8:** benchmark and quantisation with the runner's defaults (fp32, bf16, nf4; 16 windows of 256 validation tokens), as on
  22 Dec.
  - **Secondary:** fp32, bf16 and nf4 on the first 256 windows of 256 validation tokens (65,536 tokens). The mean paired NLL
    increase per window is reported with a 95 % percentile bootstrap interval (10,000 resamples over windows, seed 20261231).
    The windows are contiguous text and are not independent, so the interval is indicative.

## Decision rules, fixed now

| item | rule | unchanged from |
|---|---|---|
| B3 | passes if the general-domain loss rises by at most **5 %** (`--max-forgetting 0.05`) | historical gate |
| B4 | passes if the best arm (chosen on validation) beats the majority-class baseline on the same 200 items, the 95 % Wilson intervals **not overlapping** (`gate_b4_beats_majority`), and the test seal matches | historical gate |
| B5 | trains **only if B4 passes on the primary run and on both replicates**; otherwise it is recorded as blocked and nothing is trained | stricter than the historical rule (primary only), never looser |
| B7 probe | a layer is decodable only as the runner defines it (outside the n ≤ d + 1 regime, permutation test with Holm correction); else inconclusive | runner |
| B7 patching | localised only as the runner defines it; recovery at every layer is "no localisation" | runner |

## Comparisons and their reading

- **C2 against history**, per stage and per B4 arm: both values with their intervals. "Changed" is said only when the 95 %
  intervals do not overlap. Otherwise the difference is not established, and no equivalence is claimed. The six historical
  arms have no per-item predictions in their receipt, so no paired test with history is made.
- **Within C2**, the six arms of each run: exact McNemar with Holm correction over the 15 pairs, as the pipeline computes it.
  This is exploratory.
- **Spread:** per arm, the range over the three runs.

## Not claimed in advance

No claim about real specifications: the tasks are built from a keyword-selected subset of WikiText-103, not from a domain
corpus (B1 is blocked). No claim beyond this model size and this data.

## Signing

Nothing is signed. No key is registered (decision D11), and the runner creates none. The receipts and an unsigned manifest of
their SHA-256 digests are kept in the campaign directory. They can be covered later by a statement signed with a registered
key, which must say it is retrospective.
