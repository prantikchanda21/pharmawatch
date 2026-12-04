"""Cross-source reporting disproportionality, empirical-Bayes shrinkage and temporal surveillance."""
from collections import Counter, defaultdict
from datetime import timedelta
import math

import numpy as np
from scipy.optimize import minimize
from scipy.special import digamma, gammaln
from scipy.stats import binom, gamma

from model_io import arguments, clean, dump_rows, event_day, load_rows, metric, reference, uid, write


def stats(a,b,c,d):
    if min(a,b,c,d)<0 or a+b==0 or c+d==0: raise ValueError("Invalid contingency table")
    A,B,C,D = (np.array([a,b,c,d],dtype=float)+(.5 if min(a,b,c,d)==0 else 0)).tolist()
    prr=A/(A+B)/(C/(C+D))
    prr_low=prr*math.exp(-1.96*math.sqrt(max(0,1/A-1/(A+B)+1/C-1/(C+D))))
    ror=(A*D)/(B*C)
    se=math.sqrt(1/A+1/B+1/C+1/D)
    denom=(a+b)*(c+d)*(a+c)*(b+d)
    x2=(a+b+c+d)*(a*d-b*c)**2/denom if denom else 0
    expected=(a+b)*(a+c)/(a+b+c+d)
    ic=math.log2((a+.5)/(expected+.5))
    # Wilson-Hilferty approximate Gamma quantile, shape=a+0.5 and rate=expected+0.5.
    shape=a+.5
    low=ic+3*math.log2(max(1e-9,1-1/(9*shape)-1.959963984540054/(3*math.sqrt(shape))))
    evans=bool(a>=3 and prr>=2 and x2>=4)
    return dict(prr=prr,prr_lower=prr_low,prr_chi2=x2,ror=ror,ror_ci_low=ror*math.exp(-1.96*se),
                ror_ci_high=ror*math.exp(1.96*se),ic=ic,ic025=low,evans=evans,
                ror_flag=ror*math.exp(-1.96*se)>1,ic_flag=low>0,
                flagged=a>=3 and (evans or low>0 or ror*math.exp(-1.96*se)>1),low_evidence=a<10)


def fit_prior(n, e):
    """Negative binomial marginal likelihood, over all measured global cells including zeros."""
    n=np.asarray(n); e=np.asarray(e)
    def nll(x):
        a,b=np.exp(x)
        terms=gammaln(n+a)-gammaln(a)-gammaln(n+1)+a*(np.log(b)-np.log(b+e))+n*(np.log(e)-np.log(b+e))
        return -float(terms.sum())
    fit=minimize(nll,np.zeros(2),method="L-BFGS-B",bounds=[(-5,8),(-5,8)])
    if not fit.success: raise ValueError("Empirical prior did not converge: "+fit.message)
    a,b=np.exp(fit.x)
    return dict(alpha=float(a),beta=float(b),fit_cells=len(n),negative_log_likelihood=float(fit.fun))


def bh(pvalues):
    order=np.argsort(pvalues)
    q=np.empty(len(order)); previous=1.
    for rank in range(len(order),0,-1):
        idx=order[rank-1]
        previous=min(previous,len(order)*pvalues[idx]/rank)
        q[idx]=previous
    return q


def aggregate(rows):
    totals, counts = Counter(),Counter()
    denominators,weekly=defaultdict(Counter),defaultdict(Counter)
    demos=defaultdict(lambda:defaultdict(Counter))
    first,last={},{}
    anchor=max(map(event_day,rows)); since=anchor-timedelta(days=41)
    recent=Counter(); recent_n=Counter()
    for r in rows:
        d=clean(r["generic_name"]); day=event_day(r)
        week=str(day-timedelta(days=day.weekday()))
        for typ,value in [("global","all"),("age_group",r["age_group"]),("region",r["state"]),("sex",r["sex"])]:
            key=(d,typ,value)
            totals[key]+=1;denominators[key][week]+=1
            if day>=since: recent_n[key]+=1
            for pt in set(map(clean,r["symptoms"])):
                k=(*key,pt)
                counts[k]+=1;weekly[k][week]+=1
                if day>=since: recent[k]+=1
                first[k]=min(first.get(k,day),day); last[k]=max(last.get(k,day),day)
                for field in ("age_group","state","sex","severity"): demos[k][field][r[field]]+=1
    return totals,counts,denominators,weekly,demos,first,last,recent,recent_n,anchor


def generate(rows,ref):
    known=defaultdict(set)
    for r in ref["known_effects"]: known[clean(r["generic_name"]),clean(r["meddra_pt"])].add(r["source"])
    bg={(clean(r["generic_name"]),clean(r["meddra_pt"])):r for r in ref["faers_background"] if r["drug_total"]>0}
    totals,counts,den,weekly,demos,first,last,recent,recent_n,anchor=aggregate(rows)
    obs=[];exp=[]
    for (drug,pt),r in bg.items():
        n=totals[drug,"global","all"]
        if n:
            obs.append(counts[drug,"global","all",pt]);exp.append(n*(r["a_count"]+.5)/(r["drug_total"]+1))
    if not obs: raise ValueError("No measured FAERS reference cells overlap local reports")
    prior=fit_prior(obs,exp)
    signals=[]
    for k,a in counts.items():
        if a<3: continue
        drug,typ,value,pt=k; key=k[:3]
        if (drug,pt) not in bg: continue  # censored count buckets are never interpreted as zero
        row=bg[drug,pt]; n=totals[key]; c=row["a_count"]; d=row["drug_total"]-c; b=n-a
        s=stats(a,b,c,d)
        e=n*(c+.5)/(c+d+1)
        sh=a+prior["alpha"]; rate=e+prior["beta"]
        ebgm=float(np.exp(digamma(sh))/rate); eb05=float(gamma.ppf(.05,sh,scale=1/rate))
        hits=recent[k]; rn=recent_n[key]; old=a-hits; baseline=n-rn
        # Conditional exact test for the two Poisson intensities (offset = drug reports).
        p=float(binom.sf(hits-1,a,rn/n)) if rn and baseline else 1.
        timeline=[dict(week=w,pairs=weekly[k][w],total=count) for w,count in sorted(den[key].items())]
        sources=known[drug,pt]
        novelty="known_on_label" if "label" in sources else "known_sider" if "sider" in sources else "unlabelled"
        evidence=dict(a=a,b=b,c=c,d=d,expected=e,prior=prior,week_series=timeline,temporal_p=p,
                      recent=dict(pairs=hits,total=rn),baseline=dict(pairs=old,total=baseline),
                      demographics=demos[k],simulated=all(r["is_simulated"] for r in rows[:1]),
                      reference_date=row["snapshot_date"],reference_mode="same drug FAERS",
                      last_seen=str(last[k]),anchor=str(anchor),eb_flag=eb05>=2,
                      **{name:s.pop(name) for name in ["flagged","evans","ror_flag","ic_flag","low_evidence"]})
        signals.append(dict(id=uid("signal",drug,pt,typ,value),generic_name=drug,meddra_pt=pt,
                 scope_type=typ,scope_value=value,n_reports=a,**s,ebgm=ebgm,eb05=eb05,anomaly_score=None,
                 novelty=novelty,status="new",first_seen=str(first[k]),last_updated=str(anchor),
                 evidence_json=evidence))
    for r,q in zip(signals,bh([r["evidence_json"]["temporal_p"] for r in signals])):
        ev=r["evidence_json"]; ev["temporal_q"]=float(q)
        ev["emerging"]=bool(q<=.05 and ev["recent"]["pairs"]>=3)
        ev["flagged"]=bool(ev["flagged"] or ev["eb_flag"] or ev["emerging"])
        r["explanation"]=(f"{r['meddra_pt'].capitalize()} appears in {ev['a']} of {ev['a']+ev['b']} local "
             f"{r['generic_name']} reports in this group. The same term appears in {ev['c']} of "
             f"{ev['c']+ev['d']} measured FAERS reports for this drug. "
             + ("Its reporting share rose in the last six weeks. " if ev["emerging"] else "")
             + ("The local count is small. " if ev["low_evidence"] else "")
             + "Reporting patterns alone cannot establish a cause or patient risk.")
    return signals,prior


if __name__=="__main__":
    args=arguments(__doc__).parse_args()
    sig,prior=generate(load_rows(args.out/"reports.ndjson"),reference(args))
    dump_rows(args.out/"signals.ndjson",sig)
    write(args.out/"gps_prior.json",prior)
    metric(args.out,"gps-prior",prior,sig[0]["last_updated"] if sig else "2026-12-03")
    print(f"Computed {len(sig)} eligible global and stratified cells; GPS prior fit on {prior['fit_cells']} cells.")
