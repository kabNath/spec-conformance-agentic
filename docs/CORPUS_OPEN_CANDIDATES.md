# Open normative corpora: candidates while 3GPP / O-RAN rights are unsettled (B1)

Written 30 Dec 2026. **No document below is admitted to the corpus.** Admission needs a manifest entry whose `authorisedBy` is
a person who takes responsibility (`docs/CORPUS.md`); this note only records what was checked, so the owner can decide.

## NIST SP 800-53 Rev. 5 (OSCAL catalog) — checked

| item | finding |
|---|---|
| source | `usnistgov/oscal-content`, `nist.gov/SP800-53/rev5/json/NIST_SP-800-53_rev5_catalog.json`, downloaded 30 Dec 2026; catalog version 5.2.0, last modified 2026-10-22; file SHA-256 `64ca6b4161de51ab6af098a7d101d326f14c95e1abf721396cd8a049e8115eeb` |
| rights | the repository's `LICENSE.md`: a work of the United States government, public domain in the US, **and CC0 1.0 worldwide**. Covers local storage, external processing, evaluation and redistribution; it is a statement by the publisher, not legal advice |
| content | 20 families, **1,014 active controls** (160 withdrawn, skipped), 1,918 statement parts, 1,207 organisation-defined parameters; 279,429 characters once rendered as clause text (SHA-256 of the rendering `071fc423…4de24`; the converter is a 40-line script, re-runnable) |
| **difference from the industrial domain** | **0 occurrences of "shall" or "must"**: controls are written in the imperative ("Develop, document, and disseminate…"), with parameters to fill in. This application's normative detection and the extraction set are tuned on 3GPP's shall / should / may wording, so on this corpus they would find almost nothing: it would measure the detector's domain gap, not retrieval quality on telecom specifications. Usable for: clause parsing (numbered items, enhancements such as `AC-02(01)`), cross-references, retrieval and isolation tests; not as a stand-in for requirement extraction without a modality adapter |

## Closer to 3GPP's wording, not yet checked

- **NIST SP 800-63B** (Digital Identity Guidelines): normative SHALL / SHOULD / MAY in the RFC 2119 manner, like 3GPP; a US
  government work. To check: the exact licence statement of the edition used and a machine-readable source.
- **IETF RFCs** use the same key words, but the IETF Trust's licence allows reproduction of RFCs with conditions on
  derivative works; read it before any use other than evaluation.
- **ETSI** publishes many specifications free of charge; downloading is not a permission to redistribute or to send them to a
  model provider (`docs/CORPUS.md`). Needs the written position that B1 already lists.

## Owner decision needed

Whether to admit SP 800-53 (or SP 800-63B once checked) as an **open evaluation corpus**, stated everywhere as a different
domain from 3GPP / O-RAN, and who signs the manifest entry.

## NIST SP 800-63B-4: checked and prepared (31 Dec 2026)

Rights checked and requirements extracted as a separate corpus, N63B: `docs/CORPUS_NIST_SP800_63B.md`. 502 capitalised-keyword requirements; not human-validated; not a 3GPP/O-RAN result.
