"""Retrieve report-level margins. Reaction bucket totals must never be summed as report totals."""
from datetime import date
from urllib.parse import urlencode
from source_io import CACHE, get_json, parser, put_rows, query, read_ref, save, targets, provenance

URL="https://api.fda.gov/drug/event.json"
PT="patient.reaction.reactionmeddrapt"
CONTROLS={"metformin":["lactic acidosis"],"atorvastatin":["myopathy"],"lisinopril":["cough"],
          "ibuprofen":["gastrointestinal haemorrhage"],"ciprofloxacin":["tendon rupture"],
          "levofloxacin":["tendon rupture"]}

def run(args):
    if not 1<=args.top<=1000: raise ValueError("--top must be in 1..1000")
    if not args.start.isdigit() or not args.end.isdigit() or len(args.start)!=8 or len(args.end)!=8 or args.start>args.end:
        raise ValueError("Use YYYYMMDD dates ordered start to end")
    base=f"receivedate:[{args.start} TO {args.end}]"
    cache=CACHE/"openfda"/f"{args.start}_{args.end}"
    ref=read_ref(args.out)
    expected_date=None
    def fetch(params):
        nonlocal expected_date
        obj=get_json(URL,params,cache,not_found=True)
        snapshot=obj.get("meta",{}).get("last_updated")
        if not isinstance(obj.get("results"), list): raise ValueError("openFDA: results list missing")
        if obj["results"] and not snapshot: raise ValueError("openFDA: missing snapshot date")
        if snapshot:
            if expected_date and expected_date!=snapshot:
                raise RuntimeError(f"openFDA index changed ({expected_date} vs {snapshot}). Move {cache} aside and rerun.")
            expected_date=snapshot
        return obj
    def total(search):
        value=fetch({"search":search,"limit":1}).get("meta",{}).get("results",{}).get("total")
        if not isinstance(value,int) or value<0: raise ValueError("openFDA: invalid report total")
        return value
    grand=total(base)
    if not grand: raise ValueError("No FAERS records in chosen reporting window")
    marginals={}
    for drug in targets(args):
        clause=f"{base} AND {query(drug,'patient.drug.openfda.generic_name')}"
        drug_total=total(clause)
        if not drug_total:
            print(f"FAERS: no matching harmonized generic for {drug}",flush=True)
            continue
        params={"search":clause,"count":PT+".exact","limit":args.top}
        result=fetch(params)
        counts={}
        for r in result["results"]:
            if not isinstance(r.get("term"),str) or not isinstance(r.get("count"),int):
                raise ValueError(f"Invalid FAERS bucket for {drug}")
            counts[r["term"].lower()]=r["count"]
        for pt in CONTROLS.get(drug,[]):
            if pt not in counts: counts[pt]=total(f'{clause} AND {PT}.exact:"{pt.upper()}"')
        url=URL+"?"+urlencode(params)
        rows=[]
        for pt,a in counts.items():
            if not a: continue
            term=pt.replace('\\','\\\\').replace('"','\\"').upper()
            if pt not in marginals: marginals[pt]=total(f'{base} AND {PT}.exact:"{term}"')
            margin=marginals[pt]
            if min(drug_total-a,margin-a,grand-drug_total-margin+a)<0:
                raise ValueError(f"Incompatible FAERS margins for {drug}/{pt}")
            rows.append(dict(generic_name=drug,meddra_pt=pt,a_count=a,drug_total=drug_total,
                symptom_total=margin,grand_total=grand,snapshot_date=expected_date,url=url))
        ref["faers_background"]=[r for r in ref["faers_background"] if r["generic_name"]!=drug]
        ref["faers_background"].extend(rows)
        if not any(r["generic_name"]==drug for r in ref["drugs"]): ref["drugs"].append({"generic_name":drug})
        provenance(ref,url,f"openFDA FAERS harmonized generic, any drug role, report receipt {args.start}–{args.end}; {expected_date}",drug)
        save(args.out/"reference.json",ref)
        print(f"{drug}: {drug_total} reports, {len(rows)} reaction margins",flush=True)

if __name__=="__main__":
    p=parser(__doc__);p.add_argument("--start",default="20200101");p.add_argument("--end",default="20251231")
    p.add_argument("--top",type=int,default=50,help="Count buckets per drug. openFDA limits count results to 1000 and does not page buckets.")
    run(p.parse_args())
