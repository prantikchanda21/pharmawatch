"""Extract explicit adverse-event mentions from US structured product label sections."""
import json
import os
import re
from urllib.parse import urlencode

import requests
from source_io import CACHE, ROOT, canonical, get_json, parser, provenance, put_rows, query, read_ref, save, targets

URL="https://api.fda.gov/drug/label.json"
SECTIONS=("adverse_reactions","warnings_and_precautions","boxed_warning","warnings")
def dictionary(ref):
    aliases=json.loads((ROOT/"data/symptom_synonyms.json").read_text())
    for r in ref["faers_background"]+ref["known_effects"]:
        pt=r["meddra_pt"].casefold();aliases[pt]=pt
    aliases.update({p:p for p in aliases.copy().values()})
    return {a.casefold():v.casefold() for a,v in aliases.items() if len(a)>2}

def terms_in(text, terms, matcher, warning=False):
    found=set()
    for s in re.split(r"(?<=[.!?])\s+|[;\n]",text.casefold()):
        # A warning may list contraindications, trial indications or baseline conditions.
        if warning and not re.search(r"\b(reactions?|effects?|reported|may cause|may occur|increased risk|associated with|can cause|can occur)\b",s):continue
        if re.search(r"\b(do not use if|history of|ask a doctor before use|risk factors (?:are|include)|contraindicated|no increased risk)\b",s):continue
        for m in matcher.finditer(s):
            if re.search(r"\b(?:no|without|denies|did not (?:report|experience))\s+(?:\w+\s+){0,3}$",s[max(0,m.start()-45):m.start()]):continue
            found.add(terms[m.group().casefold()])
    return found

def llm_filter(text, candidates):
    """Optional constrained adjudication on public labels; never accept terms outside the dictionary."""
    if not os.getenv("ANTHROPIC_API_KEY") or not candidates:return candidates
    values=sorted(candidates)
    schema={"type":"object","properties":{"terms":{"type":"array","items":{"type":"string","enum":values}}},"required":["terms"],"additionalProperties":False}
    try:
        r=requests.post("https://api.anthropic.com/v1/messages",headers={"x-api-key":os.environ["ANTHROPIC_API_KEY"],"anthropic-version":"2023-06-01"},
          json={"model":os.getenv("ANTHROPIC_MODEL","claude-sonnet-4-6"),"max_tokens":1200,"temperature":0,
                "tools":[{"name":"extract","description":"Return only explicitly named suspected treatment reactions. Exclude indications, placebo-only events, and negations.","input_schema":schema}],
                "tool_choice":{"type":"tool","name":"extract"},"messages":[{"role":"user","content":text[:50000]}]},timeout=30)
        r.raise_for_status()
        item=next(x["input"] for x in r.json()["content"] if x.get("type")=="tool_use" and x.get("name")=="extract")
        if set(item)!={"terms"} or not isinstance(item["terms"],list) or not all(isinstance(x,str) and x in candidates for x in item["terms"]):raise ValueError("Invalid extractor response")
        return set(item["terms"])
    except (requests.RequestException,KeyError,TypeError,ValueError,StopIteration):
        print("Optional label adjudication unavailable; retained deterministic mentions.",flush=True)
        return candidates

def run(args):
    ref=read_ref(args.out);terms=dictionary(ref)
    matcher=re.compile(r"(?<!\w)(?:"+"|".join(re.escape(a) for a in sorted(terms,key=len,reverse=True))+r")(?!\w)",re.I)
    if not 1<=args.max_labels<=25000:raise ValueError("max-labels must be in 1..25000")
    for drug in targets(args):
        rows={};brands=[];skip=0
        while skip<args.max_labels:
            params={"search":query(drug,"openfda.generic_name"),"limit":min(10,args.max_labels-skip),"skip":skip,"sort":"effective_time:desc"}
            obj=get_json(URL,params,CACHE/"labels",not_found=True);items=obj.get("results")
            if not isinstance(items,list):raise ValueError("openFDA labels: results missing")
            if not items:break
            for item in items:
                ident=item.get("id");of=item.get("openfda") or {}
                if not ident or not isinstance(of,dict):raise ValueError("Malformed SPL product")
                url=URL+"?"+urlencode({"search":'id:"'+ident+'"'})
                # Exact single-ingredient label query avoids assigning one component's adverse reactions to another.
                harmonized={canonical(v) for v in of.get("generic_name",[]) if isinstance(v,str)}
                if harmonized!={drug}:continue
                for sec in SECTIONS:
                    content=item.get(sec,[])
                    if not isinstance(content,list): raise ValueError(f"SPL section {sec} should be an array")
                    text=" ".join(str(s) for s in content)
                    pts=terms_in(text,terms,matcher,sec!="adverse_reactions")
                    for pt in llm_filter(text,pts):
                        rows.setdefault(pt,dict(generic_name=drug,meddra_pt=pt,source="label",frequency_text=None,
                                frequency_low=None,frequency_high=None,label_section=sec,url=url))
                for brand in of.get("brand_name",[]):
                    brands.append(dict(brand_name=brand,generics=[drug],country="US",manufacturer=" / ".join(of.get("manufacturer_name",[])),
                                      strength="",source="openFDA label",url=url))
                provenance(ref,url,f"US SPL {item.get('effective_time','undated')}; harmonized generic "+", ".join(of.get("generic_name",[]))+"; substances "+", ".join(of.get("substance_name",[])),drug)
            skip+=len(items)
            if len(items)<params["limit"]:break
        if not any(d["generic_name"]==drug for d in ref["drugs"]):ref["drugs"].append({"generic_name":drug})
        put_rows(ref,"known_effects",rows.values(),["generic_name","meddra_pt","source"])
        put_rows(ref,"brands",brands,["brand_name","country","generics","strength"])
        save(args.out/"reference.json",ref);print(f"{drug}: {skip} labels, {len(rows)} candidate PTs",flush=True)
if __name__=="__main__":
    p=parser(__doc__);p.add_argument("--max-labels",type=int,default=3)
    run(p.parse_args())
