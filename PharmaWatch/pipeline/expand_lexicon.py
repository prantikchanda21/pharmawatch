"""Merge curated patient-language aliases into data/symptom_synonyms.json.

Collisions (an alias already mapped to a different term) are rejected and
reported, so the merged vocabulary stays a function alias -> preferred term.
"""
import json
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def norm(s):
    return " ".join(unicodedata.normalize("NFKC", s).lower().split())


def main():
    path = ROOT / "data/symptom_synonyms.json"
    base = json.loads(path.read_text())
    extra = json.loads((ROOT / "data/symptom_lexicon_extra.json").read_text())
    terms = set(base.values())
    added, rejected = 0, []
    for pt, aliases in extra.items():
        if pt.startswith("_"):
            continue
        if pt not in terms:
            raise SystemExit(f"Unknown preferred term: {pt}")
        for alias in aliases:
            a = norm(alias)
            if a in base and base[a] != pt:
                rejected.append((a, base[a], pt))
            elif a not in base:
                base[a] = pt
                added += 1
    path.write_text(json.dumps(dict(sorted(base.items())), ensure_ascii=False, indent=2) + "\n")
    print(json.dumps({"aliases": len(base), "added": added, "rejected": rejected}, ensure_ascii=False))


if __name__ == "__main__":
    main()
