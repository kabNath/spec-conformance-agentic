# Telecom standards text as a research corpus: what the published terms allow (B1)

*Read from official sources on 31 Dec 2026. These are research notes, not legal advice: the owner, or counsel, decides.*

This page covers what each body's published terms grant for **seven uses**:

1. access;
2. extraction;
3. internal analysis;
4. training a model;
5. sending text to an external LLM API;
6. redistribution;
7. publishing models derived from the text.

Being able to download a document publicly does not establish any right beyond reading it.

## Summary

| use | 3GPP | ETSI | O-RAN ALLIANCE |
|---|---|---|---|
| 1. access / download | allowed in practice | granted (individual copies, free) | granted |
| 2. extraction of text | restricted (written permission) | restricted (written permission) | only for a Compliant Implementation |
| 3. internal analysis | narrow exemption only (standard development, product design) | not addressed | personal use, or in service of an implementation |
| 4. training a model | not addressed → permission needed | not addressed → permission needed | outside the grant ("no other copyright rights") |
| 5. sending to an external API | not addressed → permission needed | not addressed → permission needed | not addressed |
| 6. redistribution | explicitly restricted | explicitly restricted | explicitly restricted |
| 7. publishing derived models | not addressed → permission needed | not addressed → permission needed | not addressed → Board of Directors |

None of the pages read mentions AI, machine learning, training, text-and-data mining, or the EU DSM Directive Art. 3/4:

- 3GPP: FAQ, Terms of Use, Legal Matters;
- ETSI: legal notice, IPR page, IPR Policy, deliverable front matter;
- O-RAN: specifications page, Legal Matters, IPR Policy.

No machine-readable TDM opt-out was found. An absent opt-out is not a licence. Whether a TDM exception applies is a legal question this project does not answer.

## Key passages

### 3GPP

The copyright is held jointly by ARIB, ATIS, CCSA, ETSI, TSDSI, TTA and TTC.

- **Cover notice of every TS/TR:** "No part may be reproduced except as authorized by written permission. The copyright and the foregoing restriction extend to reproduction in all media."
- **FAQ** (https://www.3gpp.org/about-3gpp/3gpp-faqs): "you may not reproduce any part of a 3GPP TS or TR without seeking permission from 3GPP". The exemptions are in-house copies "for the purpose of further development of the 3GPP standard" and "for product design purposes".
- **Terms of Use** (https://www.3gpp.org/terms-of-use): contents "shall not be reproduced, distributed or published, in whole or in part … without the prior express consent of ETSI".
- **Legal Matters** (https://3gpp.org/about-us/legal-matters): the 3GPP Copyright Form, handled by the ETSI Legal Service.

### ETSI

- **Deliverable front matter**, ETSI TS 103 982 V14.0.0 (2026-03): "No part may be reproduced or utilized in any form or by any means, electronic or mechanical … except as authorized by written permission of ETSI."
- **IPR page** (https://etsi.org/intellectual-property-rights):
  - "ETSI standards are publicly available for consultation";
  - reproduction of parts "may be allowed provided a request is made using the ETSI Copyright Licence request form".
- **IPR Policy Art. 9.1:** copyright vests in ETSI.
- O-RAN specifications republished by ETSI carry ETSI's notice.

### O-RAN ALLIANCE

- **IPR Policy (effective 2022-07-01), §3.2** (https://mediastorage.o-ran.org/membership-info/O-RAN%20ALLIANCE%20IPR%20Policy_2022-07-01.pdf). The policy grants a licence "to download or otherwise access, copy, adapt or modify Final Specifications to make, have made, sell, lease, otherwise dispose of, repair, use or operate any Compliant Implementation but not to further distribute the Final Specifications in any other way. … No other copyright rights to use Final Specifications are granted".
- **Cover notice** (verified on an official O-RAN white paper): copying is prohibited without written permission, "save that you may print or download extracts … for your personal use".
- **Unverified:** the text of the older O-RAN Adopter License annex.

## Consequence for this project

- **B1 stays blocked** for 3GPP, ETSI and O-RAN text. Extraction, sending excerpts to OpenRouter, training, redistributing datasets and publishing weights each need written permission:
  - for 3GPP and ETSI, through the ETSI Copyright Licence request form (legal@etsi.org). It has no AI category, so the use must be described explicitly.
  - for O-RAN, through §3.3 of its IPR Policy, via the Board of Directors.
- **The repository's existing practice stays right:** no specification text is committed, and `scripts/check-no-spec-text.ts` checks for it.

## Public datasets built from standards text

Several public datasets declare licences broader than anything the upstream terms appear to grant. Their declared licence does not cure the upstream restriction, so they are **not** usable as clean sources here:

| dataset | declared licence | source |
|---|---|---|
| TSpec-LLM | CC BY-NC 4.0 | 3GPP Rel-8 to Rel-19 |
| netop/3GPP-R18 | MIT | 3GPP Rel-18 |
| OrganizedProgrammers/3GPPSpecContent | MIT | 3GPP |
| cemremengu/3gpp-16-17 | Apache-2.0 | 3GPP Rel-16/17 |
| NetSpec-LLM | CC BY-NC 4.0 | includes ETSI documents |
| SPEC5G | Apache-2.0 | cellular network specifications |

TeleQnA and ORANBench are generated question-and-answer sets. Their status is unclear: the cards were gated or not checked in full.

## Alternative corpora whose terms can be established

| corpus | licence | suitability |
|---|---|---|
| IETF RFCs | IETF Trust Legal Provisions 5.0: copying and distribution in full and unmodified; attributed unmodified excerpts; code components under Revised BSD | good for extraction and verbatim excerpts. Modified or paraphrased text and model weights are not clearly covered. The current terms must be checked with the IETF IPMC, which took over the Trust's responsibilities |
| ONAP documentation | CC BY 4.0 in the documentation sources; Apache-2.0 for the repository | permits training and redistribution with attribution |
| Wikipedia telecom articles | CC BY-SA 4.0 | permitted, with share-alike on redistributed text |
| free5GC | Apache-2.0 (code) | the documentation site's licence is unverified |
| Open5GS, srsRAN | AGPL-3.0 (code) | copyleft; the documentation licences are unverified |
| OpenAirInterface | OAI CSSL v1.0 | custom licence; needs review |
| NIST SP 800-63B-4 | see `docs/CORPUS_NIST_SP800_63B.md` | already used, as a separate corpus |

The most promising next step that needs no permission is a second open corpus from the **IETF RFCs**. Its normative-keyword convention (RFC 2119 / BCP 14) matches the extraction task. It would still be a networking-protocol corpus, not 3GPP/O-RAN validation.
