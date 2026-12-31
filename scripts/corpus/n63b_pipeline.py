"""Dataset pipeline v1 for the N63B corpus (NIST SP 800-63B-4), a corpus distinct from 3GPP/O-RAN.

    python3 -I scripts/corpus/n63b_pipeline.py --corpus-root <dir> --out <dir>
    python3 -I scripts/corpus/n63b_pipeline.py --selftest

<corpus-root> is the folder made by the extraction step (`scripts/corpus/nist_extract.py`): `raw/*.html`, `requirements.jsonl`,
`stats.json`, `source-commit.txt`. Nothing in it is modified; every output goes to --out, which must not be inside `raw/`.

Stages, all deterministic and offline (Python standard library only; nothing is sent anywhere):

1. normalisation: Unicode NFC, zero-width characters removed, every run of Unicode white space -> one space, typographic quotes ->
   ASCII quotes. The original text is kept unchanged in `text`; the normalised text is stored separately in `text_normalised`.
2. duplicates: exact duplicates = same SHA-256 of the folded text (normalised, case-folded, punctuation removed); near-duplicates =
   word 3-shingle Jaccard >= NEAR_DUP_JACCARD on the folded text. Duplicates are reported, never dropped.
3. descriptive statistics: per source page, per section, per normative keyword, length distribution (characters and words).
4. partitions train / validation / test, assigned by group: a group is a connected component of the graph whose edges join records of
   the same section (source page + heading) and records that are exact or near-duplicates. A whole group goes to one partition, so
   neither siblings of a section nor near-duplicates can straddle partitions. A leakage check verifies this independently and exits
   with status 3 if it fails.
5. coverage: capitalised keyword occurrences in the source pages vs. those inside an extracted record, with a reason for each miss.
6. human-validation kit: CSV files for annotators (see docs/ANNOTATION_KIT_N63B.md).
7. provenance manifest: source repository and commit, paths relative to the corpus root, SHA-256 of every input and output, script
   versions, licence status as documented in docs/CORPUS_NIST_SP800_63B.md.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import math
import platform
import re
import statistics
import sys
import unicodedata
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))   # nist_extract.py sits next to this file (needed under python3 -I)
import nist_extract  # noqa: E402

PIPELINE_VERSION = "n63b-pipeline-v1.0.0"
NEAR_DUP_JACCARD = 0.70        # word 3-shingles; see docs/CORPUS_NIST_SP800_63B.md, "Pipeline v1", for the sensitivity table
SHINGLE = 3
SPLIT_SEED = "n63b-split-v1"
SPLIT_TARGET = (("train", 0.70), ("validation", 0.15), ("test", 0.15))
DOUBLE_ANNOTATION_SEED = "n63b-double-annotation-v1"
DOUBLE_ANNOTATION_SHARE = 0.20
KEYWORDS = ("SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "MAY", "MUST", "MUST NOT")
NORMATIVE_PAGES = ("introduction", "aal", "authenticators", "events", "session", "syncable")
SOURCE_REPOSITORY = "https://github.com/usnistgov/800-63-4"
SOURCE_BRANCH = "nist-pages"
LICENCE_STATUS = {   # copied from docs/CORPUS_NIST_SP800_63B.md, "Rights, checked 31 Dec 2026 (not legal advice)"; no new conclusion
    "documented_in": "docs/CORPUS_NIST_SP800_63B.md",
    "checked_on": "2026-12-31",
    "legal_advice": False,
    "united_states": "Works authored by NIST employees are not subject to copyright protection within the United States; foreign "
                     "rights are reserved (nist.gov/open/license).",
    "outside_united_states": "NIST grants a worldwide, non-exclusive, royalty-free right to reprint, in all formats, and to make "
                             "derivative works, with the credit line below (nist.gov/open/license).",
    "credit_line": "Republished courtesy of the National Institute of Standards and Technology.",
    "third_party_material": "Some NIST works may contain third-party material under copyright; none was found in the extracted "
                            "requirements, not checked line by line.",
    "source_repository_licence_file": "GitHub reports no recognised licence file; the repository says the official version is the "
                                      "PDF (doi:10.6028/NIST.SP.800-63b-4).",
    "repository_policy": "the text is not committed to the code repository; it stays in the experiment workspace (docs/CORPUS.md).",
}

ZERO_WIDTH = re.compile("[\u200b\u200c\u200d\u2060\ufeff\u00ad]")
QUOTES = str.maketrans({"\u2018": "'", "\u2019": "'", "\u201a": "'", "\u201b": "'", "\u2032": "'", "\u00b4": "'",
                        "\u201c": '"', "\u201d": '"', "\u201e": '"', "\u201f": '"', "\u2033": '"', "\u00ab": '"', "\u00bb": '"'})
WS = re.compile(r"\s+")
WORD = re.compile(r"[a-z0-9]+")


# ---------------------------------------------------------------- 1. normalisation

def normalise(text: str) -> tuple[str, list[str]]:
    """Return (normalised text, list of the kinds of change applied). Wording, case and punctuation other than quotes are kept."""
    changes = []
    t = unicodedata.normalize("NFC", text)
    if t != text:
        changes.append("nfc")
    u = ZERO_WIDTH.sub("", t)
    if u != t:
        changes.append("zero_width_removed")
    v = u.translate(QUOTES)
    if v != u:
        changes.append("quotes")
    w = WS.sub(" ", v).strip()
    if w != v:
        changes.append("whitespace")
    return w, changes


def fold(normalised: str) -> str:
    """Comparison key for duplicates: case-folded words only."""
    return " ".join(WORD.findall(normalised.casefold()))


def sha256_text(s: str) -> str:
    return hashlib.sha256(s.encode("utf-8")).hexdigest()


# ---------------------------------------------------------------- 2. duplicates

def shingles(folded: str, k: int = SHINGLE) -> frozenset:
    w = folded.split()
    if len(w) < k:
        return frozenset([" ".join(w)])
    return frozenset(" ".join(w[i:i + k]) for i in range(len(w) - k + 1))


def jaccard(a: frozenset, b: frozenset) -> float:
    if not a and not b:
        return 1.0
    return len(a & b) / len(a | b)


def find_duplicates(records: list[dict], threshold: float = NEAR_DUP_JACCARD) -> dict:
    by_hash: dict[str, list[str]] = {}
    for r in records:
        by_hash.setdefault(r["folded_sha256"], []).append(r["id"])
    exact = [ids for ids in by_hash.values() if len(ids) > 1]
    sh = [(r["id"], shingles(r["_folded"])) for r in records]
    near, histogram = [], {t: 0 for t in (0.5, 0.6, 0.7, 0.8, 0.9, 1.0)}
    for i in range(len(sh)):
        for j in range(i + 1, len(sh)):
            s = jaccard(sh[i][1], sh[j][1])
            for t in histogram:
                if s >= t:
                    histogram[t] += 1
            if s >= threshold:
                near.append({"a": sh[i][0], "b": sh[j][0], "jaccard": round(s, 4)})
    return {"method": f"exact: SHA-256 of folded text (NFC, case-folded, words only); near: word {SHINGLE}-shingle Jaccard on "
                      f"folded text >= {threshold}",
            "threshold": threshold, "exact_groups": exact, "near_pairs": near,
            "pairs_at_or_above": {str(k): v for k, v in histogram.items()}, "records_compared": len(records)}


# ---------------------------------------------------------------- 3. statistics

def quantiles(xs: list[int]) -> dict:
    s = sorted(xs)
    if not s:
        return {}

    def q(p):
        k = (len(s) - 1) * p
        f, c = math.floor(k), math.ceil(k)
        return s[f] if f == c else round(s[f] + (s[c] - s[f]) * (k - f), 2)
    return {"n": len(s), "min": s[0], "p10": q(.1), "p25": q(.25), "median": q(.5), "p75": q(.75), "p90": q(.9), "max": s[-1],
            "mean": round(statistics.fmean(s), 2)}


def histogram(xs: list[int], edges: list[int]) -> dict:
    out = {}
    for lo, hi in zip(edges, edges[1:] + [None]):
        out[f"{lo}-{hi - 1}" if hi else f">={lo}"] = sum(1 for x in xs if x >= lo and (hi is None or x < hi))
    return out


def describe(records: list[dict]) -> dict:
    def count(key):
        d: dict[str, int] = {}
        for r in records:
            d[key(r)] = d.get(key(r), 0) + 1
        return dict(sorted(d.items(), key=lambda kv: (-kv[1], kv[0])))
    chars = [len(r["text_normalised"]) for r in records]
    words = [len(r["text_normalised"].split()) for r in records]
    return {"records": len(records),
            "by_keyword": {k: sum(r["keyword"] == k for r in records) for k in KEYWORDS if any(r["keyword"] == k for r in records)},
            "by_source": count(lambda r: r["source"]),
            "by_section": count(lambda r: f'{r["source"]} :: {r["section"]}'),
            "sections": len({(r["source"], r["section"]) for r in records}),
            "from_list_items": sum(bool(r["from_list"]) for r in records),
            "records_with_several_keywords": sum(len(nist_extract.KEYWORD.findall(r["text"])) > 1 for r in records),
            "normalisation_changes": count(lambda r: "+".join(r["normalisation_changes"]) or "none"),
            "length_chars": quantiles(chars), "length_words": quantiles(words),
            "length_words_histogram": histogram(words, [0, 10, 20, 30, 40, 60, 80, 120])}


# ---------------------------------------------------------------- 4. partitions and leakage

class UnionFind:
    def __init__(self, items):
        self.p = {i: i for i in items}

    def find(self, x):
        while self.p[x] != x:
            self.p[x] = self.p[self.p[x]]
            x = self.p[x]
        return x

    def union(self, a, b):
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.p[max(ra, rb)] = min(ra, rb)


def section_key(r: dict) -> str:
    return f'{r["source"]} :: {r["section"]}'


def assign_partitions(records: list[dict], dups: dict, seed: str = SPLIT_SEED, target=SPLIT_TARGET) -> dict:
    uf = UnionFind([r["id"] for r in records])
    first_of_section: dict[str, str] = {}
    for r in records:
        k = section_key(r)
        if k in first_of_section:
            uf.union(first_of_section[k], r["id"])
        else:
            first_of_section[k] = r["id"]
    for ids in dups["exact_groups"]:
        for x in ids[1:]:
            uf.union(ids[0], x)
    for p in dups["near_pairs"]:
        uf.union(p["a"], p["b"])
    groups: dict[str, list[dict]] = {}
    for r in records:
        groups.setdefault(uf.find(r["id"]), []).append(r)
    comps = []
    for members in groups.values():
        sections = sorted({section_key(r) for r in members})
        comps.append({"sections": sections, "ids": sorted(r["id"] for r in members),
                      "order": sha256_text(seed + "\n" + "\n".join(sections))})
    # largest groups first (ties broken by the seeded hash), each to the partition furthest below its target share: a
    # deterministic longest-processing-time greedy, which keeps the sizes close to the targets when a few groups are large
    comps.sort(key=lambda c: (-len(c["ids"]), c["order"]))
    n = len(records)
    filled = {name: 0 for name, _ in target}
    share = dict(target)
    assignment, group_of = {}, {}
    for gi, c in enumerate(comps):
        # the partition furthest below its target share receives the next group (ties: the order of SPLIT_TARGET)
        name = min(filled, key=lambda k: (filled[k] / (share[k] * n), [t[0] for t in target].index(k)))
        filled[name] += len(c["ids"])
        c["partition"], c["group_id"] = name, f"G{gi + 1:03d}"
        for i in c["ids"]:
            assignment[i], group_of[i] = name, c["group_id"]
    return {"seed": seed, "target": dict(target), "assignment": assignment, "group_of": group_of,
            "groups": [{"group_id": c["group_id"], "partition": c["partition"], "records": len(c["ids"]),
                        "sections": c["sections"]} for c in comps],
            "sizes": filled, "largest_group": max((len(c["ids"]) for c in comps), default=0)}


class LeakageError(Exception):
    pass


def leakage_check(records: list[dict], dups: dict, assignment: dict) -> dict:
    """Independent of assign_partitions: re-derives every constraint and raises LeakageError on the first class of violation."""
    problems = []
    sec: dict[str, set] = {}
    for r in records:
        if r["id"] not in assignment:
            problems.append(f'{r["id"]}: no partition')
            continue
        sec.setdefault(section_key(r), set()).add(assignment[r["id"]])
    problems += [f"section {k!r} spans {sorted(v)}" for k, v in sec.items() if len(v) > 1]
    for ids in dups["exact_groups"]:
        if len({assignment.get(i) for i in ids}) > 1:
            problems.append(f"exact duplicates {ids} span {sorted({assignment.get(i) for i in ids})}")
    for p in dups["near_pairs"]:
        if assignment.get(p["a"]) != assignment.get(p["b"]):
            problems.append(f'near-duplicates {p["a"]} ({assignment.get(p["a"])}) / {p["b"]} ({assignment.get(p["b"])}), '
                            f'Jaccard {p["jaccard"]}')
    # a second, threshold-independent look at the folded text: an identical folded text in two partitions is always leakage
    seen: dict[str, str] = {}
    for r in records:
        h, part = r["folded_sha256"], assignment.get(r["id"])
        if h in seen and seen[h] != part:
            problems.append(f'identical folded text in {seen[h]} and {part} ({r["id"]})')
        seen.setdefault(h, part)
    if problems:
        raise LeakageError("LEAKAGE CHECK FAILED:\n  " + "\n  ".join(problems))
    return {"passed": True, "sections_checked": len(sec), "exact_groups_checked": len(dups["exact_groups"]),
            "near_pairs_checked": len(dups["near_pairs"])}


# ---------------------------------------------------------------- 5. coverage

def coverage(pages: dict[str, str], records: list[dict]) -> dict:
    """Keyword occurrences in the text blocks of each page vs. occurrences inside an extracted record of that page.

    An occurrence is covered when its sentence (as split by nist_extract) is a substring of an extracted record of the same page.
    The raw count over all visible text (outside script/style/nav/header/footer) is also given, to show text outside the blocks."""
    texts_by_source: dict[str, list[str]] = {}
    for r in records:
        texts_by_source.setdefault(r["source"], []).append(r["text"])
    per_page, misses = {}, []
    for name, html in sorted(pages.items()):
        p = nist_extract.Blocks()
        p.feed(html)
        blocks = p.blocks
        total = covered = 0
        by_kw_total: dict[str, int] = {}
        by_kw_cov: dict[str, int] = {}
        for bi, (kind, text, depth) in enumerate(blocks):
            for s in nist_extract.SENTENCE.split(text):
                kws = nist_extract.KEYWORD.findall(s)
                if not kws:
                    continue
                hit = any(s.strip() in t for t in texts_by_source.get(name, []))
                for k in kws:
                    total += 1
                    by_kw_total[k] = by_kw_total.get(k, 0) + 1
                    if hit:
                        covered += 1
                        by_kw_cov[k] = by_kw_cov.get(k, 0) + 1
                if not hit:
                    nxt = blocks[bi + 1] if bi + 1 < len(blocks) else None
                    if kind in ("h1", "h2", "h3", "h4", "h5"):
                        reason = "keyword in a heading (headings are section titles, not extracted)"
                    elif s.rstrip().endswith(":") and nxt and nxt[0] != "li" and nxt[2] > depth:
                        reason = ("colon lead-in followed by a loose list (<li><p>...</p></li>): the extractor sees the items as "
                                  "paragraphs and does not attach them")
                    elif s.rstrip().endswith(":") and not (nxt and nxt[0] == "li" and nxt[2] > depth):
                        reason = "colon lead-in not followed by a deeper list item (e.g. followed by a table or a paragraph)"
                    elif s.rstrip().endswith(":"):
                        reason = "colon lead-in whose list items were not attached"
                    else:
                        reason = "other"
                    items = []
                    if s.rstrip().endswith(":"):
                        for k2, t2, d2 in blocks[bi + 1:]:
                            if d2 <= depth:
                                break
                            items.append(t2)
                    misses.append({"page": name, "block_kind": kind, "keywords": kws, "reason": reason,
                                   "following_list_blocks": len(items),
                                   "following_list_blocks_with_own_keyword": sum(bool(nist_extract.KEYWORD.search(t))
                                                                                 for t in items),
                                   "sentence": s.strip()[:300],
                                   "next_block": (nxt[0] + ": " + nxt[1][:120]) if nxt else None})
        raw = RawText()
        raw.feed(html)
        raw_count = len(nist_extract.KEYWORD.findall(WS.sub(" ", "".join(raw.parts))))
        per_page[name] = {"normative_page": name in NORMATIVE_PAGES, "occurrences_in_blocks": total, "covered": covered,
                          "occurrences_in_all_visible_text": raw_count,
                          "by_keyword_total": dict(sorted(by_kw_total.items())), "by_keyword_covered": dict(sorted(by_kw_cov.items()))}
    norm = [v for k, v in per_page.items() if v["normative_page"]]
    tot, cov = sum(v["occurrences_in_blocks"] for v in norm), sum(v["covered"] for v in norm)
    reasons: dict[str, int] = {}
    for m in misses:
        reasons[m["reason"]] = reasons.get(m["reason"], 0) + len(m["keywords"])
    return {"method": coverage.__doc__.strip(), "normative_pages": list(NORMATIVE_PAGES),
            "normative_occurrences": tot, "normative_covered": cov,
            "normative_coverage": round(cov / tot, 4) if tot else None,
            "all_pages_occurrences": sum(v["occurrences_in_blocks"] for v in per_page.values()),
            "uncovered_by_reason": reasons, "per_page": per_page, "uncovered": misses}


class RawText(nist_extract.HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts, self._skip = [], 0

    def handle_starttag(self, tag, attrs):
        if tag in nist_extract.SKIP_TAGS:
            self._skip += 1
        self.parts.append(" ")

    def handle_endtag(self, tag):
        if tag in nist_extract.SKIP_TAGS and self._skip:
            self._skip -= 1
        self.parts.append(" ")

    def handle_data(self, data):
        if not self._skip:
            self.parts.append(data)


# ---------------------------------------------------------------- 6. annotation kit

ANNOTATOR_COLUMNS = ["is_requirement", "modality", "notes", "annotator_id", "date"]
AUTO_COLUMN = "extracted_modality_AUTOMATIC_not_human"


def double_annotation_subset(records: list[dict], seed: str = DOUBLE_ANNOTATION_SEED, share: float = DOUBLE_ANNOTATION_SHARE) -> set:
    """Seeded random subset, stratified by extracted keyword so that rare modalities are present; ceil(share * n) per stratum."""
    chosen = set()
    strata: dict[str, list[str]] = {}
    for r in records:
        strata.setdefault(r["keyword"], []).append(r["id"])
    for kw, ids in sorted(strata.items()):
        ids = sorted(ids, key=lambda i: sha256_text(f"{seed}\n{i}"))
        chosen.update(ids[:math.ceil(share * len(ids))])
    return chosen


def kit_csv(records: list[dict], subset: set, with_auto: bool) -> str:
    buf = io.StringIO()
    head = ["id", "section", "text", "double_annotation"] + ([AUTO_COLUMN] if with_auto else []) + ANNOTATOR_COLUMNS
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(head)
    for r in records:
        row = [r["id"], section_key(r), r["text_normalised"], "yes" if r["id"] in subset else "no"]
        if with_auto:
            row.append(r["keyword"])
        w.writerow(row + [""] * len(ANNOTATOR_COLUMNS))
    return buf.getvalue()


# ---------------------------------------------------------------- pipeline

def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def build(raw_records: list[dict], pages: dict[str, str], threshold: float = NEAR_DUP_JACCARD) -> dict:
    records = []
    for r in raw_records:
        n, changes = normalise(r["text"])
        f = fold(n)
        records.append({"id": r["id"], "source": r["source"], "section": r["section"], "keyword": r["keyword"],
                        "from_list": r["from_list"], "text": r["text"], "text_normalised": n, "normalisation_changes": changes,
                        "normalised_sha256": sha256_text(n), "folded_sha256": sha256_text(f), "_folded": f})
    dups = find_duplicates(records, threshold)
    parts = assign_partitions(records, dups)
    leak = leakage_check(records, dups, parts["assignment"])
    exact_of = {i: ids for ids in dups["exact_groups"] for i in ids}
    near_of: dict[str, list[str]] = {}
    for p in dups["near_pairs"]:
        near_of.setdefault(p["a"], []).append(p["b"])
        near_of.setdefault(p["b"], []).append(p["a"])
    for r in records:
        r["partition"], r["group_id"] = parts["assignment"][r["id"]], parts["group_of"][r["id"]]
        r["exact_duplicates"] = [i for i in exact_of.get(r["id"], []) if i != r["id"]]
        r["near_duplicates"] = sorted(near_of.get(r["id"], []))
        del r["_folded"]
    by_part = {name: describe([r for r in records if r["partition"] == name]) for name, _ in SPLIT_TARGET}
    in_dup = {i for ids in dups["exact_groups"] for i in ids} | set(near_of)
    return {"records": records, "duplicates": dups, "partitions": {**{k: v for k, v in parts.items()
                                                                       if k not in ("assignment", "group_of")},
                                                                    "leakage_check": leak,
                                                                    "by_partition": {k: {"records": v["records"],
                                                                                         "sections": v["sections"],
                                                                                         "by_keyword": v["by_keyword"]}
                                                                                     for k, v in by_part.items()}},
            "stats": {**describe(records), "records_in_a_duplicate_relation": len(in_dup)},
            "coverage": coverage(pages, records) if pages else None}


def run(root: Path, out: Path) -> dict:
    root, out = root.resolve(), out.resolve()
    raw_dir = root / "raw"
    if out == raw_dir or raw_dir in out.parents:
        raise SystemExit("--out must not be inside raw/")
    req_path = root / "requirements.jsonl"
    raw_records = [json.loads(l) for l in req_path.read_text(encoding="utf-8").splitlines() if l.strip()]
    pages = {f.stem: f.read_text(encoding="utf-8") for f in sorted(raw_dir.glob("*.html"))}
    # the extraction must be reproducible from the raw pages before anything is derived from it
    again = []
    for name in sorted(pages):
        again += nist_extract.extract(pages[name], name)[0]
    for i, r in enumerate(again, 1):
        r["id"] = f"N63B-{i:04d}"
    reproduced = again == raw_records
    if not reproduced:
        raise SystemExit("requirements.jsonl does not match a fresh run of nist_extract.py on raw/; stopping")
    res = build(raw_records, pages)
    out.mkdir(parents=True, exist_ok=True)
    (out / "annotation").mkdir(exist_ok=True)
    subset = double_annotation_subset(res["records"])
    files = {
        "records.jsonl": "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in res["records"]),
        "duplicates.json": json.dumps(res["duplicates"], indent=2, ensure_ascii=False) + "\n",
        "partitions.json": json.dumps(res["partitions"], indent=2, ensure_ascii=False) + "\n",
        "stats.json": json.dumps(res["stats"], indent=2, ensure_ascii=False) + "\n",
        "coverage.json": json.dumps(res["coverage"], indent=2, ensure_ascii=False) + "\n",
        "annotation/n63b_annotation_kit.csv": kit_csv(res["records"], subset, with_auto=True),
        "annotation/n63b_annotation_kit_blind.csv": kit_csv(res["records"], subset, with_auto=False),
    }
    for split, _ in SPLIT_TARGET:
        files[f"splits/{split}.jsonl"] = "".join(json.dumps(r, ensure_ascii=False) + "\n"
                                                for r in res["records"] if r["partition"] == split)
    for rel, content in files.items():
        (out / rel).parent.mkdir(parents=True, exist_ok=True)
        (out / rel).write_text(content, encoding="utf-8")
    here = Path(__file__).resolve()
    inputs = [req_path, root / "stats.json", root / "source-commit.txt"] + sorted(raw_dir.glob("*.html"))
    commit = (root / "source-commit.txt").read_text(encoding="utf-8").strip()
    manifest = {
        "corpus": "N63B: NIST SP 800-63B-4 (a corpus distinct from 3GPP/O-RAN; no telecom claim rests on it)",
        "pipeline_version": PIPELINE_VERSION,
        "scripts": {f"scripts/corpus/{p.name}": sha256_file(p) for p in (here, here.parent / "nist_extract.py")},
        "python": platform.python_version(),
        "source": {"repository": SOURCE_REPOSITORY, "branch": SOURCE_BRANCH, "commit": commit,
                   "files": "sp800-63b/<section>/index.html, saved as raw/<section>.html"},
        "licence_status": LICENCE_STATUS,
        "parameters": {"near_dup_jaccard": NEAR_DUP_JACCARD, "shingle_words": SHINGLE, "split_seed": SPLIT_SEED,
                       "split_target": dict(SPLIT_TARGET), "double_annotation_seed": DOUBLE_ANNOTATION_SEED,
                       "double_annotation_share": DOUBLE_ANNOTATION_SHARE},
        "extraction_reproduced_from_raw": reproduced,
        "inputs": {str(p.relative_to(root)): sha256_file(p) for p in inputs},
        "outputs": {str((out / rel).relative_to(root) if root in (out / rel).parents else rel): sha256_file(out / rel)
                    for rel in sorted(files)},
        "human_validation": "none collected; the kit files are empty templates",
    }
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    cov = res["coverage"]
    return {"records": res["stats"]["records"], "by_keyword": res["stats"]["by_keyword"], "sections": res["stats"]["sections"],
            "exact_duplicate_groups": len(res["duplicates"]["exact_groups"]),
            "near_duplicate_pairs": len(res["duplicates"]["near_pairs"]),
            "pairs_at_or_above": res["duplicates"]["pairs_at_or_above"],
            "partitions": res["partitions"]["sizes"], "groups": len(res["partitions"]["groups"]),
            "largest_group": res["partitions"]["largest_group"], "leakage_check": res["partitions"]["leakage_check"],
            "coverage": f'{cov["normative_covered"]}/{cov["normative_occurrences"]}', "uncovered_by_reason": cov["uncovered_by_reason"],
            "double_annotation_subset": len(subset), "extraction_reproduced_from_raw": reproduced}


# ---------------------------------------------------------------- selftest

def _rec(i, source, section, kw, text, from_list=False):
    return {"id": f"T-{i:03d}", "source": source, "section": section, "keyword": kw, "text": text, "from_list": from_list}


def selftest() -> int:
    checks = []
    raw = "Verifiers\u00a0SHALL  accept \u201cquoted\u201d text\u200b and it\u2019s \u0065\u0301 fine."
    n, ch = normalise(raw)
    checks.append(("normalisation: NFC, spaces, quotes, zero-width; original kept apart",
                   n == "Verifiers SHALL accept \"quoted\" text and it's \u00e9 fine." and set(ch) ==
                   {"nfc", "zero_width_removed", "quotes", "whitespace"} and raw != n))
    checks.append(("normalisation leaves clean text unchanged", normalise("CSPs MAY issue codes.") == ("CSPs MAY issue codes.", [])))
    recs = [
        _rec(1, "a", "S1", "SHALL", "Verifiers SHALL require passwords of at least 15 characters."),
        _rec(2, "a", "S1", "SHOULD", "Verifiers SHOULD permit passwords of at least 64 characters."),
        _rec(3, "a", "S2", "SHALL", "verifiers shall require passwords of at least 15 characters!"),     # exact (folded) of 1
        _rec(4, "b", "S3", "SHALL", "The verifier SHALL use approved encryption and an authenticated protected channel when "
                                    "requesting memorized secrets."),
        _rec(5, "c", "S4", "SHALL", "The verifier SHALL use approved encryption and an authenticated protected channel when "
                                    "requesting memorized secrets from subscribers."),                                # near of 4
        _rec(6, "c", "S4", "MAY", "CSPs MAY issue recovery codes to subscribers."),
        _rec(7, "d", "S6", "SHOULD NOT", "Session secrets SHOULD NOT be placed in insecure locations."),
        _rec(8, "d", "S7", "MAY", "An RP MAY request reauthentication at any time."),
        _rec(9, "e", "S8", "SHALL NOT", "Verifiers SHALL NOT impose composition rules."),
        _rec(10, "e", "S9", "SHALL", "Cookies SHALL be accessible only over HTTPS."),
    ]
    res = build(recs, {})
    d = res["duplicates"]
    checks.append(("exact duplicate after folding is found and reported, not dropped",
                   d["exact_groups"] == [["T-001", "T-003"]] and len(res["records"]) == 10))
    pair = [p for p in d["near_pairs"] if {p["a"], p["b"]} == {"T-004", "T-005"}]
    checks.append(("near-duplicate pair found with Jaccard >= threshold", len(pair) == 1 and pair[0]["jaccard"] >= NEAR_DUP_JACCARD))
    checks.append(("unrelated records are not near-duplicates",
                   all({p["a"], p["b"]} <= {"T-001", "T-003", "T-004", "T-005"} for p in d["near_pairs"])))
    part = {r["id"]: r["partition"] for r in res["records"]}
    checks.append(("section siblings and duplicate chains share a partition",
                   part["T-001"] == part["T-002"] == part["T-003"] and part["T-004"] == part["T-005"] == part["T-006"]))
    checks.append(("every partition is used and the split is deterministic",
                   set(part.values()) == {"train", "validation", "test"}
                   and {r["id"]: r["partition"] for r in build(recs, {})["records"]} == part))
    bad = dict(part)
    bad["T-005"] = next(p for p in ("train", "validation", "test") if p != part["T-004"])
    try:
        leakage_check(res["records"], d, bad)
        loud = False
    except LeakageError as e:
        loud = "T-004" in str(e) and "near-duplicates" in str(e)
    checks.append(("leakage check fails loudly when a near-duplicate crosses partitions", loud))
    s = res["stats"]
    checks.append(("statistics: keyword, section and length counts",
                   s["by_keyword"] == {"SHALL": 5, "SHALL NOT": 1, "SHOULD": 1, "SHOULD NOT": 1, "MAY": 2} and s["sections"] == 8
                   and s["length_words"]["n"] == 10 and s["by_source"]["a"] == 3))
    page = """<html><body><h2>Passwords</h2><p>Verifiers SHALL hash passwords. They SHOULD salt them.</p>
<p>Verifiers SHALL NOT:</p><table><tr><td>truncate</td></tr></table><h3>A heading that MAY count</h3>
<p>CSPs SHALL NOT:</p><ul><li>store plaintext;</li></ul>
<p>Binding SHALL proceed in one of the following ways:</p><ul><li><p>by code;</p></li><li><p>by QR code.</p></li></ul></body></html>"""
    got = nist_extract.extract(page, "p")[0]
    cov = coverage({"introduction": page}, [{**r, "source": "introduction"} for r in got])
    reasons = cov["uncovered_by_reason"]
    checks.append(("coverage: covered and uncovered occurrences, with reasons",
                   cov["normative_occurrences"] == 6 and cov["normative_covered"] == 3
                   and reasons.get("keyword in a heading (headings are section titles, not extracted)") == 1
                   and sum(v for k, v in reasons.items() if k.startswith("colon lead-in not followed")) == 1
                   and sum(v for k, v in reasons.items() if k.startswith("colon lead-in followed by a loose list")) == 1
                   and [m["following_list_blocks"] for m in cov["uncovered"] if "loose" in m["reason"]] == [2]))
    sub = double_annotation_subset(recs)
    checks.append(("double-annotation subset: stratified, ceil(20 %) per keyword, deterministic",
                   len(sub) == 5 and sub == double_annotation_subset(recs)))
    kit = list(csv.reader(io.StringIO(kit_csv(res["records"], sub, with_auto=True))))
    blind = list(csv.reader(io.StringIO(kit_csv(res["records"], sub, with_auto=False))))
    checks.append(("kit CSV: one row per record, empty annotator columns, automatic column marked and absent in the blind file",
                   len(kit) == 11 and kit[0][-5:] == ANNOTATOR_COLUMNS and all(row[-5:] == [""] * 5 for row in kit[1:])
                   and AUTO_COLUMN in kit[0] and AUTO_COLUMN not in blind[0] and "AUTOMATIC" in AUTO_COLUMN))
    for name, ok in checks:
        print(("ok   " if ok else "FAIL ") + name)
    print(f"{sum(ok for _, ok in checks)}/{len(checks)} checks passed")
    return 0 if all(ok for _, ok in checks) else 1


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--corpus-root", type=Path)
    ap.add_argument("--out", type=Path)
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if not (a.corpus_root and a.out):
        ap.error("--corpus-root and --out are required")
    try:
        print(json.dumps(run(a.corpus_root, a.out), indent=2))
    except LeakageError as e:
        print(e, file=sys.stderr)
        return 3
    return 0


if __name__ == "__main__":
    sys.exit(main())
