# Corpus N63B: NIST SP 800-63B-4, a separate open corpus

Prepared on 31 Dec 2026, on the owner's authorisation of the same day ("study and prepare the NIST corpus after checking its
rights; treat it as a distinct corpus; adapt the extraction methods to this domain; do not present it as a 3GPP/O-RAN
validation").

**It is not a 3GPP or O-RAN corpus.** No result on it says anything about telecom specifications, and no 3GPP/O-RAN claim of this
project rests on it.

## Rights, checked 31 Dec 2026 (not legal advice)

| point | finding | source |
|---|---|---|
| United States | "Works authored by NIST employees are not subject to Copyright protection within the United States; foreign rights are reserved." | nist.gov/open/license |
| Outside the US | NIST grants a worldwide, non-exclusive, royalty-free right to reprint, in all formats, and to make derivative works. The condition is the credit line "Republished courtesy of the National Institute of Standards and Technology." | same |
| Third-party material | "Some works published by NIST may have been written by third parties and may be subject to copyright protection." No third-party text was found in the extracted requirements; not checked line by line | same |
| Source repository | `usnistgov/800-63-4`, branch `nist-pages`, commit `4f2487bb81adecdc84ccaac6920bf0b500b379ae`. GitHub reports no recognised licence file; the repository says the official version is the PDF (doi:10.6028/NIST.SP.800-63b-4) | GitHub API, README |
| Status | final; supersedes SP 800-63B | the HTML edition |

**Uses that fit these terms:** local storage; sending to embedding and model providers; publishing evaluation results; and, with
the credit line, redistributing the text. This repository still does not commit the text: it stays in the experiment workspace, as
for any corpus (`docs/CORPUS.md`).

## Files

11 section pages of the HTML edition (`sp800-63b/<section>/index.html`), downloaded 31 Dec 2026. Their SHA-256 values are kept with
the files. Of them:

- 6 hold normative text: introduction, AAL, authenticators, events, session, syncable authenticators.
- 5 are informative: appendices on passwords, customer experience, privacy, security, and the references.

## Method, adapted to this domain

`scripts/corpus/nist_extract.py` (`--selftest`: 6 checks) differs from the 3GPP path of this repository in three ways:

1. **Only capitalised keywords are normative.** The publication says "Specific terms in CAPITALS represent normative
   requirements" (SHALL, SHALL NOT, SHOULD, SHOULD NOT, MAY). A lower-case "shall" or "may" is prose. The 3GPP detector reads the
   lower case and would over-extract here.
2. **A colon lead-in is completed by its list items.** In "Verifiers SHALL NOT: … ; …" each item becomes one requirement that
   carries the lead-in.
3. **The section path comes from the headings.**

Nothing is sent anywhere.

## Result of the extraction (descriptive)

| measure | value |
|---|---|
| requirements extracted | **502** (SHALL 305, SHALL NOT 23, SHOULD 85, SHOULD NOT 7, MAY 82); 44 of them from list items |
| per section | authenticators 257, events 98, AAL 71, session 49, syncable 24, introduction 3; informative appendices 0 |
| capitalised keyword occurrences in the 6 normative pages | 508, of which **501 (98.6 %)** appear in an extracted record; 7 do not (5 in authenticators, 2 in events), explained in "Pipeline v1" below |
| sentences with only a lower-case keyword (not extracted) | 39, of which 27 in the informative appendices |

**Limits.**

- No human has checked these 502 records, and no AI labels are presented as a human validation. The 98.6 % is the coverage of
  keyword occurrences, not a recall of requirements: a requirement without a capitalised keyword, or one split badly at a sentence
  boundary, is not measured.
- A gold set would need a person to label a sample, for example 60 sentences drawn at random from the normative pages.

## Pipeline v1: normalisation, duplicates, partitions, provenance, annotation kit (31 Dec 2026)

Scripts (Python standard library only, offline, deterministic; each has `--selftest`):

- `scripts/corpus/n63b_pipeline.py` (12 checks): normalisation, duplicates, statistics, group partitions with a leakage check,
  coverage, annotation kit, manifest.
- `scripts/corpus/n63b_agreement.py` (9 checks): validates returned annotation files and computes Cohen's kappa
  (`docs/ANNOTATION_KIT_N63B.md`).

Reproduce (`$AIB_WORK/corpus/nist-sp800-63b-4/` is the corpus root; nothing in it is modified, outputs go to `pipeline-v1/`):

```
python3 -I scripts/corpus/nist_extract.py --selftest
python3 -I scripts/corpus/n63b_pipeline.py --selftest
python3 -I scripts/corpus/n63b_agreement.py --selftest
python3 -I scripts/corpus/n63b_pipeline.py --corpus-root "$AIB_WORK/corpus/nist-sp800-63b-4" \
    --out "$AIB_WORK/corpus/nist-sp800-63b-4/pipeline-v1"
```

The pipeline first re-runs `nist_extract.py` on `raw/` and stops unless the result equals `requirements.jsonl` (it does). Two runs give
byte-identical outputs.

Outputs in `pipeline-v1/`: `records.jsonl` (original `text`, `text_normalised`, the changes applied, hashes, partition, group,
duplicates of each record), `splits/{train,validation,test}.jsonl`, `duplicates.json`, `partitions.json`, `stats.json`,
`coverage.json`, `annotation/n63b_annotation_kit{,_blind}.csv`, and `manifest.json` (source repository, branch and commit, every input
and output with its SHA-256 and its path relative to the corpus root, SHA-256 of both scripts, parameters, and the licence status as
written in the "Rights" section above, with no new conclusion).

**Normalisation.** Unicode NFC, zero-width characters removed, white-space runs to one space, typographic quotes to ASCII. The
original text is kept; the normalised text is a separate field. On the 502 records: 36 changed (quotes only), 466 unchanged.

**Statistics.**

| measure | value |
|---|---|
| per keyword | SHALL 305, SHALL NOT 23, SHOULD 85, SHOULD NOT 7, MAY 82 (MUST: 0) |
| per page | authenticators 257, events 98, AAL 71, session 49, syncable 24, introduction 3 |
| sections (page :: heading) | 78; largest: Password Verifiers 39, AAL Authenticator and Verifier Requirements 22, Session Bindings 21 |
| from list items / with more than one keyword | 44 / 32 |
| length in words | min 5, p25 15, median 21, p75 29, p90 39, max 57 (mean 23.1); characters: median 139.5, max 376 |

**Duplicates (reported, not dropped).** Exact = same SHA-256 of the folded text (normalised, case-folded, words only); near = word
3-shingle Jaccard >= 0.70 on the folded text. The threshold was set before looking at the pairs; the sensitivity of the pair count is
shown so another threshold can be judged: pairs with Jaccard >= 0.5 / 0.6 / 0.7 / 0.8 / 0.9 / 1.0: 88 / 62 / 42 / 34 / 27 / 26.

| measure | value |
|---|---|
| exact-duplicate groups | 15 groups, 35 records; 13 of the groups span two or more sections (e.g. single- vs. multi-factor OTP authenticators and verifiers repeat the same sentences) |
| near-duplicate pairs (>= 0.70) | 42, of which 16 below 1.0; 30 of the 42 join records of different sections |
| records in at least one duplicate relation | 56 |

**Partitions by group.** A group is a connected component of the graph that joins records of the same section and records that are
exact or near-duplicates; a whole group goes to one partition. Groups are placed largest first (ties broken by a seeded hash, seed
`n63b-split-v1`), each to the partition furthest below its target share (70 / 15 / 15). Section grouping alone is not enough here:
the 13 exact-duplicate groups that span sections would leak across partitions.

| partition | records | groups | sections | SHALL / SHALL NOT / SHOULD / SHOULD NOT / MAY |
|---|---|---|---|---|
| train | 350 | 49 | 52 | 211 / 19 / 65 / 7 / 48 |
| validation | 76 | 9 | 15 | 44 / 3 / 10 / 0 / 19 |
| test | 76 | 10 | 11 | 50 / 1 / 10 / 0 / 15 |

68 groups; the largest has 50 records (Password Verifiers + Look-Up Secret Verifiers, joined by shared rate-limiting and hashing
sentences). The leakage check, written independently of the assignment, verifies that every section, every exact-duplicate group,
every near-duplicate pair and every identical folded text sits in one partition; it passed (78 sections, 15 groups, 42 pairs). If it
fails the script exits with status 3 and lists the violations.

**Coverage, recomputed.** Capitalised keyword occurrences in the text blocks of the six normative pages: **508, of which 501 (98.6 %)
are in a sentence contained in an extracted record**; the count over all visible text of the pages is also 508, so no keyword sits
outside the parsed blocks, and the five informative pages hold none. All 7 misses (5 authenticators, 2 events) have one cause: a colon
lead-in ("... in one of the following ways:") followed by a *loose* list, whose items are wrapped in `<li><p>...</p></li>`. The
extractor sees those items as paragraphs, so the lead-in is dropped and the items are not attached. The 7 lead-ins are followed by 22
list blocks: 13 contain their own keyword and were extracted alone, without the lead-in; **9 carry no keyword and are missing from the
dataset**, a known recall loss of the v1 extraction. `coverage.json` lists each miss with its context.

**Annotation kit.** `docs/ANNOTATION_KIT_N63B.md`: a blind CSV and one with the automatic modality in a column marked as automatic,
a 102-row (20 %, stratified by keyword) double-annotation subset, Cohen's kappa, proposed acceptance criteria. No annotation collected.

**Limits.**

- Coverage is of keyword occurrences, not recall of requirements (unchanged from above); the loose-list defect costs at least the 9
  items above. Fixing it in `nist_extract.py` would change record ids, so it belongs to a v2 extraction with a new manifest.
- Validation and test are small (76 each) and made of few groups (9 and 10), dominated by a handful of sections; SHOULD NOT falls
  entirely in train. Scores on them carry wide intervals and reflect those sections; this is the price of a split without leakage.
- The 0.70 near-duplicate threshold is a choice; paraphrases with a Jaccard below it
  are not caught, and the group structure would change with another threshold.
- No record is human-validated; the dataset is a set of candidates.

## What it can be used for next (not done)

- A human-labelled sample, then precision and recall of this extractor and of the LLM extraction step.
- Ingestion into the graph and vector stores with a corpus manifest entry (`docs/CORPUS.md`, basis `public_domain` in the US and
  `licence` elsewhere, with the credit line). This sends clause text to the embedding provider, at about 0.001 USD for this size.
- Conformance runs of synthetic implementation documents against SP 800-63B. Their results would be stated as results on NIST
  text only.
