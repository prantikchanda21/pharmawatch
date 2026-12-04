"""Load SIDER 4.1 PT records. Preserve frequency ranges across drug arms and exclude placebo."""
import csv
import gzip
import hashlib
import shutil
from collections import defaultdict
from pathlib import Path

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry
from source_io import CACHE, canonical, parser, provenance, put_rows, read_ref, save, targets

SITE="https://sideeffects.embl.de/media/download/"
FILES=("meddra_all_se.tsv.gz","meddra_freq.tsv.gz","drug_names.tsv")
def download(dest, base):
    dest.mkdir(parents=True,exist_ok=True)
    client=requests.Session()
    client.mount("https://",HTTPAdapter(max_retries=Retry(total=5,backoff_factor=1,status_forcelist=(429,500,502,503,504))))
    for name in FILES:
        file=dest/name
        if file.exists(): continue
        tmp=dest/(name+".part")
        try:
            with client.get(base.rstrip("/")+"/"+name,stream=True,timeout=(10,120)) as r:
                r.raise_for_status()
                with tmp.open("wb") as out:shutil.copyfileobj(r.raw,out)
            if name.endswith("gz"):
                with gzip.open(tmp,"rb") as inp:
                    if b"CID" not in inp.readline():raise ValueError("Invalid STITCH file header")
            elif not tmp.open("rb").read(25).startswith(b"CID"): raise ValueError("Invalid drug names file")
            tmp.replace(file)
        except (requests.RequestException,ValueError,OSError) as e:
            raise RuntimeError(f"Could not obtain {name}. Place official SIDER 4.1 TSV files in {dest} and rerun. Upstream may require interactive access.") from e

def parse(path,n):
    opener=gzip.open if path.suffix==".gz" else open
    with opener(path,"rt",encoding="utf8",newline="") as f:
        for i,r in enumerate(csv.reader(f,delimiter="\t"),1):
            if len(r)!=n:raise ValueError(f"{path.name}:{i} expected {n} fields, got {len(r)}")
            yield r

def run(args):
    ref=read_ref(args.out);download(args.sider_dir,args.base_url);wanted=set(targets(args))
    ids={r[0]:canonical(r[1]) for r in parse(args.sider_dir/FILES[2],2) if canonical(r[1]) in wanted}
    pairs={};freqs=defaultdict(set);stereo={}
    for flat,stereo_id,_umls,typ,cui,pt in parse(args.sider_dir/FILES[0],6):
        if flat not in ids or typ!="PT" or not pt:continue
        key=(ids[flat],pt.lower());stereo[flat]=stereo_id
        pairs[key]=dict(generic_name=ids[flat],meddra_pt=pt.lower(),source="sider",
                        frequency_text=None,frequency_low=None,frequency_high=None,label_section="SIDER 4.1 PT "+cui,
                        url="https://sideeffects.embl.de/drugs/"+str(int(flat[4:]))+"/")
    for flat,_,_,placebo,frequency,low,high,typ,_,pt in parse(args.sider_dir/FILES[1],10):
        key=(ids.get(flat),pt.lower())
        if typ!="PT" or placebo.strip() or key not in pairs:continue
        lo=float(low) if low.strip() else None; hi=float(high) if high.strip() else None
        if lo is not None and hi is not None and not 0<=lo<=hi<=1:raise ValueError(f"Invalid SIDER frequency range for {key}")
        freqs[key].add((frequency,lo,hi))
    for key,observations in freqs.items():
        row=pairs[key];row["frequency_text"]="; ".join(sorted({x[0] for x in observations if x[0]})) or None
        lows=[x[1] for x in observations if x[1] is not None]; highs=[x[2] for x in observations if x[2] is not None]
        row["frequency_low"]=min(lows,default=None);row["frequency_high"]=max(highs,default=None)
    put_rows(ref,"known_effects",pairs.values(),["generic_name","meddra_pt","source"])
    for flat,sid in stereo.items():
        drug=ids[flat];cid=int(sid[4:])
        if not any(d["generic_name"]==drug for d in ref["drugs"]):ref["drugs"].append({"generic_name":drug})
        provenance(ref,f"https://pubchem.ncbi.nlm.nih.gov/compound/{cid}",f"SIDER 4.1 STITCH flat {flat}, stereo {sid}, PubChem CID {cid}",drug)
    for f in FILES:
        provenance(ref,args.base_url.rstrip("/")+"/"+f,"SIDER 4.1, SHA256 "+hashlib.sha256((args.sider_dir/f).read_bytes()).hexdigest(),"SIDER")
    save(args.out/"reference.json",ref);print(f"SIDER: {len(ids)} compounds, {len(pairs)} PT pairs, {len(freqs)} pairs with frequency data")
if __name__=="__main__":
    p=parser(__doc__);p.add_argument("--sider-dir",type=Path,default=CACHE/"sider4.1");p.add_argument("--base-url",default=SITE)
    run(p.parse_args())
