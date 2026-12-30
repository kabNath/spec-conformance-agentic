# Campaign C2: B3, B4, B7 and B8 on the corrected base, results

Pre-registration: `docs/prereg/C2-corrected-base-2026-12-31.md`, committed (`dfcfb2f`) before any stage ran. The rules below are
the ones fixed there; none was changed afterwards.

**Status: local experiment, not merged.** The code is on the Vidimus branch `exp/c2-corrected-base`, which awaits the owner's DCO
sign-off. The Vidimus commit ids quoted here are those before sign-off: signing rewrites them, and the originals stay on
the owner's local backup branches. The receipts are kept in the experiment workspace, unsigned (decision D11); their SHA-256 digests are in an unsigned
manifest.

## Run

| item | value |
|---|---|
| code | Vidimus `e55fb26` (clean tree), recorded in every receipt |
| base | `runs/ladder/124m-s1234-rerun`, 98,342,400 parameters, SHA-256 `171b31e3…2525` (checked by the runner) |
| data | `prepare` with seed 1234 reproduced the historical task files byte for byte; test seal `baa39b47e74cb783`, unchanged, never scored |
| hardware | one RTX 4090, 30 Dec 2026, 18:21–19:09 UTC (47 min for all stages) |
| runs | primary (historical protocol), r1 (`--train-seed 1`), r2 (`--train-seed 2`) |
| cost | electricity only; no paid service |

## Decisions

| stage | rule (pre-registered) | primary | r1 | r2 | decision |
|---|---|---|---|---|---|
| B3 | general loss rises by ≤ 5 % | +18.86 % | +17.42 % | +18.00 % | **fails** in all three runs |
| B4 | best arm beats the majority baseline, Wilson 95 % intervals not overlapping | 0.400 [0.335, 0.469] | 0.545 [0.476, 0.613] | 0.495 [0.427, 0.564] | **blocked** in all three: every arm is *below* the baseline 0.795 [0.734, 0.845] |
| B5 | trains only if B4 passes in all three runs | — | — | — | **blocked**; nothing trained |
| B7 probe | decodable only outside n ≤ d+1, permutation test, Holm | 12/12 layers inconclusive (n = 395, d = 768) | | | **inconclusive** |
| B7 probe, 64-d projection (secondary) | same | no layer above its controls | | | **not established**; the property is 99 % one class, so the probe has little to separate |
| B7 patching | recovery at every layer = no localisation | every layer recovers > 0.8 | | | **no localisation** |

These are negative results for the method at this scale and data. They are not implementation defects: the stages ran to
completion, their gates were evaluated as written, and the test split was never read.

## B4 by arm (accuracy on the same 200 validation items, Wilson 95 %)

| arm | historical (22 Dec, faulty base) | C2 primary | C2 r1 | C2 r2 | spread over C2 runs |
|---|---|---|---|---|---|
| without CPT, full | 0.365 [0.301, 0.434] | 0.325 [0.264, 0.393] | 0.545 [0.476, 0.613] | 0.495 [0.427, 0.564] | 0.220 |
| without CPT, LoRA | 0.460 [0.392, 0.529] | 0.375 [0.311, 0.444] | 0.385 [0.320, 0.454] | 0.410 [0.344, 0.479] | 0.035 |
| without CPT, QLoRA | 0.455 [0.388, 0.524] | 0.365 [0.301, 0.434] | 0.395 [0.330, 0.464] | 0.405 [0.339, 0.474] | 0.040 |
| with CPT, full | 0.390 [0.325, 0.459] | 0.395 [0.330, 0.464] | 0.535 [0.466, 0.603] | 0.480 [0.412, 0.549] | 0.140 |
| with CPT, LoRA | 0.390 [0.325, 0.459] | 0.400 [0.335, 0.469] | 0.445 [0.378, 0.514] | 0.445 [0.378, 0.514] | 0.045 |
| with CPT, QLoRA | 0.370 [0.306, 0.439] | 0.365 [0.301, 0.434] | 0.410 [0.344, 0.479] | 0.435 [0.368, 0.504] | 0.070 |

Reading, by the pre-registered rule ("changed" only when the intervals do not overlap):

- **Primary against history (same protocol, only the base differs):** no arm changed. Every pair of intervals overlaps. This
  does not show that the two bases are equivalent for B4; at n = 200 an interval is about ±0.07 wide.
- **Replicates:** full fine-tuning without CPT ranges from 0.325 to 0.545 with the training seed alone. Its r1 interval does not
  overlap the historical one. That is a seed effect, not a base effect: the primary run, at the historical seed, does not differ.
  The seed spread of full fine-tuning (0.14–0.22) is as large as most differences between arms, so the ranking of arms in one run
  should not be read as a ranking of methods.
- **Within runs (exploratory, McNemar with Holm over 15 pairs):** in r1, full with CPT beats LoRA with CPT (20 against 2
  discordant items, p = 0.0001, significant after Holm). In r2 the same comparison gives p = 0.016, which is not significant after
  Holm. In the primary run, p = 1.0.

## B3: a defect in the measurement, and a diagnostic

Two defects of the B3 measurement were found during C2 and fixed on the Vidimus branches:

1. **Before and after were read on different windows.** One validation stream was shared by the "before" measurement, the
   evaluations inside training and the "after" measurement, so each read other windows (`exp/c2-corrected-base`, `66981f2`).
2. **The token order depended on the process.** `TokenStream` seeded its shuffle with Python's `hash(split)`, which changes
   between processes. That is why the "before" loss differs between the three runs (3.0301, 3.0365, 3.0413), and why a resumed
   run reshuffled its data (`fix/token-stream-order`, `df60968`).

**Post-hoc diagnostic** (`research/launch/fullpass.py`, written after the decisions; it changes no gate). Each checkpoint was
measured on all 249 windows of the validation file, in file order, so before and after see the same text. The paired increase
has a bootstrap 95 % interval over windows; windows are contiguous text, so the interval is optimistic.

| pair | before | after | change | increase [95 %] | windows worse |
|---|---|---|---|---|---|
| C2 primary | 3.0138 | 3.5715 | +18.50 % | 0.558 [0.549, 0.567] | 249/249 |
| C2 r1 | 3.0138 | 3.5699 | +18.45 % | 0.556 [0.547, 0.565] | 249/249 |
| C2 r2 | 3.0138 | 3.5725 | +18.54 % | 0.559 [0.550, 0.568] | 249/249 |
| historical (22 Dec) | 3.4664 | 4.0522 | +16.90 % | 0.586 [0.576, 0.596] | 249/249 |

The measurement defect did not decide the outcome. On identical windows, B3 is more than three times over its 5 % budget in
every run, historical included. As the pipeline notes, the B3 corpus is a keyword-selected slice of the pretraining
distribution. At 400 steps, a learning rate of 1e-4 and replay 0.5, continued pretraining degrades the general loss; B3 is not a
domain test (B1 is blocked).

## B8

| measure | historical | C2 |
|---|---|---|
| quantisation, 16 windows (runner default) | bf16 +0.0006, nf4 +0.0338 nats | bf16 −0.0001, nf4 +0.0146 nats |
| quantisation, 256 windows, paired (secondary) | — | bf16 +0.00055 [0.00031, 0.00078]; nf4 +0.0152 [0.0136, 0.0167] |
| memory | bf16 2.00×, nf4 3.88× | same |
| prefill / decode | 148,163 tok/s; 2.66 ms/token | 142,963 tok/s; 5.21 ms/token |

- The 16-window figures carry no interval, so no change is claimed between the two bases.
- The architecture is identical, so the decode gap reflects machine conditions during a single timing run, not the model. B8 timings
  are not a controlled benchmark.

## Explained discrepancy: the majority baseline's interval

The historical majority baseline reads 0.795 [0.7284, 0.8407] and C2 reads 0.795 [0.7337, 0.8451], on the same 200 items with the same
159 correct answers (16 + 51 + 20 + 55 + 17).

- C2's interval is the Wilson interval of 159/200.
- The historical one is that of **158/200**. The code that wrote the 22 Dec receipt (`d55ee3a`) rebuilt the count as
  `sum(accuracy × n)` from accuracies rounded to four decimals, which gives 158.998. It then truncated that with `int()`.
- `03877fd` (22 Dec) replaced it with integer counts.

The historical B4 decision is unaffected: its best arm's upper bound, 0.529, is far below both lower bounds.

## What this does and does not show

- It shows that, at 98 M parameters on this keyword-selected WikiText task set, re-training the base with the corrected
  schedule does not unblock B3, B4 or B5. All three runs agree.
- It does not show that the bases are equivalent, and it says nothing about real specifications or larger models.
- B7 stays unreadable at this n and with this class balance. A probe needs a balanced property and n well above d.
