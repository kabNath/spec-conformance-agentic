# Admitting documents to the corpus

Specifications are other people's text. Ingesting one stores it (Neo4j, Qdrant, PostgreSQL excerpts) and **sends its clauses to the embedding
provider**; a run sends clauses to the assessor and verifier models. The manifest records who allowed that, for which file and which uses.

3GPP and O-RAN texts are not in this repository, and nothing here grants a right to use them. Downloading a specification for free is
not a permission to redistribute it or to send it to a third party: read the terms of its publisher and keep the answer in writing.

## Steps

1. Put the plain-text files and a `corpus.json` in `corpus/`. Git and the image builds ignore that folder, except its example.
2. `npx tsx scripts/corpus-check.ts --hash corpus/<file>` gives the SHA-256.
3. Fill one entry per file, following `corpus/corpus.example.json`.
4. `npx tsx scripts/corpus-check.ts corpus/corpus.json --use external_processing --use evaluation` must exit 0. Read its warnings.
5. Ingest with the gate: `npm run ingest -- <orgId> <standardId> "<spec>" <version> <release> corpus/<file> --corpus corpus/corpus.json`.
   It is refused, before anything is sent or written, if the file, its name, version or uses are not the declared ones. Without `--corpus` ingestion still works and prints a warning.
6. Freeze the ingested clauses with `scripts/build-corpus-baseline.ts`, so that a later change of the text is detected.

## Fields

| field | meaning |
|---|---|
| `file`, `sha256` | path relative to the manifest; the exact bytes that were authorised |
| `standardId`, `spec`, `version`, `release` | must equal the ingestion arguments |
| `rightsHolder` | who can give the permission |
| `basis` | `written_permission`, `licence`, `own_document` or `public_domain` |
| `evidence` | licence name and URL, or the reference of the letter. Not the letter |
| `allowedUses` | `local_storage`; `external_processing` (embedding and model providers); `evaluation` (results may be published); `redistribution` (the text itself) |
| `authorisedBy`, `authorisedOn`, `expiresOn` | who takes responsibility, from when, until when (`null` = no end) |

## What the check does not do

It verifies a declaration, not a right. It cannot tell whether the permission exists or covers what the entry says. The quality report counts
clauses, keywords, references and duplicates without quoting the text; it does not prove that the parser found every clause: compare the count with the table of contents.
