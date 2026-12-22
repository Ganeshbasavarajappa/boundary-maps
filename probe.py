"""One-time read-only look at open data sources (issues #2, #6, #14, #15, #28)."""
import re,requests,duckdb,traceback,time
UA={"User-Agent":"boundary-maps/1.0 (https://github.com/Ganeshbasavarajappa/boundary-maps)"}
def sec(t,f):
    print("\n#####",t,flush=True); t0=time.time()
    try: f()
    except Exception: traceback.print_exc(limit=1)
    print("took",round(time.time()-t0),"s",flush=True)
def dv():
    for d in ("D1AGUR","ON8CP8"):
        v=requests.get(f"https://dataverse.harvard.edu/api/datasets/:persistentId/?persistentId=doi:10.7910/DVN/{d}",headers=UA,timeout=90).json()["data"]["latestVersion"]
        print(d,"LICENCE",v.get("license"),"TERMS",v.get("termsOfUse"),v.get("restrictions"))
        for f in v["files"]: print("  ",f["dataFile"]["filename"],f["dataFile"]["filesize"],"restricted",f.get("restricted"))
sec("harvard",dv)
def hob():
    r=requests.get("https://data.source.coop/krishnaglodha/ksrsac-gis/README.md",headers=UA,timeout=60); print(r.status_code,re.findall(r"(?i).*licen.*",r.text))
sec("hobli",hob)
def cen():
    for u in ("https://www2.census.gov/geo/tiger/GENZ2020/shp/cb_2020_us_zcta520_500k.zip",):
        r=requests.head(u,headers=UA,timeout=60); print(u,r.status_code,r.headers.get("Content-Length"))
sec("census",cen)
def q(s):
    r=requests.get("https://query.wikidata.org/sparql",params={"query":s,"format":"json"},headers=UA,timeout=90); r.raise_for_status()
    return [{k:v["value"] for k,v in b.items()} for b in r.json()["results"]["bindings"]]
def wd():
    P=[]
    for t in ("LGD","Local Government Directory","India census code"):
        for x in requests.get("https://www.wikidata.org/w/api.php",params=dict(action="wbsearchentities",search=t,language="en",type="property",format="json",limit=20),headers=UA,timeout=60).json()["search"]:
            print(x["id"],x.get("label"),"|",x.get("description"))
            if x["id"] not in P: P.append(x["id"])
    for p in P[:8]:
        try:
            print(p,"items",q(f"SELECT (COUNT(*) AS ?n) {{?i wdt:{p} ?c}}"))
            for l in ("kn","hi","ta","te","ml","mr","bn","gu","pa","or"):
                print("  ",l,q(f'SELECT (COUNT(*) AS ?n) {{?i wdt:{p} ?c; rdfs:label ?l. FILTER(LANG(?l)="{l}")}}')[0]["n"],end=""); time.sleep(1)
            print("\n   sample",q(f'SELECT ?c ?l {{?i wdt:{p} ?c; rdfs:label ?l. FILTER(LANG(?l)="kn")}} LIMIT 4'))
        except Exception as e: print(p,"ERR",str(e)[:120])
sec("wikidata",wd)
def ov():
    x=requests.get("https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/?list-type=2&prefix=release/&delimiter=/",timeout=60).text
    rel=sorted(re.findall(r"<Prefix>release/([^/<]+)/</Prefix>",x))[-1]; print(rel)
    c=duckdb.connect(); c.execute("INSTALL httpfs;LOAD httpfs;SET s3_region='us-west-2';")
    A=f"read_parquet('s3://overturemaps-us-west-2/release/{rel}/theme=divisions/type=division_area/*',hive_partitioning=1)"
    D=f"read_parquet('s3://overturemaps-us-west-2/release/{rel}/theme=divisions/type=division/*',hive_partitioning=1)"
    def show(s): print(c.execute(s).df().to_string(),flush=True)
    show(f"select column_name,column_type from (describe select * from {A})")
    show(f"select subtype,class,count(*) n,count(distinct country) c from {A} group by 1,2 order by n desc")
    show(f"select country,subtype,count(*) n from {A} where subtype in ('borough','macrohood','neighborhood','microhood') group by 1,2 order by n desc limit 60")
    show(f"select subtype,sources[1].dataset ds,sources[1].license lic,count(*) n from {A} where subtype in ('borough','macrohood','neighborhood','microhood') group by 1,2,3 order by n desc limit 30")
    show(f"select country,names.primary,subtype,class from {A} where country in ('GB','FR','US','DE','JP','BR') and subtype in ('borough','macrohood') using sample 40 rows")
    show(f"select k,subtype,count(*) n from (select subtype,unnest(map_keys(names.common)) k from {D} where country='IN') where k in ('kn','hi','ta','te','ml','mr','bn','gu','pa','or','as','ur','en') group by 1,2 having n>50 order by 1,n desc")
    show(f"select subtype,count(*) n from {D} where country='IN' group by 1 order by n desc")
    show(f"select subtype,names.primary p,names.common['kn'] kn,names.common['en'] en,wikidata from {D} where country='IN' and names.common['kn'] is not null using sample 15 rows")
sec("overture",ov)
