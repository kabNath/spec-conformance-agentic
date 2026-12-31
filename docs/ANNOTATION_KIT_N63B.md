# Human-validation kit: N63B candidate requirements (NIST SP 800-63B-4)

Kit version `n63b-kit-v1`, made by `scripts/corpus/n63b_pipeline.py` (pipeline `n63b-pipeline-v1.0.0`). Status: **ready to use, not
used yet. No candidate has been checked by a human.** The thresholds below are the **proposed** ones of
`docs/HUMAN_VALIDATION_PROTOCOL.md` (section 9) and must be confirmed by the repository owner before any annotation is collected.

N63B is a corpus distinct from 3GPP/O-RAN (`docs/CORPUS_NIST_SP800_63B.md`). Whatever this kit measures is a result on NIST text
only and says nothing about telecom specifications.

The synthetic set of the repository (`demo/extraction-set/`, 15 invented documents, 65 expected requirements) already has its own kit:
`docs/HUMAN_VALIDATION_PROTOCOL.md` and `scripts/hv-package.ts`, `hv-validate.ts`, `hv-report.ts`. This kit does not replace it; it
follows the same rules (in particular the rule on AI labels) for the NIST candidates.

## 1. What is annotated

The 502 candidate requirements extracted deterministically from the six normative pages of SP 800-63B-4 (capitalised keyword
sentences; a colon lead-in is joined to each item of its list). The question is whether each candidate is a real requirement of the
publication and which modality it carries. Precision of the extractor follows from the answers; its recall does not (requirements
without a capitalised keyword, and the items of loose lists described in `docs/CORPUS_NIST_SP800_63B.md`, are not in the list).

## 2. Files

In `$AIB_WORK/corpus/nist-sp800-63b-4/pipeline-v1/annotation/` (the text stays in the experiment workspace, not in this repository):

| file | content | use |
|---|---|---|
| `n63b_annotation_kit_blind.csv` | one row per candidate: `id`, `section` (page :: heading), `text` (normalised), `double_annotation`, then the empty annotator columns | **the file annotators receive** (default) |
| `n63b_annotation_kit.csv` | the same, plus `extracted_modality_AUTOMATIC_not_human` | for the comparison extractor vs. humans after annotation; give it to annotators only if the owner accepts the anchoring risk, and record that choice |

Annotator columns, empty in both files: `is_requirement`, `modality`, `notes`, `annotator_id`, `date`.

The SHA-256 of both files is in `pipeline-v1/manifest.json`; check it before sending a package, and keep the returned files next to it.

## 3. The rule on automatic labels

**Any automatic pre-label is NOT human annotation.** The extracted modality is produced by a regular expression, and any label suggested
by a model, the project's extractor or any other tool is automatic. Concretely:

- automatic values live only in the column `extracted_modality_AUTOMATIC_not_human`, never in an annotator column; the blind file has
  no automatic value at all;
- `scripts/corpus/n63b_agreement.py` never reads that column as an answer; the extractor vs. annotator comparison is printed in a
  separate block labelled as automatic-vs-human;
- annotators do not use an AI system to decide, suggest or check an answer, and say so when they return the file (write
  `no AI used` in `notes` of the first row);
- a file filled in, even partly, by a model is not a returned annotation and is not reported as one.

## 4. Label definitions

`is_requirement`:

- `yes`: the text, read in its section, states an obligation, prohibition, recommendation or permission of SP 800-63B-4 on some party
  (CSP, verifier, RP, subscriber, authenticator...). Capitalised SHALL / SHOULD / MAY in the text is the publication's own signal
  ("Specific terms in CAPITALS represent normative requirements").
- `no`: the text is not a requirement: for example a definition, an example, a sentence that only repeats or refers to a requirement
  stated elsewhere with no content of its own, or a fragment cut so badly that no requirement can be read from it. Then `modality` is
  `none` (or `unsure`).
- `unsure`: you cannot decide from the text and its section; say why in `notes`.

`modality` (of the requirement as stated, not of the keyword alone): `SHALL`, `SHALL NOT`, `SHOULD`, `SHOULD NOT`, `MAY`, `none`,
`unsure`. When a candidate holds several requirements with different modalities, give the first one stated and write `several` in
`notes`. A lead-in joined to a list item ("Verifiers SHALL NOT: impose composition rules;") is one requirement whose modality is the
lead-in's.

`notes`: free text; also use it to flag a candidate that is a requirement but badly cut (`cut`), merges several requirements
(`several`) or depends on its lead-in (`lead-in`).

`annotator_id`: a pseudonym chosen by the owner (no name, no e-mail). `date`: `YYYY-MM-DD`.

## 5. Double annotation and agreement

- Annotator A labels all 502 rows.
- Annotator B, working independently and without seeing A's file, labels the rows with `double_annotation = yes`: 102 rows, a seeded
  random 20 % drawn within each extracted keyword (ceil(20 %) per keyword, seed `n63b-double-annotation-v1`), so the rare modalities
  (SHOULD NOT: 7 candidates) are present.
- Agreement is computed on those rows only:

```
python3 -I scripts/corpus/n63b_agreement.py --kit <pipeline-v1>/annotation/n63b_annotation_kit.csv \
    --a <A.csv> --b <B.csv> --out <report.json>
```

  It checks the files (same ids and text as the kit, valid labels, one annotator id per file, two different ids, ISO dates), then
  reports for `is_requirement` and `modality`: n, percent agreement, each annotator's counts per category (to show prevalence), Cohen's
  kappa (`unsure` is its own category; *undefined* rather than 1 when chance agreement is 1), a 95 % analytic interval and a 95 %
  bootstrap interval (2,000 seeded resamples). Passing the blind kit instead of the full one omits the automatic-vs-human block.
- Disagreements are adjudicated by discussion between A and B, or by a third person; the adjudicated label is recorded in a third file
  with its own `annotator_id` (`adjudicated`). The raw files of A and B are kept unchanged.

Read with care: with n = 102 and most candidates expected to be requirements, kappa can be low while agreement is high (the kappa
paradox); the category counts show it. The large-sample analytic interval is unreliable in that case; the bootstrap interval is
reported beside it.

## 6. Acceptance criteria (PROPOSED, to be confirmed by the owner)

| criterion | proposed value |
|---|---|
| reliability, per question (`is_requirement`, `modality`) | percent agreement >= 0.85 **and** Cohen's kappa >= 0.60; when kappa is undefined, percent agreement must be 1.00 (same values as `docs/HUMAN_VALIDATION_PROTOCOL.md`) |
| a candidate is confirmed | adjudicated `is_requirement = yes` and adjudicated `modality` equal to the extracted one |
| extractor precision can be reported | reliability met for `is_requirement`; then precision = confirmed / decided candidates, with its Wilson 95 % interval |

What follows from the outcome:

- Reliability not met: the answers to that question are not trusted. Clarify the definitions, then annotate again with a new subset
  seed; both rounds are reported, neither is discarded.
- Reliability met: precision and modality accuracy of the extractor may be reported **as results on NIST SP 800-63B-4**, with the kit
  hash, the date, the number of annotators and the intervals. Candidates judged `no` are listed for the owner; they are not removed from
  the dataset automatically, and a corrected dataset gets a new version and a new manifest.
- In no case does this kit measure recall, nor validate anything about 3GPP/O-RAN.

## 7. Time estimate (estimate, not measured)

About 20 s per candidate for a reader who knows the domain: about 2 h 50 min for annotator A (502 rows), about 35 min for annotator B
(102 rows), plus about 15 min reading this page.
