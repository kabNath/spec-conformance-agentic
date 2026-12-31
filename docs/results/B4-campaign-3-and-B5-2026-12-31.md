# Results: B4 campaign 3 (harness defects fixed) and B5 (DPO, RLVR)

**Protocols:**
- `docs/prereg/B4-campaign-3-2026-12-31.md`, with amendments 1 and 2. Both amendments were written before the step they govern.
- `docs/prereg/B5-2026-12-31.md`.

**Code:** Vidimus `fix/b4-reachability`. The branch is local and waits for the owner's DCO sign-off.
- `3d9f81b`: training subset and decode budget;
- `8a541bd`: the memorisation check's learning rate;
- `9bdb5a8`: sealed-test opener;
- `76b84f9`: B5;
- `7fdd822`: B5 decision.

**Base:** the corrected 98.3 M model. **Hardware:** one RTX 4090.

## 1. Why the earlier B4 "negative results" were invalid

Three defects were found in the B4 harness. They were present in the historical campaign and in C2.

| defect | effect | fixed by |
|---|---|---|
| `--train-items 2000` took the first 2,000 lines of a task-ordered file before shuffling | `legitimate_refusal` (51 of 200 scored items) was never trained on: 0/51 in all 18 C2 arms | per-task proportional sampling before truncation |
| decode cap of 12 tokens | `structured_extraction` targets are 23–24 tokens: 0/31 whatever the model learned | budget = longest training target + 4 (28) |
| the memorisation diagnostic trained at a hard-coded lr of 1e-3 | full fine-tuning collapsed to answering "no"; the diagnostic failed for a reason unrelated to the path it tests | the diagnostic uses the experiment's lr |

The first two defects made 82 of the 200 scored items unreachable, which capped accuracy at 0.59 against a baseline of 0.795. The stage now refuses to score while any scored item is unreachable. Regression tests fail on the old behaviour. The historical and C2 B4 receipts are kept unchanged, and are relabelled **invalid: implementation defect**.

## 2. B4 stage A: C2 again with only the fixes changed

**Settings:** lr 1e-4, 1 epoch, 2,000 training items (now covering every task), LoRA rank 8, the same 200 validation items, and the same sealed test digest.

**Memorisation diagnostic:** passed, 0/8 → 8/8, in all three replicates.

### Validation (200 items; the majority baseline is 159/200 = 0.795 [0.734, 0.845])

| arm | primary | r1 (train seed 1) | r2 (train seed 2) |
|---|---|---|---|
| without CPT, full | 0.950 | **0.985** | **0.965** |
| without CPT, LoRA | 0.790 | 0.660 | 0.745 |
| without CPT, QLoRA | 0.775 | 0.660 | 0.730 |
| with CPT, full | **0.970** | 0.985 | 0.920 |
| with CPT, LoRA | 0.760 | 0.670 | 0.730 |
| with CPT, QLoRA | 0.775 | 0.685 | 0.725 |

- **The gate passes in all three replicates.** The best arm is the full fine-tune each time, and its Wilson interval lies above the baseline's.
- **LoRA and QLoRA do not beat the baseline in any replicate.** That is a negative result for those arms at rank 8, one epoch and lr 1e-4. Their configuration was not tuned.
- Training took about 41 s per replicate for six arms.

### Sealed test, opened once per replicate for the frozen best arm (727 items)

| replicate | arm | test accuracy | majority baseline on test | gate |
|---|---|---|---|---|
| primary | with CPT, full | **0.948** [0.929, 0.962] | 0.770 [0.738, 0.799] | passed |
| r1 | without CPT, full | **0.962** [0.945, 0.973] | 0.770 | passed |
| r2 | without CPT, full | **0.952** [0.934, 0.965] | 0.770 | passed |

Per task on the test set (primary; the baseline in brackets):

| task | primary (baseline) |
|---|---|
| justification | 0.946 (0.500) |
| legitimate refusal | 1.000 (1.000) |
| modality classification | 0.927 (0.518) |
| requirement detection | 0.974 (0.969) |
| structured extraction | 0.827 (0.518) |

The macro-average over the five tasks is 0.935, against 0.701 for the baseline.

The test count is 727 records. Amendment 2 said 726, which was a count of lines: the file has no final newline.

**Decision: B4 is validated**, on validation and on the sealed test, in all three replicates.

**What this means:**
- The gains come from the three tasks where the baseline is weak: justification, modality and structured extraction.
- On requirement detection (97 % "no") and refusal (a constant answer), the model only matches the lookup.
- The tasks are rule-generated from keyword-selected WikiText. 89 % of task 13-grams occur in the pretraining text (historical contamination check).
- **This is not telecom-requirement accuracy, and not a human-validated label set.**

## 3. B5: DPO and RLVR from each replicate's best B4 arm

**Settings:**
- 200 steps, batch 8, lr 1e-6, on 1,600 training prompts.
- DPO: beta = 0.1. The pairs were 7 % model errors and 93 % label-set hard negatives.
- RLVR: k = 4, the verifier as the only reward, KL coefficient 0.05.
- Each run took about 1 minute of training.

### Primary criterion (200 validation items, exact McNemar, Holm over the 2 methods)

| replicate | method | before → after | items gained / lost | p | Holm |
|---|---|---|---|---|---|
| primary | DPO | 0.970 → 0.955 | 4 / 7 | 0.549 | – |
| primary | RLVR | 0.970 → **0.990** | 4 / 0 | 0.125 | not significant |
| r1 | DPO | 0.985 → 0.935 | 1 / 11 | **0.006** | significant **decrease** |
| r1 | RLVR | 0.985 → **0.995** | 2 / 0 | 0.500 | not significant |
| r2 | DPO | 0.965 → 0.870 | 4 / 23 | **0.0003** | significant **decrease** |
| r2 | RLVR | 0.965 → **0.985** | 4 / 0 | 0.125 | not significant |

**Decision:** no method passes, so the sealed test is not opened for B5.

- **RLVR: not conclusive.** It improved in all three replicates and never lost an item: 10 items gained, 0 lost in total. As stated in advance, the B4 ceiling leaves 6, 3 and 7 errors, so the exact test cannot reach significance. In r1 it cannot go below p = 0.25 whatever happens.
  - In the last steps, no group carried a learning signal: every group of 4 samples was all-correct.
  - The reward rate on training prompts was 96–97 %. There is almost nothing left to learn from this verifier.
- **DPO: negative.**
  - It reached preference accuracy 1.0 on its training pairs, with a margin of about 2.4–2.9.
  - Yet it lowered validation accuracy in every replicate, significantly in r1 and r2. The losses were on modality classification (0.968 → 0.613 in r2) and structured extraction.
  - The likely mechanism: most rejected answers were other valid labels of the same task. Pushing their likelihood down also lowers the likelihood of those labels where they are correct. This is a known DPO failure mode, and it was not prevented by beta = 0.1 at 200 steps.

The secondary exploratory measure on all 743 validation items is in `docs/results/B5-secondary-2026-12-31.md`: RLVR separates in all three replicates there (43 items gained, 1 lost; exploratory, and not independent of the 200 primary items), and the DPO harm is confirmed.

## Cost

- GPU:
  - B4: about 2 min of training for 18 arms, plus scoring;
  - test opening: about 5 min;
  - B5: about 6 min of training plus scoring.
- OpenRouter spend: none.

## Commit identifiers

The commit ids above are those of the code that ran. Vidimus keeps them on the local branches `backup/run-code/exp-b3-campaign` and `backup/run-code/fix-b4-reachability`. The branches prepared for the owner's sign-off are `exp/b3-campaign` and `fix/b4-reachability`:
- they carry the same changes, re-applied without a merge commit;
- the only difference in content is the separate `fix/token-stream-order` change, which merges on its own;
- their ids change again at sign-off, because `git rebase --signoff` rewrites commits.
