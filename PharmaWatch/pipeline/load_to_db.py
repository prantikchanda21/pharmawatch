"""Build re-runnable PostgreSQL seed SQL. npm data:sample uses the committed gzipped result."""
import argparse, csv, gzip, hashlib, json, re, subprocess, uuid
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
def slug(s): return re.sub('[^a-z0-9]+','-',s.strip().lower()).strip('-')
def pt(s): return s.strip().lower()
def identity(*a): return str(uuid.uuid5(uuid.NAMESPACE_URL,'pw/'+json.dumps(a,sort_keys=True)))
def build(folder, dest):
    ref=json.loads((folder/'reference.json').read_text())
    aliases=json.loads((ROOT/'data/symptom_synonyms.json').read_text())
    getrows=lambda n:[json.loads(line) for line in (folder/n).open() if line.strip()]
    reports=getrows('reports.ndjson'); signals=getrows('signals.ndjson')
    known=ref['known_effects']; background=ref['faers_background']
    names={slug(d['generic_name']):d.copy() for d in ref['drugs']}
    india=[]
    with (ROOT/'data/india_brands.csv').open() as stream:
        for r in csv.DictReader(stream):
            parts=[p.strip() for p in r['generics'].split('+')]
            india.append(dict(brand_name=r['brand'],generics=parts,country='IN',manufacturer=r['manufacturer'],strength=r['strength'],source='India formulary'))
            for n in parts:names.setdefault(slug(n),dict(generic_name=n))
    brands=[]
    for b in india+ref.get('brands',[]):
        ds=[slug(d) for d in b['generics']]
        if not ds: continue
        for n in b['generics']: names.setdefault(slug(n),dict(generic_name=n))
        brand={k:b.get(k) for k in ('brand_name','country','manufacturer','strength','source')}
        brand.update(id=identity('brand',b['brand_name'].lower(),b['country'],ds,b.get('strength')),drug_ids=ds)
        brands.append(brand)
    allpt={pt(x) for x in aliases.values()}|{pt(x['meddra_pt']) for x in known+background}
    for r in reports: allpt.update(pt(x) for x in r['symptoms'])
    known_pairs={(slug(x['generic_name']),pt(x['meddra_pt'])) for x in known}
    tables=[]
    def add(table,keys,rows):
        if rows: tables.append((table,keys,list({tuple(r[k] for k in keys):r for r in rows}.values())))
    add('drugs',['id'],[dict(id=i,generic_name=d['generic_name'],atc_class=d.get('atc_class'),rxcui=d.get('rxcui'),is_combination=False) for i,d in names.items()])
    add('brands',['id'],brands)
    groups=json.loads((ROOT/'data/symptom_groups.json').read_text())
    add('symptoms',['id'],[dict(id=p,meddra_pt=p,soc=groups.get(p)) for p in sorted(allpt)])
    add('symptom_synonyms',['term'],[dict(term=t,symptom_id=pt(p),language='hi' if re.search(r'[\u0900-\u097f]',t) else None) for t,p in aliases.items()])
    for table,raw,keys in [('known_effects',known,['drug_id','symptom_id','source']),('faers_background',background,['drug_id','symptom_id'])]:
        cols=('source','frequency_text','frequency_low','frequency_high','label_section','url') if table=='known_effects' else ('a_count','drug_total','symptom_total','grand_total','snapshot_date')
        add(table,keys,[dict(drug_id=slug(r['generic_name']),symptom_id=pt(r['meddra_pt']),**{k:r.get(k) for k in cols}) for r in raw])
    add('source_lineage',['id'],[dict(id=identity(p),detail=p) for p in ref.get('provenance',[])])
    add('rxnorm_cache',['cache_key'],[dict(cache_key=r.get('cache_key') or r.get('url'),response=r.get('response')) for r in ref.get('rxnorm_cache',[])])
    rs=[];rd=[];terms=[]
    for r in reports:
        i=r['id']; d=slug(r['generic_name'])
        item={k:v for k,v in r.items() if k not in ('generic_name','symptoms','concomitant_generics')}
        item.update(drug_id=d,concomitant_drug_ids=[slug(v) for v in r['concomitant_generics']],is_simulated=True)
        rs.append(item);rd.append(dict(report_id=i,drug_id=d))
        for s in sorted(set(map(pt,r['symptoms']))):terms.append(dict(report_id=i,symptom_id=s,is_known_for_drug=(d,s) in known_pairs))
    add('reports',['id'],rs);add('seed_report_ids',['id'],[{'id':r['id']} for r in rs]);add('report_drugs',['report_id','drug_id'],rd);add('report_symptoms',['report_id','symptom_id'],terms)
    signal_rows=[]
    for s in signals:
        row={k:v for k,v in s.items() if k not in ('generic_name','meddra_pt')}
        row.update(drug_id=slug(s['generic_name']),symptom_id=pt(s['meddra_pt']),cohort='include')
        signal_rows.extend([row,dict(row,id=identity(s['id'],'only'),cohort='only')])
    add('signals',['drug_id','symptom_id','scope_type','scope_value','cohort'],signal_rows)
    triples=json.loads((folder/'interactions.json').read_text())
    add('interaction_snapshot',['drug_id','concomitant_id','symptom_id'],[dict(drug_id=slug(x['generic_name']),concomitant_id=slug(x['concomitant_generic']),symptom_id=pt(x['meddra_pt']),**{k:x[k] for k in ('n_reports','ror','ror_ci_low','ror_ci_high','evidence_json')}) for x in triples])
    metrics=json.loads((folder/'metrics.json').read_text())
    norm=json.loads((ROOT/'data/models/symptom_metrics.json').read_text())
    metrics.append(dict(name='symptom-normalizer',version=norm.get('version','1.0'),metrics_json=norm,trained_at=metrics[0]['trained_at']))
    add('ml_model_registry',['name','version'],metrics)
    with gzip.GzipFile(filename=str(dest),mode='wb',mtime=0) as out:
        for table,keys,rows in tables:
            cols=list(rows[0])
            if any(not re.fullmatch('[a-z_0-9]+',c) for c in cols):raise ValueError('Invalid column name')
            for start in range(0,len(rows),250):
                literal=json.dumps(rows[start:start+250],ensure_ascii=False,separators=(',',':')).replace("'","''")
                columns=','.join(cols)
                mutable=[c for c in cols if c not in keys and c not in ('id','status','assignee')]
                update='DO UPDATE SET '+','.join(c+'=EXCLUDED.'+c for c in mutable) if mutable and table not in ('reports','report_symptoms') else 'DO NOTHING'
                q=f"INSERT INTO {table} ({columns}) SELECT {columns} FROM jsonb_populate_recordset(NULL::{table},'{literal}'::jsonb) ON CONFLICT ({','.join(keys)}) {update};\n"
                out.write(q.encode())
    print(f'{len(rs)} reports, {len(brands)} brand rows, {len(signals)} scored cells. Built {dest}')
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--out',type=Path,default=ROOT/'data/sample');p.add_argument('--build-only',action='store_true');a=p.parse_args()
    dest=a.out/'seed.sql.gz';build(a.out,dest)
    if not a.build_only:subprocess.run(['node','--env-file-if-exists=.env','--import','tsx','scripts/seed.mjs',str(dest)],cwd=ROOT,check=True)
