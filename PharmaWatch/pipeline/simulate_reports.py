"""Generate anonymised synthetic reporting histories with ground truth for validation."""
from collections import Counter, defaultdict
from datetime import date, timedelta
import random

from model_io import DEFAULT, ROOT, age_band, arguments, clean, dump_rows, reference, uid, write

# Coarse synthetic catchment weights, not estimates of Indian ADR-reporting incidence.
CITIES = [
    ("Maharashtra", "Mumbai", 19.08, 72.88, 12), ("Karnataka", "Bengaluru", 12.97, 77.59, 9),
    ("Delhi", "New Delhi", 28.61, 77.21, 9), ("Tamil Nadu", "Chennai", 13.08, 80.27, 8),
    ("Telangana", "Hyderabad", 17.39, 78.49, 8), ("West Bengal", "Kolkata", 22.57, 88.36, 8),
    ("Uttar Pradesh", "Lucknow", 26.85, 80.95, 9), ("Gujarat", "Ahmedabad", 23.02, 72.57, 6),
    ("Rajasthan", "Jaipur", 26.91, 75.79, 5), ("Bihar", "Patna", 25.59, 85.14, 5),
    ("Madhya Pradesh", "Bhopal", 23.26, 77.41, 5), ("Kerala", "Kochi", 9.93, 76.27, 4),
    ("Punjab", "Ludhiana", 30.90, 75.86, 4), ("Odisha", "Bhubaneswar", 20.30, 85.82, 3),
    ("Assam", "Guwahati", 26.14, 91.74, 3), ("Jharkhand", "Ranchi", 23.34, 85.31, 3),
    ("Andhra Pradesh", "Vijayawada", 16.51, 80.65, 4), ("Haryana", "Gurugram", 28.46, 77.03, 4),
    ("Maharashtra", "Pune", 18.52, 73.86, 5), ("Gujarat", "Surat", 21.17, 72.83, 3),
    ("Uttar Pradesh", "Kanpur", 26.45, 80.33, 3), ("Chhattisgarh", "Raipur", 21.25, 81.63, 2),
    ("Uttarakhand", "Dehradun", 30.32, 78.03, 2), ("Goa", "Panaji", 15.49, 73.83, 1)]
LIKELY = {"paracetamol":6,"acetaminophen":6,"metformin":5,"ibuprofen":5,"atorvastatin":4,
          "aspirin":4,"amoxicillin":4,"pantoprazole":4,"omeprazole":4,"cetirizine":3}
EXCLUDE = {"off label use", "drug ineffective", "product use issue", "overdose", "death",
           "drug interaction", "toxicity to various agents", "product use in unapproved indication"}
SEV = ["mild", "moderate", "severe", "life-threatening"]


def generate(ref, count, seed, as_of):
    rng = random.Random(seed)
    base = defaultdict(Counter)
    known = defaultdict(set)
    for k in ref["known_effects"]:
        drug, pt = clean(k["generic_name"]), clean(k["meddra_pt"])
        if pt in EXCLUDE: continue
        known[drug].add(pt)
        base[drug][pt] += 1
    faers = defaultdict(dict)
    for r in ref["faers_background"]:
        drug, pt = clean(r["generic_name"]), clean(r["meddra_pt"])
        if pt in EXCLUDE: continue
        faers[drug][pt] = r
        if r["a_count"]:
            base[drug][pt] += r["a_count"]
    if not base:
        raise ValueError("No observed source effects available; refusing to invent reference profiles.")
    drugs = sorted(k for k,v in base.items() if v)
    weights = [LIKELY.get(d, 1) for d in drugs]
    # Give priority to uncommon, unlisted terms with measured (including zero) reference counts.
    # Each cluster has one predeclared stratum and never sets its statistical output directly.
    candidates = []
    for d in drugs:
        for pt,row in faers[d].items():
            if row["drug_total"] <= 0:
                continue
            ratio = (row["a_count"]+.5)/(row["drug_total"]+1)
            candidates.append((pt in known[d], ratio, d, pt))
    manifest = []
    used_d, used_pt = set(), set()
    scopes = [("region", "Karnataka"), ("age_group", "60+"), ("region", "Maharashtra"),
              ("sex", "female"), ("age_group","18-39")]
    for listed, _, drug, pt in sorted(candidates):
        if drug in used_d or pt in used_pt: continue
        scope, value = scopes[len(manifest)]
        manifest.append(dict(generic_name=drug, meddra_pt=pt, scope_type=scope, scope_value=value,
                             start=str(as_of-timedelta(days=41)), end=str(as_of), injected_reports=72))
        used_d.add(drug); used_pt.add(pt)
        if len(manifest)==5: break
    if not manifest:
        raise ValueError("Cannot plant evaluable clusters without a measured FAERS denominator.")
    rows=[]
    for i in range(count):
        plant = None
        if i >= count - 72*len(manifest):
            plant = manifest[(i - count + 72*len(manifest))//72]
        drug = plant["generic_name"] if plant else rng.choices(drugs,weights=weights)[0]
        profile = base[drug]
        pt = plant["meddra_pt"] if plant else rng.choices(list(profile),weights=list(profile.values()))[0]
        pts = [pt]
        if len(profile)>1 and rng.random()<.18:
            pt2 = rng.choices(list(profile),weights=list(profile.values()))[0]
            if pt2!=pt: pts.append(pt2)
        day = as_of-timedelta(days=rng.randrange(42 if plant else 196))
        cities = [c for c in CITIES if not plant or plant["scope_type"]!="region" or plant["scope_value"]==c[0]]
        state,city,lat,lng,_ = rng.choices(cities,weights=[c[-1] for c in cities])[0]
        age = round(rng.triangular(1,91,46))
        sex = rng.choices(["female","male","other","unknown"],[49,48,1,2])[0]
        if plant and plant["scope_type"]=="age_group":
            age=rng.randint(60,87) if plant["scope_value"]=="60+" else rng.randint(18,39)
        if plant and plant["scope_type"]=="sex": sex=plant["scope_value"]
        sev = rng.choices(SEV, [54,35,10,1])[0]
        # Hospitalisation is a synthetic seriousness endpoint, sampled separately from severity.
        serious = rng.random() < (.018,.055,.38,.73)[SEV.index(sev)] + .025*(age>=65)
        outcome = "hospitalised" if serious else rng.choice(["recovered","recovering","ongoing"])
        others = [other for other in drugs if other!=drug]
        concomitant = [rng.choice(others)] if others and rng.random()<(.20+.15*(age>=60)) else []
        if rng.random()<.06 and not (plant and plant["scope_type"]=="age_group"): age=None
        if rng.random()<.035 and not (plant and plant["scope_type"]=="region"): state,city,lat,lng="unknown",None,None,None
        rows.append(dict(id=uid("report",seed,i),session_token=uid("session",seed,i),
              created_at=day.isoformat()+f"T{rng.randrange(24):02}:00:00Z",onset_date=str(day-timedelta(days=rng.randrange(5))),
              generic_name=drug,symptoms=pts,concomitant_generics=concomitant,
              dose_value=1,dose_unit="unit",frequency="unknown",route="unknown",indication=None,
              age=age,age_group=age_band(age),sex=sex,state=state,city=city,lat=lat,lng=lng,severity=sev,
              outcome=outcome,dechallenge=None,rechallenge=None,free_text=None,is_simulated=True))
    return rows,manifest


if __name__=="__main__":
    parser=arguments(__doc__)
    parser.add_argument("--count", type=int, default=9000)
    parser.add_argument("--seed", type=int, default=731)
    parser.add_argument("--as-of",type=date.fromisoformat,default=date(2026,12,3))
    args=parser.parse_args()
    if not 8000<=args.count<=15000: parser.error("--count must be in [8000,15000]")
    rows,plants=generate(reference(args),args.count,args.seed,args.as_of)
    dump_rows(args.out/"reports.ndjson",rows)
    manifest=dict(seed=args.seed,as_of=str(args.as_of),count=len(rows),signals=plants)
    write(args.out/"planted_signals.json",manifest)
    if args.out.resolve()==DEFAULT.resolve(): write(ROOT/"data"/"planted_signals.json",manifest)
    print(f"Generated {len(rows)} simulated reports; {len(plants)} predeclared clusters.")
