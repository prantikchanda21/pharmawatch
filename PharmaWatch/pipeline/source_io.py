"""Cache upstream responses without keys in filenames, logs, or provenance URLs."""
import argparse
import hashlib
import json
import os
import re
import time
from pathlib import Path
from urllib.parse import urlencode

import requests

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / "pipeline/cache"
DEFAULT = Path(os.getenv("PW_DATA_DIR", CACHE))
FIELDS = ("drugs", "known_effects", "faers_background", "brands", "rxnorm_cache", "provenance")
ALIASES = {
    "paracetamol": ["acetaminophen"], "clavulanate": ["clavulanic acid", "clavulanate potassium", "potassium clavulanate"],
    "salbutamol": ["albuterol", "albuterol sulfate"], "metformin": ["metformin hydrochloride"],
    "atorvastatin": ["atorvastatin calcium"], "diclofenac": ["diclofenac sodium", "diclofenac potassium"],
    "omeprazole": ["omeprazole magnesium"], "pantoprazole": ["pantoprazole sodium"],
    "levothyroxine": ["levothyroxine sodium"], "cetirizine": ["cetirizine hydrochloride"],
    "lisinopril": ["lisinopril dihydrate"], "amlodipine": ["amlodipine besylate"],
    "ciprofloxacin": ["ciprofloxacin hydrochloride"], "levofloxacin": ["levofloxacin hemihydrate"],
    "fexofenadine": ["fexofenadine hydrochloride"], "fluoxetine": ["fluoxetine hydrochloride"],
    "sertraline": ["sertraline hydrochloride"], "rosuvastatin": ["rosuvastatin calcium"],
    "esomeprazole": ["esomeprazole magnesium"], "amoxicillin": ["amoxicillin trihydrate"],
    "adrenaline": ["epinephrine"], "noradrenaline": ["norepinephrine"],
}
LAST = {}
def parser(description):
    p = argparse.ArgumentParser(description=description)
    p.add_argument("--out", type=Path, default=DEFAULT)
    p.add_argument("--targets", type=Path, default=ROOT/"data/target_drugs.txt")
    p.add_argument("--max-drugs", type=int, help="Limit the target list for small fresh runs")
    return p

def targets(args):
    words = [s.strip().lower() for s in args.targets.read_text().splitlines() if s.strip() and not s.startswith("#")]
    if args.max_drugs is not None and args.max_drugs<1: raise ValueError("--max-drugs must be positive")
    return list(dict.fromkeys(words))[:args.max_drugs]

def names(drug):
    return [drug, *ALIASES.get(drug, [])]

def canonical(text):
    text = text.strip().lower()
    return next((n for n,alts in ALIASES.items() if text in alts), text)

def query(drug, field):
    return "(" + " OR ".join(f'{field}.exact:"{x.upper()}"' for x in names(drug)) + ")"

def read_ref(out):
    path = out/"reference.json"
    return json.loads(path.read_text()) if path.exists() else {k:[] for k in FIELDS}

def save(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".part")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
    tmp.replace(path)

def put_rows(ref, field, rows, keys):
    combined = {tuple(json.dumps(r.get(k),sort_keys=True) for k in keys):r for r in [*ref[field], *rows]}
    ref[field] = list(combined.values())

def get_json(url, args, raw_dir, *, not_found=False):
    """Memoize GET responses by canonical URL, including 404s. Never cache a failed response."""
    public = url + "?" + urlencode(sorted(args.items()))
    digest = hashlib.sha256(public.encode()).hexdigest()
    cache = raw_dir/(digest+".json")
    if cache.exists(): return json.loads(cache.read_text())
    fda = url.startswith("https://api.fda.gov/")
    params = dict(args)
    if fda and os.getenv("OPENFDA_API_KEY"): params["api_key"]=os.environ["OPENFDA_API_KEY"]
    interval = .26 if not fda or "api_key" in params else 1.6
    for attempt in range(7):
        time.sleep(max(0, interval - (time.monotonic() - LAST.get(url, 0))))
        LAST[url]=time.monotonic()
        try:
            r=requests.get(url, params=params, timeout=(10,60))
        except requests.RequestException:
            if attempt == 6: raise RuntimeError(f"Network unavailable for {public}") from None
            time.sleep(2**attempt)
            continue
        if r.status_code==404 and not_found:
            data={"results":[], "meta":{"results":{"total":0}}}
        elif r.status_code==429 or r.status_code>=500:
            if attempt==6: raise RuntimeError(f"Upstream still returned {r.status_code} for {public}. Rerun to resume.")
            wait=r.headers.get("Retry-After","")
            time.sleep(max(2**attempt,min(int(wait),300) if wait.isdigit() else 0))
            continue
        elif not r.ok:
            raise RuntimeError(f"Upstream returned HTTP {r.status_code} for {public}")
        else:
            try: data=r.json()
            except ValueError: raise RuntimeError(f"Expected JSON from {public}") from None
            if not isinstance(data,dict): raise ValueError(f"Unexpected response from {public}")
        save(cache,data)
        return data

def provenance(ref, url, source, name):
    put_rows(ref,"provenance",[{"url":url,"source":source,"generic_name":name}],["url","generic_name","source"])
