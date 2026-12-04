"""Enrich verified products and ingredient codes using cached RxNav responses."""
import csv
from urllib.parse import urlencode
from source_io import CACHE, ROOT, canonical, get_json, parser, put_rows, read_ref, save
API='https://rxnav.nlm.nih.gov/REST/'
def run(args):
    ref=read_ref(args.out)
    def lookup(path,params):
        url=API+path
        key=url+'?'+urlencode(sorted(params.items()))
        obj=get_json(url,params,CACHE/'rxnav')
        put_rows(ref,'rxnorm_cache',[dict(cache_key=key,response=obj)],['cache_key'])
        return obj
    with (ROOT/'data/india_brands.csv').open() as f:
        for r in csv.DictReader(f):
            row=dict(brand_name=r['brand'],generics=r['generics'].split('+'),strength=r['strength'],country='IN',manufacturer=r['manufacturer'],source='India formulary')
            put_rows(ref,'brands',[row],['brand_name','country','generics','strength'])
    for drug in ref['drugs']:
        name=drug['generic_name']
        groups=lookup('drugs.json',{'name':name}).get('drugGroup',{}).get('conceptGroup',[])
        codes=[p['rxcui'] for g in groups if g.get('tty')=='IN' for p in g.get('conceptProperties',[]) if canonical(p['name'])==name]
        if not codes:
            candidates=lookup('approximateTerm.json',{'term':name,'maxEntries':3,'option':1}).get('approximateGroup',{}).get('candidate',[])
            for c in candidates:
                prop=lookup('rxcui/'+c['rxcui']+'/properties.json',{}).get('properties') or {}
                if prop.get('tty')=='IN' and canonical(prop.get('name',''))==name:
                    codes=[c['rxcui']];break
        if len(set(codes))==1:
            drug['rxcui']=codes[0]
            # A brand relation can include combination products. Resolve the brand's complete ingredient set.
            group=lookup('rxcui/'+codes[0]+'/related.json',{'tty':'BN'}).get('relatedGroup',{})
            for g in group.get('conceptGroup',[]):
                for brand in g.get('conceptProperties',[]):
                    ing=lookup('rxcui/'+brand['rxcui']+'/related.json',{'tty':'IN'}).get('relatedGroup',{})
                    names=sorted({canonical(x['name']) for k in ing.get('conceptGroup',[]) if k.get('tty')=='IN' for x in k.get('conceptProperties',[])})
                    if names==[name]:
                        put_rows(ref,'brands',[dict(brand_name=brand['name'],generics=names,country='US',strength='',manufacturer=None,source='RxNorm')],['brand_name','country','generics','strength'])
        save(args.out/'reference.json',ref)
if __name__=='__main__':run(parser(__doc__).parse_args())
