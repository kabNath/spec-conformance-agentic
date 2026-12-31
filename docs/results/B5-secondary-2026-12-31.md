# B5 secondary measure: all 743 validation items (exploratory, NOT gating)

This measure was pre-registered as **exploratory and not gating** (`docs/prereg/B5-2026-12-31.md`). It does not change the B5 decision: **no method passed the primary criterion.**

The 743 items include the 200 primary items. This is therefore not an independent sample, and it cannot serve as a confirmation.

**Code:** `research/adapt/b5_secondary.py`. **Test:** exact two-sided McNemar on paired per-item outcomes. No multiplicity correction: this is exploratory.

| replicate | start (best B4 arm) | RLVR | items gained / lost | p | DPO | items gained / lost | p |
|---|---|---|---|---|---|---|---|
| primary | 0.957 [0.940, 0.969] | **0.977** [0.964, 0.986] | 16 / 1 | 0.0003 | 0.958 | 16 / 15 | 1.0 |
| r1 | 0.966 [0.951, 0.977] | **0.980** [0.967, 0.988] | 10 / 0 | 0.002 | 0.934 | 6 / 30 | 7e-5 |
| r2 | 0.953 [0.935, 0.966] | **0.976** [0.962, 0.985] | 17 / 0 | 2e-5 | 0.879 | 15 / 70 | 1e-9 |

## Reading

- **RLVR's direction is the same as on the 200 primary items, and with more items the exact test separates it in all three replicates.** In total, 43 items were gained and 1 was lost. That is a signal worth confirming. It is not a validation: the primary criterion was fixed in advance on 200 items, and it failed for lack of power.
- **DPO's harm is confirmed on the larger set** in r1 and r2.
- **A confirmation of RLVR would need** a new pre-registration with an evaluation set chosen *before* any run, and enough items for adequate power. For example: the unused 543 validation items alone, or a newly generated split. The sealed test stays unopened for B5.
