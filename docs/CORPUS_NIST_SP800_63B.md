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
| capitalised keyword occurrences in the 6 normative pages | 508, of which **501 (98.6 %)** appear in an extracted record; 7 do not (5 in authenticators, 2 in events), not yet examined |
| sentences with only a lower-case keyword (not extracted) | 39, of which 27 in the informative appendices |

**Limits.**

- No human has checked these 502 records, and no AI labels are presented as a human validation. The 98.6 % is the coverage of
  keyword occurrences, not a recall of requirements: a requirement without a capitalised keyword, or one split badly at a sentence
  boundary, is not measured.
- A gold set would need a person to label a sample, for example 60 sentences drawn at random from the normative pages.

## What it can be used for next (not done)

- A human-labelled sample, then precision and recall of this extractor and of the LLM extraction step.
- Ingestion into the graph and vector stores with a corpus manifest entry (`docs/CORPUS.md`, basis `public_domain` in the US and
  `licence` elsewhere, with the credit line). This sends clause text to the embedding provider, at about 0.001 USD for this size.
- Conformance runs of synthetic implementation documents against SP 800-63B. Their results would be stated as results on NIST
  text only.
