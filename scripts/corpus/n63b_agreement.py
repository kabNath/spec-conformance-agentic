"""Agreement report for the N63B human-validation kit (docs/ANNOTATION_KIT_N63B.md).

    python3 -I scripts/corpus/n63b_agreement.py --kit <n63b_annotation_kit_blind.csv> --a <annotator A.csv> --b <annotator B.csv> \
        [--out report.json]
    python3 -I scripts/corpus/n63b_agreement.py --selftest

Checks the returned files against the kit (same ids, same text, valid labels, two different annotator ids, ISO dates), then, on the
double-annotation subset (`double_annotation = yes`) answered by both annotators, reports for each question (is_requirement, modality):
n, percent agreement, the answer counts of each annotator, Cohen's kappa ("unsure" is its own category; kappa is *undefined* when the
chance agreement is 1), a 95 % analytic interval (Cohen 1960 large-sample SE) and a 95 % percentile bootstrap interval (2,000 seeded
resamples). Thresholds are the PROPOSED ones of docs/HUMAN_VALIDATION_PROTOCOL.md, section 9 (percent agreement >= 0.85 and
kappa >= 0.60), not confirmed by the owner.

The automatic column of the kit (extracted_modality_AUTOMATIC_not_human) is never read as a human answer. The comparison of the
extractor with annotator A is reported in a separate block marked as automatic-vs-human; it is not an agreement between humans.
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import math
import random
import re
import sys
from pathlib import Path

IS_REQ = ("yes", "no", "unsure")
MODALITIES = ("SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "MAY", "none", "unsure")
AUTO_COLUMN = "extracted_modality_AUTOMATIC_not_human"
PROPOSED = {"min_percent_agreement": 0.85, "min_kappa": 0.60,
            "status": "proposed in docs/HUMAN_VALIDATION_PROTOCOL.md section 9, not confirmed by the owner"}
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
BOOTSTRAP = 2000
SEED = 20261231


def read_csv(text: str) -> list[dict]:
    return list(csv.DictReader(io.StringIO(text)))


def kappa(pairs: list[tuple[str, str]]) -> dict:
    n = len(pairs)
    if n == 0:
        return {"n": 0, "po": None, "pe": None, "kappa": None}
    cats = sorted({x for p in pairs for x in p})
    po = sum(a == b for a, b in pairs) / n
    pe = sum((sum(a == c for a, _ in pairs) / n) * (sum(b == c for _, b in pairs) / n) for c in cats)
    k = None if math.isclose(pe, 1.0) else (po - pe) / (1 - pe)
    return {"n": n, "po": po, "pe": pe, "kappa": k}


def analytic_ci(k: dict) -> list | None:
    if k["kappa"] is None or k["n"] == 0:
        return None
    se = math.sqrt(k["po"] * (1 - k["po"]) / (k["n"] * (1 - k["pe"]) ** 2))
    return [round(k["kappa"] - 1.96 * se, 4), round(k["kappa"] + 1.96 * se, 4)]


def bootstrap_ci(pairs, b=BOOTSTRAP, seed=SEED) -> dict:
    rng = random.Random(seed)
    vals, undefined = [], 0
    for _ in range(b):
        k = kappa([pairs[rng.randrange(len(pairs))] for _ in pairs])["kappa"] if pairs else None
        if k is None:
            undefined += 1
        else:
            vals.append(k)
    vals.sort()
    if not vals:
        return {"ci95": None, "undefined_resamples": undefined}
    return {"ci95": [round(vals[int(0.025 * (len(vals) - 1))], 4), round(vals[int(0.975 * (len(vals) - 1))], 4)],
            "undefined_resamples": undefined}


def wilson(k: int, n: int) -> list | None:
    if n == 0:
        return None
    z, p = 1.96, k / n
    c = (p + z * z / (2 * n)) / (1 + z * z / n)
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return [round(c - h, 4), round(c + h, 4)]


def validate(kit: list[dict], ann: list[dict], who: str) -> list[str]:
    errs = []
    by_id = {r["id"]: r for r in kit}
    seen = set()
    for r in ann:
        i = r.get("id", "")
        if i not in by_id:
            errs.append(f"{who}: unknown id {i!r}")
            continue
        if i in seen:
            errs.append(f"{who}: id {i} twice")
        seen.add(i)
        if r.get("text") != by_id[i]["text"]:
            errs.append(f"{who}: {i}: text differs from the kit")
        if not (r.get("is_requirement") or r.get("modality")):
            continue                                           # not answered (allowed: a partial file is reported, not refused)
        if r.get("is_requirement") not in IS_REQ:
            errs.append(f"{who}: {i}: is_requirement must be one of {IS_REQ}")
        if r.get("modality") not in MODALITIES:
            errs.append(f"{who}: {i}: modality must be one of {MODALITIES}")
        if r.get("is_requirement") == "no" and r.get("modality") not in ("none", "unsure"):
            errs.append(f"{who}: {i}: is_requirement is no, so modality must be none or unsure")
        if not r.get("annotator_id", "").strip():
            errs.append(f"{who}: {i}: annotator_id is empty")
        if not DATE.match(r.get("date", "")):
            errs.append(f"{who}: {i}: date must be YYYY-MM-DD")
    ids = {r.get("annotator_id", "").strip() for r in ann if r.get("is_requirement")}
    if len(ids) > 1:
        errs.append(f"{who}: several annotator ids in one file: {sorted(ids)}")
    return errs


def report(kit: list[dict], a: list[dict], b: list[dict]) -> dict:
    errs = validate(kit, a, "A") + validate(kit, b, "B")
    ida = {r["annotator_id"].strip() for r in a if r.get("is_requirement")}
    idb = {r["annotator_id"].strip() for r in b if r.get("is_requirement")}
    if ida and ida == idb:
        errs.append("A and B carry the same annotator id; the agreement needs two different people")
    if errs:
        return {"valid": False, "errors": errs}
    subset = [r["id"] for r in kit if r["double_annotation"] == "yes"]
    A = {r["id"]: r for r in a if r.get("is_requirement")}
    B = {r["id"]: r for r in b if r.get("is_requirement")}
    both = [i for i in subset if i in A and i in B]
    questions = {}
    for q in ("is_requirement", "modality"):
        pairs = [(A[i][q], B[i][q]) for i in both]
        k = kappa(pairs)
        cats = sorted({x for p in pairs for x in p})
        meets = None if k["n"] == 0 else (k["po"] >= PROPOSED["min_percent_agreement"]
                                          and (k["po"] == 1 if k["kappa"] is None else k["kappa"] >= PROPOSED["min_kappa"]))
        questions[q] = {"n": k["n"], "percent_agreement": None if k["po"] is None else round(k["po"], 4),
                        "kappa": None if k["kappa"] is None else round(k["kappa"], 4),
                        "kappa_note": "undefined: chance agreement is 1" if k["n"] and k["kappa"] is None else None,
                        "ci95_analytic": analytic_ci(k), "bootstrap": bootstrap_ci(pairs),
                        "counts_A": {c: sum(x == c for x, _ in pairs) for c in cats},
                        "counts_B": {c: sum(y == c for _, y in pairs) for c in cats},
                        "meets_proposed": meets}
    auto = {}
    if kit and AUTO_COLUMN in kit[0]:
        kw = {r["id"]: r[AUTO_COLUMN] for r in kit}
        decided = [i for i in A if A[i]["is_requirement"] in ("yes", "no")]
        yes = [i for i in decided if A[i]["is_requirement"] == "yes"]
        mod = [i for i in yes if A[i]["modality"] in MODALITIES[:5]]
        auto = {"label": "AUTOMATIC extractor vs human annotator A; not an agreement between humans",
                "candidates_decided_by_A": len(decided), "judged_requirements": len(yes),
                "precision_of_candidates": round(len(yes) / len(decided), 4) if decided else None,
                "precision_wilson_ci95": wilson(len(yes), len(decided)),
                "modality_matches_extractor": sum(kw[i] == A[i]["modality"] for i in mod), "modality_judged": len(mod)}
    return {"valid": True, "subset_size": len(subset), "double_annotated": len(both),
            "missing_in_subset": {"A": len([i for i in subset if i not in A]), "B": len([i for i in subset if i not in B])},
            "annotated_by_A_total": len(A), "questions": questions, "thresholds": PROPOSED,
            "reliability_meets_proposed": all(v["meets_proposed"] for v in questions.values()) if both else None,
            "automatic_vs_human": auto}


def _row(i, text, sub, isr="", mod="", who="", date=""):
    return {"id": i, "section": "s", "text": text, "double_annotation": sub, "is_requirement": isr, "modality": mod,
            "notes": "", "annotator_id": who, "date": date}


def selftest() -> int:
    checks = []
    # textbook 2x2: 20 yes/yes, 5 yes/no, 10 no/yes, 15 no/no -> po 0.70, pe 0.50, kappa 0.40
    pairs = [("yes", "yes")] * 20 + [("yes", "no")] * 5 + [("no", "yes")] * 10 + [("no", "no")] * 15
    k = kappa(pairs)
    checks.append(("Cohen's kappa on a textbook table is 0.40", math.isclose(k["kappa"], 0.40) and math.isclose(k["po"], 0.70)))
    checks.append(("kappa undefined (not 1) when both use one identical category",
                   kappa([("yes", "yes")] * 5)["kappa"] is None))
    ci = analytic_ci(k)
    checks.append(("analytic interval brackets the estimate", ci[0] < 0.40 < ci[1]))
    bs = bootstrap_ci(pairs)
    checks.append(("bootstrap interval is seeded and brackets the estimate",
                   bs["ci95"][0] < 0.40 < bs["ci95"][1] and bootstrap_ci(pairs) == bs))
    kit = [{**_row(f"N-{i}", f"t{i}", "yes" if i < 4 else "no"), AUTO_COLUMN: "SHALL"} for i in range(6)]
    a = [_row(f"N-{i}", f"t{i}", "yes" if i < 4 else "no", "yes", "SHALL", "ann1", "2027-01-05") for i in range(6)]
    b = [_row(f"N-{i}", f"t{i}", "yes", "yes" if i != 3 else "no", "SHALL" if i != 3 else "none", "ann2", "2027-01-06")
         for i in range(4)]
    r = report(kit, a, b)
    checks.append(("report on the double-annotated subset only",
                   r["valid"] and r["double_annotated"] == 4 and r["questions"]["is_requirement"]["percent_agreement"] == 0.75))
    checks.append(("automatic-vs-human block is separate and labelled",
                   r["automatic_vs_human"]["precision_of_candidates"] == 1.0 and "AUTOMATIC" in r["automatic_vs_human"]["label"]))
    same = report(kit, a, [{**x, "annotator_id": "ann1"} for x in b])
    checks.append(("same annotator id on both files is refused", not same["valid"]))
    bad = report(kit, a, [{**b[0], "modality": "must"}] + b[1:])
    checks.append(("invalid label is refused", not bad["valid"] and any("modality" in e for e in bad["errors"])))
    tampered = report(kit, [{**a[0], "text": "changed"}] + a[1:], b)
    checks.append(("a changed text is refused", not tampered["valid"]))
    for name, ok in checks:
        print(("ok   " if ok else "FAIL ") + name)
    print(f"{sum(ok for _, ok in checks)}/{len(checks)} checks passed")
    return 0 if all(ok for _, ok in checks) else 1


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--kit", type=Path)
    ap.add_argument("--a", type=Path)
    ap.add_argument("--b", type=Path)
    ap.add_argument("--out", type=Path)
    ap.add_argument("--selftest", action="store_true")
    x = ap.parse_args()
    if x.selftest:
        return selftest()
    if not (x.kit and x.a and x.b):
        ap.error("--kit, --a and --b are required")
    r = report(*(read_csv(p.read_text(encoding="utf-8")) for p in (x.kit, x.a, x.b)))
    text = json.dumps(r, indent=2, ensure_ascii=False)
    if x.out:
        x.out.write_text(text + "\n", encoding="utf-8")
    print(text)
    return 0 if r["valid"] else 2


if __name__ == "__main__":
    sys.exit(main())
