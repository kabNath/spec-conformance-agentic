"""Deterministic requirement extraction for NIST SP 800-63B-4, a corpus distinct from 3GPP/O-RAN.

    python3 -I scripts/corpus/nist_extract.py <dir of section .html files> --out <requirements.jsonl> --stats <stats.json>
    python3 -I scripts/corpus/nist_extract.py --selftest

Why a separate method. 3GPP stage-3 text states requirements with lower-case "shall"; the 3GPP parser and the normative detector of
this repository are built for that. NIST SP 800-63-4 says: "Specific terms in CAPITALS represent normative requirements". So here:
- only the capitalised keywords are normative (SHALL, SHALL NOT, SHOULD, SHOULD NOT, MAY, and MUST if it ever appears); a lower-case
  "shall" or "may" is ordinary prose and is not extracted;
- a lead-in sentence that ends with a colon and contains a keyword ("Verifiers SHALL:") is completed by each item of the list that
  follows it, and each item becomes one requirement;
- headings give the section path of each requirement.
Nothing is sent anywhere; the input is read locally and only counts and requirement records are written.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

KEYWORD = re.compile(r"\b(SHALL NOT|SHOULD NOT|SHALL|SHOULD|MUST NOT|MUST|MAY)\b")
LOWER_KEYWORD = re.compile(r"\b(shall|should|must)\b")
SENTENCE = re.compile(r"(?<=[.!?])\s+(?=[A-Z(])")
BLOCK_TAGS = {"p", "li", "h1", "h2", "h3", "h4", "h5", "td", "th", "dd", "dt", "caption"}
SKIP_TAGS = {"script", "style", "nav", "header", "footer"}


class Blocks(HTMLParser):
    """Text blocks in document order: (kind, text, depth of list nesting)."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.blocks: list[tuple[str, str, int]] = []
        self._stack: list[str] = []
        self._buf: list[str] = []
        self._skip = 0
        self._list_depth = 0

    def _flush(self, kind: str) -> None:
        text = re.sub(r"\s+", " ", "".join(self._buf)).strip()
        self._buf = []
        if text:
            self.blocks.append((kind, text, self._list_depth))

    def handle_starttag(self, tag, attrs):
        if tag in SKIP_TAGS:
            self._skip += 1
        if tag in ("ul", "ol"):
            if self._stack and self._stack[-1] == "li":
                self._flush("li")           # text of the parent item, before its sub-list
            self._list_depth += 1
        if tag in BLOCK_TAGS:
            if self._buf and self._stack:
                self._flush(self._stack[-1])
            self._stack.append(tag)

    def handle_endtag(self, tag):
        if tag in SKIP_TAGS and self._skip:
            self._skip -= 1
        if tag in BLOCK_TAGS and self._stack and self._stack[-1] == tag:
            self._flush(tag)
            self._stack.pop()
        if tag in ("ul", "ol") and self._list_depth:
            self._list_depth -= 1

    def handle_data(self, data):
        if not self._skip and self._stack:
            self._buf.append(data)


def extract(html: str, source: str) -> tuple[list[dict], dict]:
    p = Blocks()
    p.feed(html)
    reqs: list[dict] = []
    heading = ""
    lead_in: tuple[str, int] | None = None     # (sentence ending with ':' that holds a keyword, list depth it applies to)
    lower_only = 0
    for kind, text, depth in p.blocks:
        if kind in ("h1", "h2", "h3", "h4", "h5"):
            heading, lead_in = text, None
            continue
        if kind == "li" and lead_in and depth > lead_in[1]:
            kw = KEYWORD.findall(lead_in[0]) or KEYWORD.findall(text)
            reqs.append({"source": source, "section": heading, "keyword": kw[0], "text": f"{lead_in[0]} {text}",
                         "from_list": True})
            continue
        if kind != "li" or (lead_in and depth <= lead_in[1]):
            lead_in = None
        for s in SENTENCE.split(text):
            kws = KEYWORD.findall(s)
            if not kws:
                if LOWER_KEYWORD.search(s):
                    lower_only += 1
                continue
            if s.rstrip().endswith(":"):
                lead_in = (s.strip(), depth)
                continue
            reqs.append({"source": source, "section": heading, "keyword": kws[0], "text": s.strip(), "from_list": False})
    stats = {"blocks": len(p.blocks), "requirements": len(reqs),
             "sentences_with_lower_case_keyword_only": lower_only}
    return reqs, stats


def run(src: Path, out: Path, stats_out: Path) -> dict:
    all_reqs, per_file = [], {}
    for f in sorted(src.glob("*.html")):
        reqs, st = extract(f.read_text(encoding="utf-8"), f.stem)
        all_reqs += reqs
        per_file[f.stem] = {**st, "by_keyword": {k: sum(r["keyword"] == k for r in reqs)
                                                  for k in sorted({r["keyword"] for r in reqs})}}
    for i, r in enumerate(all_reqs, 1):
        r["id"] = f"N63B-{i:04d}"
    out.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in all_reqs), encoding="utf-8")
    by_kw: dict[str, int] = {}
    for r in all_reqs:
        by_kw[r["keyword"]] = by_kw.get(r["keyword"], 0) + 1
    stats = {"files": len(per_file), "requirements": len(all_reqs), "by_keyword": dict(sorted(by_kw.items())),
             "from_lists": sum(r["from_list"] for r in all_reqs), "per_file": per_file,
             "method": "capitalised keywords only; colon lead-ins completed by list items (scripts/corpus/nist_extract.py)"}
    stats_out.write_text(json.dumps(stats, indent=2), encoding="utf-8")
    return stats


SAMPLE = """<html><body><nav>Verifiers SHALL ignore this navigation.</nav>
<h2>3.1.1 Passwords</h2>
<p>Verifiers and CSPs SHALL require passwords to be a minimum of 15 characters. They SHOULD permit at least 64.
The verifier may also offer guidance, which is not normative.</p>
<p>When processing a password, verifiers SHALL NOT:</p>
<ul><li>impose composition rules;</li><li>require periodic changes.</li></ul>
<p>A plain sentence after the list.</p>
<ul><li>A bullet that is not normative.</li></ul>
<h3>3.1.2 Look-up secrets</h3><p>CSPs MAY issue look-up secrets.</p></body></html>"""


def selftest() -> int:
    reqs, st = extract(SAMPLE, "sample")
    got = [(r["keyword"], r["section"], r["from_list"]) for r in reqs]
    want = [("SHALL", "3.1.1 Passwords", False), ("SHOULD", "3.1.1 Passwords", False),
            ("SHALL NOT", "3.1.1 Passwords", True), ("SHALL NOT", "3.1.1 Passwords", True),
            ("MAY", "3.1.2 Look-up secrets", False)]
    checks = [
        ("keywords, sections and list items as expected", got == want),
        ("a list item carries its lead-in", reqs[2]["text"] == "When processing a password, verifiers SHALL NOT: impose composition rules;"),
        ("lower-case 'may' is not a requirement, and is counted", st["sentences_with_lower_case_keyword_only"] == 0
         and all("may also" not in r["text"] for r in reqs)),
        ("navigation is skipped", all("navigation" not in r["text"] for r in reqs)),
        ("a list after a non-normative sentence is not attached to the earlier lead-in",
         all("not normative" not in r["text"] for r in reqs)),
    ]
    lower = extract("<p>The system shall log events.</p>", "x")[1]
    checks.append(("a lower-case 'shall' sentence is counted, not extracted", lower == {"blocks": 1, "requirements": 0,
                                                                                         "sentences_with_lower_case_keyword_only": 1}))
    for name, ok in checks:
        print(("ok   " if ok else "FAIL ") + name)
    return 0 if all(ok for _, ok in checks) else 1


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("src", nargs="?", type=Path)
    ap.add_argument("--out", type=Path)
    ap.add_argument("--stats", type=Path)
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if not (a.src and a.out and a.stats):
        ap.error("src, --out and --stats are required")
    print(json.dumps({k: v for k, v in run(a.src, a.out, a.stats).items() if k != "per_file"}, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
