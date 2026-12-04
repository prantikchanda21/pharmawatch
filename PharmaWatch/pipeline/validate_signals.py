"""Score planted strata; separately check pre-specified historical FAERS-only associations."""
import json
from collections import defaultdict
from model_io import arguments,clean,load_rows,metric,reference,write
from compute_signals import stats

BENCHMARKS=[("atorvastatin","myopathy"),("lisinopril","cough"),("ibuprofen","gastrointestinal haemorrhage"),
            ("metformin","lactic acidosis"),("ciprofloxacin","tendon rupture")]
KEYS=["generic_name","meddra_pt","scope_type","scope_value"]

def key(x):
    return tuple(x[f] for f in KEYS)

def validate(out,ref):
    truth=json.loads((out/"planted_signals.json").read_text())
    plants={key(p) for p in truth["signals"]}
    rows=load_rows(out/"signals.ndjson")
    flagged=[r for r in rows if r["evidence_json"]["emerging"]]
    ranked=sorted(flagged,key=lambda r:(r["evidence_json"]["temporal_q"],r["evidence_json"]["temporal_p"],-r["n_reports"]))
    k=len(plants)
    hits=plants&set(map(key,flagged))
    bydrug=defaultdict(list); eligible={}
    for row in ref["faers_background"]:
        drug,pt=clean(row["generic_name"]),clean(row["meddra_pt"])
        a=row.get("a_count"); n=row.get("drug_total"); st=row.get("symptom_total"); gt=row.get("grand_total")
        # Never rank a term by combining unmatched reference periods.
        if not all(isinstance(v,(int,float)) for v in [a,n,st,gt]) or row.get("margins_aligned") is False: continue
        b=n-a;c=st-a;d=gt-a-b-c
        if min(a,b,c,d)<0 or n<=0 or gt<=n:continue
        s=stats(a,b,c,d); bydrug[drug].append((pt,s["ror_ci_low"],a))
    for drug,ranks in bydrug.items():
        for i,(pt,lower,a) in enumerate(sorted(ranks,key=lambda x:-x[1]),1):
            eligible[drug,pt]=(i,lower,a,len(ranks))
    rankfile=out/"textbook_ranks.json"
    published={(x["generic_name"],x["meddra_pt"]):x for x in json.loads(rankfile.read_text())} if rankfile.exists() else {}
    textbook=[]
    for drug,pt in BENCHMARKS:
        obj=dict(generic_name=drug,meddra_pt=pt,rank=None,matched=False,ror_ci_low=None,denominator=None,
                 assessment="Missing aligned FAERS margins or pair outside the retrieved vocabulary")
        if (drug,pt) in eligible:
            rank,lower,a,total=eligible[drug,pt]
            obj.update(rank=rank,matched=bool(lower>1 and a>=3),ror_ci_low=lower,denominator=total,
                       assessment="Rank within retrieved terms for this drug by FAERS-only ROR lower bound")
            ext=published.get((drug,pt))
            if ext and ext["a_count"]==a:
                obj.update(rank=ext["rank"],denominator=ext["denominator"],source_url=ext["url"],
                    assessment="Published PRR position among source drug terms for this reaction; aliases may overlap.")
        textbook.append(obj)
    pair_truth={p[:2] for p in plants}
    pair_order=list(dict.fromkeys(key(r)[:2] for r in ranked))
    report=dict(pair_precision_at_k=len(pair_truth.intersection(pair_order[:k]))/k if k else None,
        recall=len(hits)/k if k else None,precision_at_k=len(plants&set(map(key,ranked[:k])))/k if k else None,
        k=k,detected=len(hits),total=k,eligible_cells=len(rows),emerging_cells=len(flagged),reports=truth["count"],
        ranked=[{**{f:r[f] for f in KEYS}, "rank":i+1, "planted":key(r) in plants} for i,r in enumerate(ranked[:25])],
        textbook=textbook,textbook_detected=sum(x["matched"] for x in textbook),textbook_evaluable=sum(x["rank"] is not None for x in textbook),
        truth_unit="exact drug/PT/scope/value",source="Seeded simulation; ranking uses adjusted then raw six-week emergence p-values.")
    write(out/"validation.json",report)
    metric(out,"planted-validation",report,truth["as_of"])
    print(f"Planted recall {len(hits)}/{k}; precision@{k} = {report['precision_at_k']:.3f}. "
          f"Historical pairs {report['textbook_detected']} positive among {report['textbook_evaluable']} evaluable.")
    return report

if __name__=="__main__":
    args=arguments(__doc__).parse_args()
    validate(args.out,reference(args))
