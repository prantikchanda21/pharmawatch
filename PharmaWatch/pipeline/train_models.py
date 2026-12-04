"""Fit a synthetic outcome classifier, drug-week outlier model and interaction screens."""
from collections import Counter, defaultdict
from datetime import timedelta

import json
import numpy as np
from sklearn.ensemble import IsolationForest
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import confusion_matrix, roc_auc_score, roc_curve
from sklearn.model_selection import train_test_split

from compute_signals import stats
from model_io import ROOT, arguments, clean, dump_rows, event_day, load_rows, metric, reference, write

FEATURES=["age_decades","age_missing","concomitant_count","moderate","severe","life_threatening"]
WEEK_FEATURES=["report_count","severe_share","older_share","missing_age_share","unlisted_share","largest_region_share"]


def severity_features(row):
    age=row["age"]
    return [(age if age is not None else 45)/10, float(age is None),len(row["concomitant_generics"]),
         float(row["severity"]=="moderate"),float(row["severity"]=="severe"),float(row["severity"]=="life-threatening")]


def fit_severity(rows,out,anchor):
    # No outcome-derived input; split at patient/session level (one synthetic case per session).
    X=np.asarray([severity_features(r) for r in rows]); y=np.array([r["outcome"]=="hospitalised" for r in rows])
    xt,xv,yt,yv=train_test_split(X,y,test_size=.25,stratify=y,random_state=731)
    model=LogisticRegression(C=1,max_iter=1000).fit(xt,yt)
    p=model.predict_proba(xv)[:,1]; fp,tp,_=roc_curve(yv,p)
    sample=np.unique(np.linspace(0,len(tp)-1,min(60,len(tp))).astype(int))
    coefs=dict(zip(FEATURES,map(float,model.coef_[0])))
    artifact=dict(intercept=float(model.intercept_[0]),coefficients=coefs,age_imputation=45,
                  endpoint="simulated hospitalisation",threshold=.5)
    write(ROOT/"data"/"models"/"severity.json",artifact)
    metric(out,"severity-logistic",dict(roc_auc=float(roc_auc_score(yv,p)),
         confusion_matrix=confusion_matrix(yv,p>=.5,labels=[False,True]).tolist(),
         roc_curve=[dict(fpr=float(fp[i]),tpr=float(tp[i])) for i in sample],
         features=coefs,n_train=len(yt),n_test=len(yv),positive_label="hospitalised",
         training_source="Simulated cases only. Outcome generated probabilistically from severity and age.",
         decision_threshold=.5),str(anchor))


def anomaly(rows,known,signals,out,anchor):
    groups=defaultdict(list)
    for r in rows:
        lag=(anchor-event_day(r)).days//7
        groups[clean(r["generic_name"]),lag].append(r)
    features=[]; keys=[]
    for key,rs in sorted(groups.items()):
        n=len(rs); drug,lag=key
        severe=sum(r["severity"] in ("severe","life-threatening") for r in rs)
        old=sum(r["age"] is not None and r["age"]>=60 for r in rs)
        missing=sum(r["age"] is None for r in rs)
        unlisted=sum(any((drug,clean(pt)) not in known for pt in r["symptoms"]) for r in rs)
        share=Counter(r["state"] for r in rs).most_common(1)[0][1]/n
        features.append([n,severe/n,old/n,missing/n,unlisted/n,share]); keys.append(key)
    X=np.array(features); idx=np.array([lag>=6 for _,lag in keys])
    if idx.sum()<5: raise ValueError("Need at least five pre-window drug weeks to fit anomaly detector")
    model=IsolationForest(n_estimators=120,contamination=.05,random_state=731,n_jobs=1).fit(X[idx])
    scores=-model.score_samples(X)
    threshold=-float(model.offset_)
    bydrug={}
    for ((drug,lag),s,row) in zip(keys,scores,features):
        if lag<6 and (drug not in bydrug or bydrug[drug]["score"]<s):
            bydrug[drug]=dict(score=float(s),window_end=str(anchor-timedelta(weeks=lag)),
                              features=dict(zip(WEEK_FEATURES,row)),above_threshold=bool(s>=threshold))
    for signal in signals:
        item=bydrug.get(signal["generic_name"])
        if item:
            signal["anomaly_score"]=item["score"]
            signal["evidence_json"]["drug_week_anomaly"]=item
    write(out/"anomaly_windows.json",bydrug)
    metric(out,"window-isolation-forest",dict(n_windows=len(keys),n_training_windows=int(idx.sum()),
        threshold=threshold,features=WEEK_FEATURES,contamination=.05,
        evaluation="Latest six windows per drug scored against earlier drug weeks; shared by all pairs of that drug."),
        str(anchor))


def interactions(rows):
    n=Counter(); synd=Counter(); co=Counter(); cosynd=Counter()
    for r in rows:
        d=clean(r["generic_name"]); n[d]+=1
        pts=set(map(clean,r["symptoms"]))
        for pt in pts: synd[d,pt]+=1
        for companion in set(map(clean,r["concomitant_generics"]))-{d}:
            co[d,companion]+=1
            for pt in pts: cosynd[d,companion,pt]+=1
    out=[]
    for (drug,con,pt),a in cosynd.items():
        if a<3: continue
        both=co[drug,con]; c=synd[drug,pt]-a
        if n[drug]<=both:continue
        s=stats(a,both-a,c,n[drug]-both-c)
        out.append(dict(generic_name=drug,concomitant_generic=con,meddra_pt=pt,n_reports=a,
              ror=s["ror"],ror_ci_low=s["ror_ci_low"],ror_ci_high=s["ror_ci_high"],
              flagged=bool(s["ror_flag"]),evidence_json=dict(a=a,b=both-a,c=c,d=n[drug]-both-c)))
    return sorted(out,key=lambda r:r["ror_ci_low"],reverse=True)[:150]


if __name__=="__main__":
    args=arguments(__doc__).parse_args()
    rows=load_rows(args.out/"reports.ndjson"); signals=load_rows(args.out/"signals.ndjson")
    anchor=max(map(event_day,rows))
    fit_severity(rows,args.out,anchor)
    known={(clean(r["generic_name"]),clean(r["meddra_pt"])) for r in reference(args)["known_effects"]}
    anomaly(rows,known,signals,args.out,anchor)
    pairs=interactions(rows)
    write(args.out/"interactions.json",pairs)
    dump_rows(args.out/"signals.ndjson",signals)
    print(f"Exported severity model, {len(pairs)} screened interaction triples, and anomaly scores.")
