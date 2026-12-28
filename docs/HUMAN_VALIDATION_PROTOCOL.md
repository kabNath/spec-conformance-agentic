# Human validation protocol: `demo/extraction-set/`

Protocol version `hv-protocol-v1`. Status: **ready to use, not used yet. No item of the set has been validated by a human.**
The thresholds in section 9 are **proposed** and must be confirmed by the repository owner before any package is sent out.

## 1. What is being validated, and where it comes from

`demo/extraction-set/` holds 15 short implementation documents (`doc-NN.txt`, 3 to 6 sentences each, 67 sentences in all) and, for each,
an expected list (`doc-NN.expected.json`) with:

- 65 expected atomic requirements, each with the number of the sentence it comes from (`source_sentence`);
- 14 sentences marked as not being requirements (`non_requirement_sentences`).

The set is the reference for `scripts/eval-extraction.ts`, which would measure the recall and precision of the requirement-extraction
step. That script calls a paid model and has never been run. Its numbers would only mean something if the reference is right; this
protocol is how a human checks that.

What is known about the provenance of the set:

- It was added in one commit on 6 Oct 2026, whose message says "15 invented implementation documents with expected atomic
  requirements (to be validated by a human)". The commit carries a `Co-Authored-By` trailer for an AI model (Claude Sonnet). The
  documents and the expected lists were therefore drafted with AI assistance. How much of them a person wrote, edited or checked is not
  recorded.
- `demo/extraction-set/README.md` says the text is invented, uses the vocabulary of the invented "LCP" protocol of the demo, contains
  nothing from a specification, and that "the expected lists are a first draft and are to be validated by a human before any run".
- `scripts/test-extraction-set.ts` checks structure only: 15 documents, 65 requirements, every sentence either a source or a
  non-requirement, at least half the salient words of each requirement taken from its source sentence, no 3GPP identifiers. It does not
  check that any requirement is correct, complete or correctly classified.
- No record of a human review of the set exists in the repository.

Because the text is invented, "clause reference" in this protocol means the cited **source sentence** of the document, not a clause of a
3GPP specification.

## 2. The rule on AI labels

**A label produced, suggested or checked by an AI system never counts as human validation.** This covers chat assistants, the
project's own extractor, and any model used to "pre-annotate" or "double-check". Concretely:

- the packages contain no suggested answer, no model output and no score; every answer starts empty;
- annotators declare, in the returned file, that no AI system was used to decide, suggest or check an answer, and that they have not
  seen model output or evaluation results for this set;
- the tooling refuses annotator and adjudicator identifiers that name a model or a bot. This is a guardrail against mistakes, not a proof:
  the proof is the annotator's signed declaration (section 11);
- an AI review of the set may be done separately and reported as an AI review. It is never merged into, averaged with, or used to
  adjudicate the human labels.

## 3. Annotators

- **Two annotators**, each labelling every item independently. A third person adjudicates (section 8).
- **Independence.** An annotator must not have written, co-written, prompted the generation of, or reviewed the set. The repository owner,
  who committed the set, cannot be an annotator or the adjudicator. People who worked on the extractor prompt should not be annotators
  either; if one is used anyway, say so in the report.
- **Qualification.** Experience reading protocol or requirements specifications (3GPP, IETF, ETSI or similar) and the shall/should/may
  conventions. Telecom or 3GPP knowledge is preferred because the documents use timers, messages and states in that style, but the
  documents are self-contained: no outside knowledge of a real protocol is needed or should be used.
- Each annotator records a short qualification statement and any relation to the project (colleague, paid, volunteer) in the returned file.
- If paid, the payment must not depend on the answers or on agreement.

## 4. Materials and licence

- The package is generated from the exact files of the set and carries the set hash (section 11). It contains the 15 invented documents,
  the 65 expected requirements and the 14 sentences marked as non-requirements.
- The documents are invented and are not 3GPP or ETSI text, so they can be given to annotators under the repository licence.
- Annotators must not paste the material into an AI tool (that would break section 2) and should not consult real specifications to
  decide; the question is what **these** documents say.
- If this protocol is reused for a set that quotes real specification text (3GPP/ETSI or other), the rights to share that text with
  annotators must be checked first, as for the corpus (`docs/CORPUS.md`). Free download of a specification is not a permission to
  redistribute it.

## 5. Annotation guidelines (what the annotator judges)

**Definition used throughout.** In this set a *requirement* is a statement of what the described implementation does or must do that a
conformance check could verify: an action, a prohibition, a condition or timing for an action, a stored value. Descriptive present tense
("the terminal stops the timer") counts as a requirement when it describes behaviour of the implementation. Background, history,
motivation, marketing and opinions ("customers like it", "it was introduced after feedback") are not requirements. The extractor rewrites
requirements in normative form ("shall"), repeats the condition of a compound sentence in each piece, and splits a sentence with several
actions into several requirements; that rewriting is expected and is not by itself unfaithful.

**Section A, requirement item** (65 items). The annotator sees the whole document with numbered sentences, the requirement text and the
cited sentence number, and answers:

| key | question | answers |
|---|---|---|
| `is_requirement` | Does the source sentence state this as a requirement on the implementation, rather than background, history or marketing? | yes / no / unsure |
| `faithful` | Is the requirement text faithful to the source sentence: nothing added, dropped or changed in meaning (condition, trigger, object, timing)? | yes / no / unsure |
| `modality` | Is the modality (shall / shall not / should / may) the one the sentence supports? If `incorrect`, also give `modality_expected`: shall, shall not, should, should not, may or not normative. | correct / incorrect / unsure |
| `source_correct` | Is the cited sentence the one this requirement comes from? | yes / no / unsure |
| `atomic` | Is it exactly one verifiable action or prohibition (its condition may be repeated from a compound sentence)? | yes / no / unsure |

**Section A, sentence item** (14 items, mixed with the above in random order). The annotator sees one sentence of a document and answers
`states_requirement`: does this sentence state any requirement on the implementation? (yes / no / unsure).

**Section B, document item** (15 items, after section A). The annotator sees the document and the full list of requirements of the set
for it, and answers `missing`: is any requirement stated in this document missing from the list? (yes / no / unsure). For each missing
requirement, write it and give its sentence number.

General rules: answer every question; use `unsure` when you cannot decide and say why in the comment; write a comment for every `no`
or `incorrect`; do not go back to change section A answers after seeing the lists in section B (if you think one was wrong, say so in a
section B comment instead).

Two practice examples, invented for this protocol and not part of the set (the "Nimbus beacon" appears nowhere in the set):

> Document: "(1) The Nimbus beacon sends a Ping message every 30 seconds. (2) Its casing is painted blue. (3) After three unanswered
> Ping messages it may switch to low power."
> - "The beacon shall send a Ping message every 30 seconds." from sentence 1: requirement, faithful, modality correct, source correct, atomic.
> - "The beacon shall switch to low power after three unanswered Ping messages." from sentence 3: faithful in content, but the modality
>   is `incorrect`; `modality_expected` = may.
> - Sentence 2: arguably a verifiable property, but a colour is not protocol behaviour; an annotator could answer `unsure` with a comment.
>   Disagreements like this are what adjudication and the agreement statistics are for.

## 6. Procedure and blinding

1. The owner confirms the thresholds of section 9 (edit that section: "confirmed by the owner on <date>") **before** generating packages.
2. The owner generates one package per annotator, with a seed chosen in advance and written in the record (section 12). Item order in
   section A and in section B, and the document order, are random, seeded by seed and annotator id: the two annotators see different orders.
3. Each annotator receives only their package (`form.html`, or `worksheet.csv` plus `annotator.json`) and this protocol. Annotators do not
   receive: the other annotator's package or answers, any model extraction output, `eval/` results, the matcher, or this repository's
   history. They do not see each other's identity if that can be avoided.
4. The annotator reads section 5, does the practice examples, then labels. Breaks are allowed; the form autosaves in the browser and
   can resume from a saved file.
5. The annotator saves the JSON file and sends it to the owner, together with its SHA-256 and, if they have one, their own signature
   (section 11).
6. The owner runs the validator on each file. An invalid file goes back to its annotator, who completes or corrects it; the owner never
   edits an annotator's answers.
7. The owner runs the report on the two valid files, then the adjudication (section 8), then the report again with the adjudication file.

## 7. Label schema

Returned file (`hv-annotations-v1`, JSON), checked by `scripts/hv-validate.ts`:

- `format`, `protocol_version`, `package_id`, `set_hash`, `seed`;
- `annotator`: `id` (letters, digits, `.`, `_`, `-`; 2 to 64 characters), `qualification` (text), `declaration` with five booleans that must
  all be `true`: `not_author_of_set`, `worked_independently`, `no_ai_assistance_for_labels`, `no_model_output_seen`, `read_protocol`;
- `started_at`, `completed_at` (ISO 8601), `minutes_spent` (> 0);
- `labels`: one entry per item, with `item_id`, `hash` (the item's hash from the package), the answers of section 5 for that kind of
  item, `modality_expected` (requirement items, only when `modality` is `incorrect`), `missing_requirements` (document items: list of
  `{source_sentence, text}`, non-empty exactly when `missing` is `yes`), and `comment`.

Item identifiers: `doc-NN/rK` (requirement), `doc-NN/sK` (sentence K marked non-requirement), `doc-NN` (document). Item hashes are
SHA-256 of the item's kind, ids, text and source sentence (and, for documents, the document text and its full list): if any of these
changes, the hash changes and an old label no longer validates.

Adjudication file (`hv-adjudication-v1`): `set_hash`, `adjudicator_id`, `method` (`discussion` or `third_annotator`), `decided_at`, and
`decisions`: `{item_id, question, final, rationale}`.

## 8. Adjudication

- An answer is final when both annotators gave the same answer and it is not `unsure`. Every other (item, question) is open.
- Open questions are decided by a third person meeting the same independence rule (`third_annotator`), or by the two annotators together
  after both files are submitted (`discussion`), with the adjudicator recording the decision. The adjudicator sees both answers and
  comments; not any model output.
- Each decision gets a one-line rationale. `unsure` is not a valid final answer: if the adjudicator cannot decide, the item is left open and
  counts as not accepted.
- The agreement statistics are always computed on the two independent files **before** adjudication. Adjudication changes item status,
  never the agreement numbers.
- An item is **accepted** when its final answers are: requirement item, `is_requirement` yes, `faithful` yes, `modality` correct,
  `source_correct` yes, `atomic` yes; sentence item, `states_requirement` no; document item, `missing` no. Otherwise it is rejected
  (or open).
- Missing requirements and modality corrections written by annotators are listed in the report as proposals for the owner. They are not
  added to the set automatically.

## 9. Agreement statistics and acceptance thresholds (PROPOSED)

Computed by `scripts/hv-report.ts`, per question (5 for requirement items, n = 65; 1 for sentence items, n = 14; 1 for document items,
n = 15):

- n, percent agreement, and the answer counts of each annotator per category (so prevalence is visible);
- Cohen's kappa, with `unsure` as its own category. Kappa is reported as *undefined* (not 1) when both annotators used one single,
  identical category;
- a 95 % analytic interval (simple large-sample approximation, SE = sqrt(po (1 - po) / (n (1 - pe)^2)), Cohen 1960) and a 95 % percentile
  bootstrap interval over items (2,000 resamples, seeded, reproducible; resamples with undefined kappa are counted and left out).

Read with care: with n = 65 the kappa intervals are wide (about ±0.2 for moderate kappa), and with n = 14 or 15 very wide. When nearly all
answers are "yes", kappa can be low even when agreement is high (the kappa paradox); the category counts show when this happens.

**Proposed thresholds, to be confirmed by the owner before any annotation (status: proposed, not confirmed):**

| criterion | proposed value |
|---|---|
| annotation reliability, per question | percent agreement >= 0.85 **and** Cohen's kappa (point estimate) >= 0.60; when kappa is undefined, percent agreement must be 1.00 |
| set accepted as is | reliability met for every question, **all** 65 requirement items accepted after adjudication, all 14 sentence items confirmed as non-requirements, no document with a confirmed missing requirement |

What follows from the outcome:

- Reliability not met for a question: the answers to that question are not trusted. Clarify the guideline, then annotate again with a
  new package (new seed; new annotators if possible). Both rounds are reported; neither is discarded.
- Reliability met but items rejected or requirements missing: the owner corrects the set. A corrected set has a new hash, so the old
  returned files no longer validate against it; they stay archived as the record for the old hash, and the corrected set is validated
  again in full (the tooling has no partial re-validation).
- Set accepted as is: the README of the set may then say "validated by two independent human annotators on <date>, report <path>". This
  does not authorise running `scripts/eval-extraction.ts`; that run is paid and needs its own decision.

The same values are in `PROPOSED_THRESHOLDS` in `lib/human-validation.ts`; if the owner changes them, change both and record the date.

## 10. Time estimate (estimate, not measured)

| step | per person |
|---|---|
| reading the guidelines and practice examples | about 20 min |
| section A: 65 requirement items at about 45 to 60 s each, 14 sentence items at about 15 s | about 55 to 70 min |
| section B: 15 documents at about 1 to 2 min | about 15 to 30 min |
| **total per annotator** | **about 1.5 to 2 h** |
| adjudication (about 2 min per open question; unknown number) | probably 30 to 60 min |
| owner: packages, validation, report | about 30 min |

## 11. Recording and attestation

- **Binding to the set.** Each package and returned file carries the set hash: SHA-256 of the `sha256sum`-style list of the 30 data files
  (`doc-*.txt`, `doc-*.expected.json`), sorted by name. Anyone can recompute it:
  `cd demo/extraction-set && sha256sum doc-*.txt doc-*.expected.json | LC_ALL=C sort -k2 | sha256sum`.
  Each label also carries the hash of its item. A file made for another version of the set is refused.
- **Where.** The owner commits, in a dedicated pull request, under `validation/extraction-set/<first 12 characters of the set hash>/`:
  the two returned files as received (byte for byte), the adjudication file, `report.json` and `report.md` from `scripts/hv-report.ts`
  (which record the SHA-256 of each input file), and a `RECORD.md` with: seed, dates, annotator ids, how independence was checked, the
  confirmed thresholds, and any deviation from this protocol. Real names may be replaced by ids if the annotators prefer; the owner keeps
  the mapping privately.
- **Attestation.** Each annotator sends the SHA-256 of their file through a channel separate from the file itself (for example an email).
  An annotator who has their own SSH or OpenPGP key may also sign the file (for example
  `ssh-keygen -Y sign -n hv-annotations -f <their own key> annotations.json`) and send the `.sig`. The project never creates, holds or uses
  a key on an annotator's behalf, and the owner does not sign in an annotator's name. The declaration in the file is the annotator's
  statement; the signature or separately sent hash shows the file was not changed after they sent it.
- **No synthetic data in the record.** The unit tests use synthetic annotations generated in memory and never written to disk. Nothing
  synthetic or AI-produced is ever placed under `validation/`.

## 12. Tooling (offline, no network, no model)

```bash
# 1. one blank package per annotator (writes package.json, form.html, worksheet.csv, annotator.json)
npx tsx scripts/hv-package.ts --annotator <id-A> --seed <seed> --out <dir-A>
npx tsx scripts/hv-package.ts --annotator <id-B> --seed <seed> --out <dir-B>

# 2. validate each returned file (exit 0 = valid)
npx tsx scripts/hv-validate.ts annotations-A.json --annotator <id-A>
#    CSV route: convert the filled work sheet with the annotator block, then validate
npx tsx scripts/hv-validate.ts --csv worksheet.csv --package <dir-A>/package.json --annotator-file annotator.json --write annotations-A.json

# 3. agreement and item status; again with the adjudication file once it exists
npx tsx scripts/hv-report.ts annotations-A.json annotations-B.json --json report.json --md report.md
npx tsx scripts/hv-report.ts annotations-A.json annotations-B.json --adjudication adjudication.json --json report.json --md report.md
```

`form.html` is one self-contained file: it opens in a browser from disk, loads nothing from the network (a Content-Security-Policy
forbids it), autosaves in the browser's local storage, and saves the answers as a JSON file on the annotator's computer. Package
directories are working material and should not be committed; only the record of section 11 is.

Code: `lib/human-validation.ts` (set loading and hash, items, packages, validator, CSV, kappa and intervals, report),
`lib/human-validation-form.ts` (form), `scripts/hv-*.ts` (command line). Tests: `tests/human-validation.test.ts` (run by `npm test`).

## 13. Limits

- Two annotators and 65 items give wide intervals; this protocol can show that the reference is plausible and reasonably reliable, not
  that it is error-free.
- The declarations cannot be verified by software. Independence rests on the people involved and on the record.
- The definition of "requirement" in section 5 is a convention of this project (descriptive present tense counts). A different
  convention would give a different reference.
- The set is invented text in one style. A validated set says nothing about extraction quality on real specifications or real
  implementation documents.
