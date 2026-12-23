"""Boundary Maps data build.

Downloads open boundary data, normalises one layer per level, then writes:
  web/tiles/<layer>.pmtiles        vector tiles (tippecanoe), one file per layer
  web/search/<abc>.json            prefix search index (first 3 letters/digits; 2 in non-Latin scripts)
  web/shapes/<layer>/<fid>.json    simplified single-feature GeoJSON for KML/GeoJSON download
  web/build.json + build/report.md what was built (the workflow publishes the report)

usage:
  python pipeline/build.py                       # everything, villages for all states
  python pipeline/build.py --villages KARNATAKA --police Karnataka   # quick local build
  python pipeline/build.py --only village,ac      # rebuild some layers, keep the rest
"""
import argparse, io, json, os, re, shutil, subprocess, sys, time, unicodedata, urllib.request, zipfile, zlib
from collections import defaultdict
from datetime import datetime, timezone
from difflib import SequenceMatcher
from pathlib import Path

os.environ.setdefault("OGR_GEOJSON_MAX_OBJ_SIZE", "0")  # some sea zones are single GeoJSON features over GDAL's 200 MB default
import geopandas as gpd
import numpy as np
import pandas as pd
import shapely

ROOT = Path(__file__).resolve().parents[1]
RAW, CLEAN, WEB = ROOT / "build" / "raw", ROOT / "build" / "clean", ROOT / "web"
CFG = json.loads((ROOT / "config" / "layers.json").read_text())
LAYERS = {l["id"]: l for l in CFG["levels"] + CFG["overlays"] + CFG.get("places", [])}

RS = "https://github.com/ramSeraph/indian_admin_boundaries/releases/download"
NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson"
URLS = {
    "SOI_States.parquet": f"{RS}/states/SOI_States.parquet",
    "LGD_Districts.parquet": f"{RS}/districts/LGD_Districts.parquet",
    "LGD_Subdistricts.parquet": f"{RS}/subdistricts/LGD_Subdistricts.parquet",
    "LGD_Villages.parquet": f"{RS}/villages/LGD_Villages.parquet",
    "LGD_Assembly_Constituencies.parquet": f"{RS}/constituencies/LGD_Assembly_Constituencies.parquet",
    "LGD_Parliament_Constituencies.parquet": f"{RS}/constituencies/LGD_Parliament_Constituencies.parquet",
    "Datagov_Pincode_Boundaries.parquet": f"{RS}/postal/Datagov_Pincode_Boundaries.parquet",
    "ne_countries_ind.geojson": f"{NE}/ne_10m_admin_0_countries_ind.geojson",
    "ne_admin1.geojson": f"{NE}/ne_10m_admin_1_states_provinces.geojson",
    "bhuvan_villages.geojsonl.7z": f"{RS}/villages/bhuvan_villages.geojsonl.7z",
    "SOI_villages.geojsonl.7z": f"{RS}/villages/SOI_villages.geojsonl.7z",
    "Bhuvan_JK_Villages.geojsonl.7z": f"{RS}/villages/Bhuvan_JK_Villages.geojsonl.7z",
    "cgaz_adm2.geojson": "https://media.githubusercontent.com/media/wmgeolab/geoBoundaries/main/releaseData/CGAZ/geoBoundariesCGAZ_ADM2.geojson",
    "ne_railroads.geojson": f"{NE}/ne_10m_railroads.geojson",
    "ourairports_airports.csv": "https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv",
    "ourairports_runways.csv": "https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/runways.csv",
    "geonames_postal.zip": "https://download.geonames.org/export/zip/allCountries.zip",
}
WARDS = "https://raw.githubusercontent.com/datameet/Municipal_Spatial_Data/master"
OLD = "Ward map as published by DataMeet; the city may have redrawn its wards since"
CITY_WARDS = [  # city, file, name column, number column, note. Licences: CC BY-SA 2.5 IN or CC BY 4.0 (docs/DATA_SOURCES.md)
    ("Bengaluru (BBMP, 243 wards)", "Bangalore/BBMP.geojson", "KGISWardName", "KGISWardNo", ""),
    ("Ahmedabad", "Ahmedabad/Wards.geojson", "Name", None, OLD),
    ("Bhopal", "Bhopal/Bhopal_wards.geojson", "Name", "Ward_Number", OLD),
    ("Bodh Gaya", "Bodh_Gaya/Bodh_Gaya_Wards.geojson", None, "Ward_No", OLD),
    ("Chandigarh", "Chandigarh/Chandigarh_Wards.geojson", None, "Ward_name", OLD),
    ("Chennai", "Chennai/Wards.geojson", "Zone_Name", "Ward_No", OLD),
    ("Coimbatore", "Coimbatore/Cbe2011Wards.geojson", None, "2011WardNumbers", "Wards of 2011; the city may have redrawn them since"),
    ("Delhi", "Delhi/Delhi_Wards.geojson", "Ward_Name", "Ward_No", "Wards before the 2022 redrawing (MCD now has 250)"),
    ("Faridabad", "Faridabad/Faridabad_Wards.geojson", None, "Ward_No", OLD),
    ("Hyderabad (GHMC)", "Hyderabad/ghmc-wards.geojson", "name", None, "Wards as mapped in OpenStreetMap in 2018"),
    ("Jaipur", "Jaipur/Jaipur_Wards.geojson", "ZONE_NAME", "WARD_NO", OLD),
    ("Kanpur", "Kanpur/Kanpur_wards.geojson", "Ward Name", "Ward No", OLD),
    ("Katihar", "Katihar/Katihar_Wards.geojson", None, "Ward_No", OLD),
    ("Kishangarh", "Kishangarh/Kishangarh_Wards.geojson", None, "Ward_No", OLD),
    ("Kochi", "Kochi/KCH_wards.geojson", "Ward_Name", "Ward_No", "Wards of 2022; the city may have redrawn them since"),
    ("Kolkata", "Kolkata/kolkata.geojson", None, "WARD", OLD),
    ("Lucknow", "Lucknow/Lucknow_ward_boundary.geojson", "Ward Name", "Ward Num", OLD),
    ("Mumbai (BMC administrative ward)", "Mumbai/BMC_Wards.geojson", "name", None, "BMC's 24 administrative wards, not the electoral wards"),
    ("Pimpri-Chinchwad", "PCMC/pcmc-electoral-wards.geojson", None, "wardnum", OLD),
    ("Pune", "Pune/pune-electoral-wards_2022.geojson", "Name2", "wardnum", "Electoral wards of 2022; the city may have redrawn them since"),
    ("Purnia", "Purnia/Purnia_Wards.geojson", None, "Ward_No", OLD),
    ("Vadodara", "Vadodara/vardodara_wards.geojson", "ward_name", "ward_no", OLD),
    ("Vijayawada", "Vijayawada/Vijayawada_Wards.geojson", None, "WARD_NO", OLD),
]
ZIPS = "https://raw.githubusercontent.com/OpenDataDE/State-zip-code-GeoJSON/master"   # US Census 2010 ZCTAs, public domain
US_STATES = ("al_alabama ak_alaska az_arizona ar_arkansas ca_california co_colorado ct_connecticut de_delaware "
             "dc_district_of_columbia fl_florida ga_georgia hi_hawaii id_idaho il_illinois in_indiana ia_iowa ks_kansas ky_kentucky "
             "la_louisiana me_maine md_maryland ma_massachusetts mi_michigan mn_minnesota ms_mississippi mo_missouri mt_montana "
             "ne_nebraska nv_nevada nh_new_hampshire nj_new_jersey nm_new_mexico ny_new_york nc_north_carolina nd_north_dakota "
             "oh_ohio ok_oklahoma or_oregon pa_pennsylvania ri_rhode_island sc_south_carolina sd_south_dakota tn_tennessee "
             "tx_texas ut_utah vt_vermont va_virginia wa_washington wv_west_virginia wi_wisconsin wy_wyoming").split()
# Overture Maps (bulk copies of OpenStreetMap among others): railway and metro stations from its base theme
OVERTURE = "https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com"
BIG_STATION = re.compile(r"\b(?:junction|jn|jct|central|terminus|terminal|cantonment|cantt|hauptbahnhof|hbf|centraal|centrale|termini|gare)\b", re.I)
POLICE = {  # state -> (release asset, police-station name column); polygons published by state GIS portals
    "Karnataka": ("KGISMAPS_KN_Police_Station_Boundaries", "PS_BOUNDName"),
    "Tamil Nadu": ("TNGIS_TN_Police_Station_Boundaries", "police_station_name"),
    "Telangana": ("TRACGIS_TG_Police_Station_Boundaries", "PS_Name"),
    "Andhra Pradesh": ("APSAC_Police_station_boundaries", "police_station_name"),
    "Bihar": ("Bhugoal_BH_Police_Thana_Boundaries", "PS_NAME"),
    "Delhi": ("GSDL_DL_Police_Station_Boundaries", "POL_STN_NM"),
    "Rajasthan": ("Rajdharaa_RJ_Police_Thana_Boundary", "NAME"),
}
# Marine Regions Maritime Boundaries v12 (Flanders Marine Institute, CC BY 4.0), read from its WFS
MR_WFS = "https://geo.vliz.be/geoserver/MarineRegions/wfs?service=WFS&version=1.0.0&request=GetFeature&outputFormat=application/json"
SEA_ZONES = [  # (WFS layer, rank: most specific first, zone, name, what it means). Wording follows UNCLOS.
    # Simplification per zone is in SEA_SIMPLIFY: the EEZ's coastal edge always lies under the 12 nm band, so it can be coarse.
    ("eez_internal_waters", 0, "internal", "Internal waters of {c}", "Inside the baselines (bays, gulfs, ports): under the country's full sovereignty, like land"),
    ("eez_archipelagic_waters", 0, "archipelagic", "Archipelagic waters of {c}", "Inside the archipelago's baselines: the country's sovereign waters, where ships of all countries may pass"),
    ("eez_12nm", 1, "territorial", "Territorial sea of {c}", "Sovereign waters, normally up to 12 nautical miles (22 km) from the baseline"),
    ("eez_24nm", 2, "contiguous", "Contiguous zone of {c}", "Normally 12 to 24 nautical miles out: the country can enforce its customs, tax, immigration and health laws"),
    ("eez", 3, "eez", "Exclusive Economic Zone of {c}", "Up to 200 nautical miles (370 km): the country's rights to fish, oil, gas and the seabed"),
    ("high_seas", 4, "high", "High seas", "Beyond every country's 200-nautical-mile zone: open to all countries"),
]
SEA_SIMPLIFY = {"eez_internal_waters": 0.001, "eez_archipelagic_waters": 0.001, "eez_12nm": 0.001, "eez_24nm": 0.002,
                "eez": 0.004, "high_seas": 0.004}   # degrees: ~110 m along coasts, ~450 m for the 200 nm zones
EXTRA = {}  # layer id -> {tile layer name: GeoDataFrame}: more layers written into the same .pmtiles file
REPORT = {"started": datetime.now(timezone.utc).isoformat(timespec="seconds"), "layers": {}, "warnings": []}


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def warn(msg):
    log("WARNING:", msg)
    REPORT["warnings"].append(msg)


# ---------------------------------------------------------------- download
def fetch(name: str, url: str | None = None) -> Path:
    dest = RAW / name
    if dest.exists() and dest.stat().st_size > 0:
        return dest
    RAW.mkdir(parents=True, exist_ok=True)
    url = url or URLS[name]
    log("download", url)
    tmp = dest.with_suffix(dest.suffix + ".part")
    # --compressed: the Marine Regions WFS sends gzip if asked; --speed-*: give up on a stalled server instead of hanging the job
    subprocess.run(["curl", "-fsSL", "--compressed", "--retry", "6", "--retry-all-errors", "--retry-delay", "10", "--speed-limit", "1000", "--speed-time", "300",
                    "-o", str(tmp), url], check=True)
    if dest.suffix in (".geojson", ".json"):   # Marine Regions' GeoServer reports errors as XML with HTTP 200
        head = tmp.read_bytes()[:400].lstrip()
        if not head.startswith(b"{"):
            tmp.unlink()
            raise RuntimeError(f"not GeoJSON from {url[:120]}: {head[:200]!r}")
    tmp.replace(dest)
    return dest


def extract_7z(path: Path) -> Path:
    out = path.parent / (path.name.replace(".7z", "") + ".d")
    if not out.exists():
        out.mkdir()
        if shutil.which("7z"):
            subprocess.run(["7z", "x", "-y", f"-o{out}", str(path)], check=True, stdout=subprocess.DEVNULL)
        else:
            import py7zr
            with py7zr.SevenZipFile(path) as z:
                z.extractall(out)
    files = [p for p in out.rglob("*") if p.is_file()]
    return files[0]


# ---------------------------------------------------------------- helpers
def tidy(s) -> str:
    """Trim, and Title-case names that arrive in ALL CAPS ('KOLAR GOLD FIELD' -> 'Kolar Gold Field')."""
    if s is None or (isinstance(s, float) and pd.isna(s)):
        return ""
    s = re.sub(r"\s+", " ", str(s)).strip()
    if s and s.upper() == s and re.search(r"[A-Z]", s):
        s = s.title().replace("'S ", "'s ").replace(" And ", " and ").replace(" Of ", " of ")
    return s


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s.lower())
    return "".join(ch for ch in s if ch.isalnum())


def shard_key(name: str) -> str:
    """Which search file a name is in: its first 3 letters or digits, or 2 in other scripts (as shardKey() in web/app.js).
    Vowel signs don't count: norm() drops them."""
    n = norm(name)
    return n[:3] if n[:1].isdecimal() or unicodedata.name(n[:1] or " ", "").startswith("LATIN") else n[:2]


def polygonal(g):
    """Keep only the polygon parts of a geometry (make_valid can leave lines/points behind)."""
    if g is None or g.is_empty:
        return None
    if g.geom_type in ("Polygon", "MultiPolygon"):
        return g
    parts = [p for p in shapely.get_parts(g) if p.geom_type in ("Polygon", "MultiPolygon")]
    return shapely.union_all(parts) if parts else None


def clean(gdf: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    if gdf.crs is None or gdf.crs.to_string() in ("OGC:CRS84", "EPSG:4326"):
        gdf = gdf.set_crs("EPSG:4326", allow_override=True)  # same lon/lat axes; skip a costly no-op transform
    else:
        gdf = gdf.to_crs("EPSG:4326")
    gdf = gdf[gdf.geometry.notna() & ~gdf.geometry.is_empty].copy()
    bad = ~gdf.geometry.is_valid
    if bad.any():
        gdf.loc[bad, "geometry"] = gdf.loc[bad, "geometry"].make_valid()
    gdf["geometry"] = [polygonal(g) for g in gdf.geometry]
    return gdf[gdf.geometry.notna()].reset_index(drop=True)


_INDIA = None


def india():
    """India outline = union of Survey of India state polygons (so it matches the state borders exactly)."""
    global _INDIA
    if _INDIA is None:
        st = clean(gpd.read_parquet(fetch("SOI_States.parquet")))
        _INDIA = shapely.union_all(st.geometry.buffer(0).values)
        shapely.prepare(_INDIA)
    return _INDIA


def cut_out_india(gdf: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    """Remove any part of a non-Indian polygon that falls inside India's official outline."""
    ind = india()
    near = gdf.geometry.intersects(ind)

    def cut(g):
        g = polygonal(g.difference(ind))
        if g is None:
            return None
        keep = [p for p in shapely.get_parts(g) if p.area > 2e-5]  # drop slivers left along the border
        return shapely.union_all(keep) if keep else None
    gdf.loc[near, "geometry"] = [cut(g) for g in gdf.loc[near, "geometry"]]
    return gdf[gdf.geometry.notna() & ~gdf.geometry.is_empty].copy()


# ---------------------------------------------------------------- layers
def build_country(args):
    ne = clean(gpd.read_file(fetch("ne_countries_ind.geojson")))
    ne = ne[ne["ADM0_A3"] != "IND"]
    ne = cut_out_india(ne)
    iso2 = (ne["ISO_A2_EH"] if "ISO_A2_EH" in ne else ne["ISO_A2"]).fillna("").astype(str).replace("-99", "")
    world = gpd.GeoDataFrame({"name": ne["NAME"].map(tidy), "iso": ne["ADM0_A3"], "iso2": iso2}, geometry=ne.geometry, crs=4326)
    ind = gpd.GeoDataFrame({"name": ["India"], "iso": ["IND"], "iso2": ["IN"]}, geometry=[india()], crs=4326)
    return pd.concat([ind, world], ignore_index=True)


def build_state(args):
    a1 = clean(gpd.read_file(fetch("ne_admin1.geojson")))
    a1 = a1[a1["adm0_a3"] != "IND"]
    a1 = cut_out_india(a1)
    nm = a1["name_en"].where(a1["name_en"].notna() & (a1["name_en"] != ""), a1["name"])
    world = gpd.GeoDataFrame({"name": nm.map(tidy), "country": a1["admin"].map(tidy), "code": a1["iso_3166_2"].fillna("")},
                             geometry=a1.geometry, crs=4326)
    st = clean(gpd.read_parquet(fetch("SOI_States.parquet")))
    names = st["STATE_C"].map(tidy).str.replace(r"^Disputed", "Disputed area", regex=True)
    ind = gpd.GeoDataFrame({"name": names, "country": "India", "code": st["State_LGD"].astype(str)}, geometry=st.geometry, crs=4326)
    ind["local"] = local_names(ind, "state")
    return pd.concat([ind, world], ignore_index=True)


def build_district(args):
    """Districts: India from LGD; other countries from geoBoundaries CGAZ (second-level divisions: county, district, ...)."""
    d = clean(gpd.read_parquet(fetch("LGD_Districts.parquet"), columns=["dtname", "stname", "dist_lgd", "geometry"]))
    ind = gpd.GeoDataFrame({"name": d.dtname.map(tidy), "state": d.stname.map(tidy), "code": d.dist_lgd.fillna(0).astype(int),
                            "_minzoom": LAYERS["district"]["tiles"][0], "_rank": 0, "_part": "in"}, geometry=d.geometry, crs=4326)
    world = world_districts(args)   # if this fails the build stops and the live site stays as it is, rather than losing 48,000 districts
    ind["local"] = local_names(ind, "district")
    return pd.concat([ind, world], ignore_index=True)


def hash_code(key: str) -> int:
    """A feature id that survives rebuilds, for data without an official code (official codes are below 10,000,000)."""
    return 10_000_000 + zlib.crc32(key.encode()) % 1_900_000_000


def world_districts(args) -> gpd.GeoDataFrame:
    w = gpd.read_file(fetch("cgaz_adm2.geojson"), engine="pyogrio")
    w = w[(w.shapeType == "ADM2") & (w.shapeGroup != "IND") & w.shapeName.notna()].copy()   # ADM0/ADM1 rows fill countries without a second level
    w["geometry"] = shapely.simplify(w.geometry.values, 0.0005, preserve_topology=True)
    w = cut_out_india(clean(w))
    names = build_country(args)
    iso = dict(zip(names["iso"], names["name"]))
    iso["SSD"] = iso.get("SDS", "South Sudan")   # Natural Earth's own code
    iso.setdefault("XKX", "Kosovo")              # not in Natural Earth's India edition; geoBoundaries' name
    key = w.shapeGroup + "|" + w.shapeID.astype(str)
    out = gpd.GeoDataFrame({"name": w.shapeName.map(tidy), "country": w.shapeGroup.map(iso).fillna(w.shapeGroup),
                            # ids that survive a rebuild: LGD district codes are below 10,000
                            "code": [hash_code(k) for k in key],
                            "_minzoom": 5, "_rank": 1, "_part": "world"}, geometry=w.geometry.values, crs=4326)
    REPORT.setdefault("notes", {})["world districts"] = {"features": len(out), "countries": int(w.shapeGroup.nunique())}
    return out


def build_taluk(args):
    t = clean(gpd.read_parquet(fetch("LGD_Subdistricts.parquet"), columns=["sdtname", "dtname", "stname", "subdt_lgd", "geometry"]))
    out = gpd.GeoDataFrame({"name": t.sdtname.map(tidy), "district": t.dtname.map(tidy), "state": t.stname.map(tidy),
                            "code": t.subdt_lgd.fillna(0).astype(int)}, geometry=t.geometry, crs=4326)
    out["local"] = local_names(out, "taluk")
    return out


def village_part(state: pd.Series) -> pd.Series:
    part_of = {st: part for part, states in LAYERS["village"].get("parts", {}).items() for st in states}
    return state.str.upper().map(part_of).fillna("other")


def geojsonl(path: Path, keep=None) -> gpd.GeoDataFrame:
    """Read line-delimited GeoJSON, only the lines that contain one of `keep` (these files are several GB unpacked)."""
    props, geoms = [], []
    with open(path) as f:
        for line in f:
            if keep and not any(k in line[:800] for k in keep):
                continue
            j = json.loads(line)
            if j.get("geometry"):
                props.append(j["properties"])
                geoms.append(json.dumps(j["geometry"]))
    return gpd.GeoDataFrame(props, geometry=shapely.from_geojson(geoms), crs=4326)


GAP_STATES = ["Himachal Pradesh", "Meghalaya", "Manipur", "Mizoram", "Sikkim", "Nagaland"]   # not in the LGD village file


def gap_villages(args) -> gpd.GeoDataFrame:
    """Villages for the states the LGD file lacks: ISRO Bhuvan, and the Survey of India for Himachal Pradesh and Sikkim
    where Bhuvan has none. Meghalaya, Manipur and Nagaland are covered only in part, Arunachal Pradesh not at all."""
    parts = []
    want = [g for g in GAP_STATES if args.villages.upper() == "ALL" or g.upper() in args.villages.upper()]
    if want:
        g = clean(geojsonl(extract_7z(fetch("bhuvan_villages.geojsonl.7z")), keep=[f'"{x}"' for x in want]))
        g = g[g.s_name.isin(want)]
        parts.append(gpd.GeoDataFrame({"name": g.v_name.fillna("").str.replace(r"\s*\(\d+\)\s*$", "", regex=True).map(tidy), "gp": g.gp_name.map(tidy),
                                       "block": g.b_name.map(tidy), "code": pd.to_numeric(g.v_code, errors="coerce").fillna(0).astype(int),
                                       "gpc": pd.to_numeric(g.gp_code, errors="coerce").fillna(0).astype(int)}, geometry=g.geometry.values, crs=4326))
    soi = [g for g in ("Himachal Pradesh", "Sikkim") if g in want]
    if soi:
        s = clean(geojsonl(extract_7z(fetch("SOI_villages.geojsonl.7z")), keep=[f'"{x}"' for x in soi]))
        s = s[s.STATE.isin(soi)]
        have = shapely.STRtree(parts[0].geometry.values)
        area = shapely.area(s.geometry.values)
        done = np.zeros(len(s))
        a, b = have.query(s.geometry.values, predicate="intersects")
        np.add.at(done, a, shapely.area(shapely.intersection(shapely.make_valid(s.geometry.values[a]), parts[0].geometry.values[b])))
        s = s[done < 0.5 * area]   # keep Bhuvan's finer villages where they exist
        parts.append(gpd.GeoDataFrame({"name": s.VILLAGE_C.map(tidy), "gp": "", "block": "", "gpc": 0,
                                       "code": pd.to_numeric(s.get("Vill_LGD", pd.Series(0, index=s.index)), errors="coerce").fillna(0).astype(int)},
                                      geometry=s.geometry.values, crs=4326))
    if args.villages.upper() == "ALL" or "JAMMU" in args.villages.upper():
        j = clean(geojsonl(extract_7z(fetch("Bhuvan_JK_Villages.geojsonl.7z"))))
        parts.append(gpd.GeoDataFrame({"name": j.NAME.map(tidy), "gp": "", "block": "", "code": 0, "gpc": 0}, geometry=j.geometry.values, crs=4326))
    if not parts:
        return gpd.GeoDataFrame()
    v = pd.concat(parts, ignore_index=True)
    # taluk, district and state from the taluk layer, so every layer uses the same names
    t = gpd.read_parquet(fetch("LGD_Subdistricts.parquet"), columns=["sdtname", "dtname", "stname", "geometry"]).set_crs(4326, allow_override=True)
    pts = gpd.GeoDataFrame(geometry=v.geometry.representative_point(), crs=4326)
    j = gpd.sjoin(pts, t, how="left", predicate="within")
    j = j[~j.index.duplicated()]
    for col, src in (("taluk", "sdtname"), ("district", "dtname"), ("state", "stname")):
        v[col] = j[src].map(tidy)
    v = v[(v["state"] != "") & (v["name"] != "")].reset_index(drop=True)
    v["_part"] = village_part(v["state"])
    v["alt"] = ""
    REPORT.setdefault("notes", {})["villages from Bhuvan and Survey of India"] = v["state"].value_counts().to_dict()
    return v


def build_village(args):
    cols = ["vilname11", "vilnam_soi", "sdtname", "dtname", "stname", "gp_name", "gp_code", "block_name", "vil_lgd", "geometry"]
    filt = None if args.villages.upper() == "ALL" else [("stname", "in", [s.strip().upper() for s in args.villages.split(",")])]
    v = clean(gpd.read_parquet(fetch("LGD_Villages.parquet"), columns=cols, filters=filt))
    name = v.vilname11.map(tidy)
    soi = v.vilnam_soi.map(tidy)
    name = name.where(name != "", soi)
    alt = soi.where([norm(a) != norm(b) for a, b in zip(soi, name)], "")
    out = gpd.GeoDataFrame({"name": name, "alt": alt, "taluk": v.sdtname.map(tidy), "district": v.dtname.map(tidy),
                            "state": v.stname.map(tidy), "gp": v.gp_name.map(tidy), "block": v.block_name.map(tidy),
                            "code": v.vil_lgd.fillna(0).astype(int), "gpc": pd.to_numeric(v.gp_code, errors="coerce").fillna(0).astype(int),
                            "_part": village_part(v.stname)}, geometry=v.geometry, crs=4326)
    try:
        gap = gap_villages(args)
        if len(gap):
            gap.loc[gap["code"].isin(set(out["code"])), "code"] = 0   # a shared code would cost the LGD village its stable link
            out = pd.concat([out, gap[list(out.columns)]], ignore_index=True)
    except Exception as e:
        warn(f"villages from Bhuvan / Survey of India: {type(e).__name__}: {e}")
    out["local"] = local_names(out, "village")
    if not BUILT.get("no_panchayat"):
        BUILT["village"] = out
    return out.drop(columns="gpc")


def build_panchayat(args):
    """Gram panchayats: the villages of each, merged (LGD gives every village its panchayat's code)."""
    v = BUILT.pop("village", None)
    if v is None:
        build_village(args)
        v = BUILT.pop("village")
    v = v[(v["gpc"] > 0) & (v["gp"] != "")]

    def merge(g):
        try:
            return shapely.coverage_union_all(g.values)
        except shapely.errors.GEOSException:   # neighbours that overlap
            return shapely.union_all(g.values)
    g = v.groupby(["state", "gpc"]).agg(name=("gp", "first"), taluk=("taluk", "first"), district=("district", "first"),
                                        _part=("_part", "first"), geometry=("geometry", merge)).reset_index()
    g["geometry"] = [polygonal(x) for x in shapely.make_valid(g["geometry"].values)]
    g = g[g["geometry"].notna()].rename(columns={"gpc": "code"}).reset_index(drop=True)
    return gpd.GeoDataFrame(g[["name", "taluk", "district", "state", "code", "_part", "geometry"]], geometry="geometry", crs=4326)


def build_ac(args):
    a = clean(gpd.read_parquet(fetch("LGD_Assembly_Constituencies.parquet"),
                               columns=["st_name", "dist_name", "ac_no", "ac_name", "pc_name", "status", "AC_ID", "geometry"]))
    a = a[a.ac_no.fillna(0) > 0]
    a = clean(a.dissolve(by="AC_ID", aggfunc="first", as_index=False))  # some constituencies come in several pieces
    note = a.status.fillna("").str.strip().map(lambda s: "Pre-delimitation boundary" if s else "")
    return gpd.GeoDataFrame({"name": [f"{tidy(n)} ({int(no)})" if pd.notna(no) else tidy(n) for n, no in zip(a.ac_name, a.ac_no)],
                             "state": a.st_name.map(tidy), "district": a.dist_name.map(tidy), "pc": a.pc_name.map(tidy),
                             "note": note, "code": a.AC_ID.fillna("").astype(str)}, geometry=a.geometry, crs=4326)


def build_pc(args):
    p = clean(gpd.read_parquet(fetch("LGD_Parliament_Constituencies.parquet"), columns=["st_name", "pc_no", "pc_name", "status", "geometry"]))
    p = clean(p.dissolve(by=["st_name", "pc_no"], aggfunc="first", as_index=False))
    note = p.status.fillna("").str.strip().map(lambda s: "Pre-delimitation boundary" if s else "")
    return gpd.GeoDataFrame({"name": [f"{tidy(n)} ({int(no)})" if pd.notna(no) else tidy(n) for n, no in zip(p.pc_name, p.pc_no)],
                             "state": p.st_name.map(tidy), "note": note}, geometry=p.geometry, crs=4326)


def build_pin(args):
    p = clean(gpd.read_parquet(fetch("Datagov_Pincode_Boundaries.parquet"),
                               columns=["Pincode", "Office_Name", "Division", "Circle", "geometry"]))
    return gpd.GeoDataFrame({"name": p.Pincode.astype(str).str.strip(), "office": p.Office_Name.map(tidy),
                             "division": p.Division.map(tidy), "circle": p.Circle.map(tidy)}, geometry=p.geometry, crs=4326)


def ward_label(name: str, no: str) -> str:
    no = re.sub(r"\.0$", "", str(no or "").strip())
    no = "" if no.lower() in ("nan", "none") else no
    return f"{name} ({no})" if name and no else name or (f"Ward {no}" if no else "")


def build_ward(args):
    parts = []
    for city, path, ncol, kcol, note in CITY_WARDS:
        try:
            f = fetch("ward_" + path.replace("/", "_"), f"{WARDS}/{path}")
            w = clean(gpd.read_file(f, engine="pyogrio", on_invalid="ignore"))
            if np.abs(w.total_bounds).max() > 360:   # Kanpur's file is in Web Mercator metres without saying so
                w = w.set_crs(3857, allow_override=True).to_crs(4326)
            blank = pd.Series("", index=w.index)
            names, nos = w[ncol].map(tidy) if ncol else blank, w[kcol].astype(str) if kcol else blank
            labels = [ward_label(n, k) for n, k in zip(names, nos)]
            code = w["LGD_WardCode"].fillna(0).astype(int) if "LGD_WardCode" in w else [hash_code(f"{city}|{x}") for x in labels]
            parts.append(gpd.GeoDataFrame({"name": labels, "city": city, "note": note, "code": code},
                                          geometry=shapely.force_2d(w.geometry.values), crs=4326))
        except Exception as e:   # one city's file failing must not drop the others
            warn(f"wards {city}: {type(e).__name__}: {e}")
    if not parts:
        raise RuntimeError("no ward data")
    out = pd.concat(parts, ignore_index=True)
    REPORT.setdefault("notes", {})["wards"] = out["city"].value_counts().to_dict()
    return out


def build_zip(args):
    """ZIP code areas in the USA: Census ZIP Code Tabulation Areas of 2010 (public domain)."""
    parts = []
    for st in US_STATES:
        try:
            z = gpd.read_file(fetch(f"zcta_{st}.geojson", f"{ZIPS}/{st}_zip_codes_geo.min.json"), columns=["ZCTA5CE10"], engine="pyogrio")
            z["geometry"] = shapely.simplify(z.geometry.values, 0.0003, preserve_topology=True)
            parts.append(gpd.GeoDataFrame({"name": z.ZCTA5CE10.astype(str), "state": st[3:].replace("_", " ").title().replace(" Of ", " of ")},
                                          geometry=z.geometry.values, crs=4326))
        except Exception as e:
            warn(f"zip {st}: {type(e).__name__}: {e}")
    z = clean(pd.concat(parts, ignore_index=True))
    twice = z["name"].duplicated(keep=False)   # areas that cross a state line come in one piece per state
    if twice.any():
        z = pd.concat([z[~twice], z[twice].dissolve(by="name", aggfunc="first", as_index=False)], ignore_index=True)
    z["country"] = "United States of America"
    z["code"] = z["name"].astype(int)
    return z[["name", "state", "country", "code", "geometry"]]


def mr_url(layer: str, fields: list) -> str:
    return f"{MR_WFS}&typeName=MarineRegions:{layer}&propertyName={','.join(fields + ['the_geom'])}"


def line_style(t: str) -> str:
    """Group Marine Regions line types into the few styles the app draws."""
    t = (t or "").lower()
    if "baseline" in t:
        return "baseline"
    if "200" in t or t.endswith(" nm"):   # "200 NM", "12 NM" limits
        return "limit"
    if "unsettled" in t:
        return "unsettled"
    if "joint" in t:
        return "joint"
    if "treaty" in t or "court" in t or "agreed" in t:
        return "agreed"
    return "median"  # median lines, unilateral claims, connection lines


def build_sea(args):
    """Sea zones (polygons, for "whose waters is this?") plus maritime boundary lines (drawn on the map).
    Zones overlap on purpose: the territorial sea lies inside the EEZ. 'rank' tells the app which is most specific."""
    zones = []
    for layer, rank, zone, pattern, note in SEA_ZONES:
        fields = (["mrgid", "name"] if layer == "high_seas" else
                  ["mrgid", "geoname", "pol_type", "territory1", "sovereign1"] + (["sovereign2", "sovereign3"] if layer == "eez" else []))
        try:
            z = clean(gpd.read_file(fetch(f"mr_{layer}.geojson", mr_url(layer, fields)), engine="pyogrio"))
        except Exception as e:
            if layer == "eez":  # without the EEZs, most of the sea would look unclaimed: better no sea layer at all
                raise
            warn(f"sea {layer}: {type(e).__name__}: {e}")
            continue
        # along the coast the land layers sit on top, and taps on land skip sea zones
        z["geometry"] = shapely.simplify(z.geometry.values, SEA_SIMPLIFY[layer], preserve_topology=True)
        z = clean(z)
        if layer == "high_seas":
            zones.append(gpd.GeoDataFrame({"name": pattern, "alt": "", "zone": zone, "rank": rank, "country": "", "note": note,
                                           "code": pd.to_numeric(z.mrgid, errors="coerce").fillna(0).astype(int)}, geometry=z.geometry, crs=4326))
            log(f"sea {layer}: {len(z)} polygons")
            continue
        sov, ter = z.sovereign1.map(tidy), z.territory1.map(tidy)
        where = [f"{s} ({t})" if t and t != s else s for s, t in zip(sov, ter)]
        name, notes, country = [pattern.format(c=w) for w in where], [note] * len(z), list(sov)
        alt = [f"{w} territorial sea" for w in where] if zone == "territorial" else [""] * len(z)
        if zone == "eez":
            for i, kind in enumerate(z.pol_type.fillna("200NM")):
                if kind == "200NM":
                    alt[i] = f"{where[i]} EEZ"
                    continue
                name[i] = tidy(z.geoname.iloc[i])
                notes[i] = "Claimed by more than one country" if "claim" in kind.lower() else "Shared by agreement between countries"
                country[i] = " / ".join(x for x in (z.sovereign1.iloc[i], z.sovereign2.iloc[i], z.sovereign3.iloc[i]) if isinstance(x, str) and x)
        zones.append(gpd.GeoDataFrame({"name": name, "alt": alt, "zone": zone, "rank": rank, "country": country, "note": notes,
                                       "code": pd.to_numeric(z.mrgid, errors="coerce").fillna(0).astype(int)}, geometry=z.geometry, crs=4326))
        log(f"sea {layer}: {len(z)} zones")
    if not zones:
        raise RuntimeError("no Marine Regions data")
    sea = pd.concat(zones, ignore_index=True)
    foreign = sea["country"] != "India"  # other countries' waters never cover land inside India's official outline
    sea = pd.concat([sea[~foreign], cut_out_india(sea[foreign].copy())], ignore_index=True)
    sea["_nolabel"] = sea["rank"] != 3   # label only the EEZs; the 12/24 nm bands would repeat along every coast
    REPORT.setdefault("notes", {})["sea zones"] = sea["zone"].value_counts().to_dict()

    try:
        ln = gpd.read_file(fetch("mr_eez_boundaries.geojson", mr_url("eez_boundaries", ["line_name", "line_type", "doc_date"])), engine="pyogrio")
        ln = ln.set_crs("EPSG:4326", allow_override=True)
        ln = ln[ln.geometry.notna() & ~ln.geometry.is_empty]
        kind = ln.line_type.fillna("")
        ln, kind = ln[~kind.str.contains("normal baseline", case=False)], kind[~kind.str.contains("normal baseline", case=False)]
        style = kind.map(line_style)
        year = pd.to_datetime(ln.doc_date.astype(str).str.slice(0, 10), errors="coerce").dt.year
        agreed = style == "agreed"
        label = ~kind.str.contains("connection", case=False) & (style != "baseline")
        lines = gpd.GeoDataFrame({"name": ln.line_name.map(tidy).where(label, ""), "type": kind, "style": style,
                                  "year": year.where(agreed).fillna(0).astype(int).astype(str).replace("0", "")},
                                 geometry=shapely.simplify(ln.geometry.values, 0.0003), crs=4326)
        ind = india()  # no maritime line may be drawn across land inside India's official outline (e.g. at Sir Creek)
        near = lines.geometry.intersects(ind)
        lines.loc[near, "geometry"] = lines.loc[near, "geometry"].difference(ind)
        lines = lines[lines.geometry.notna() & ~lines.geometry.is_empty & lines.geom_type.isin(["LineString", "MultiLineString"])]
        EXTRA["sea"] = {"sea_lines": lines}
        REPORT["notes"]["sea line types"] = kind.value_counts().to_dict()
        log(f"sea lines: {len(lines)}")
    except Exception as e:
        warn(f"sea lines: {type(e).__name__}: {e}")
    return sea


def guess_name_col(df: pd.DataFrame) -> str:
    cols = [c for c in df.columns if c != "geometry" and pd.api.types.is_string_dtype(df[c])]
    def score(c):
        lc = c.lower()
        s = 0
        if any(k in lc for k in ("ps_", "psname", "station", "stn", "thana")): s += 20
        if "name" in lc or lc.endswith("_nm"): s += 5
        if any(k in lc for k in ("dist", "sub", "circle", "zone", "range", "div", "state", "code", "st_", "d_", "mandal", "village", "phone")): s -= 15
        return s
    return max(cols, key=score)


def build_police(args):
    wanted = list(POLICE) if args.police.upper() == "ALL" else [s.strip() for s in args.police.split(",")]
    parts = []
    for state in wanted:
        if state not in POLICE:
            warn(f"police: unknown state '{state}'")
            continue
        asset, col = POLICE[state]
        try:
            f = extract_7z(fetch(f"{asset}.geojsonl.7z", f"{RS}/police/{asset}.geojsonl.7z"))
            g = clean(gpd.read_file(f, engine="pyogrio"))
            if col not in g.columns:
                warn(f"police {state}: column '{col}' missing, guessing from {list(g.columns)}")
                col = guess_name_col(g)
            log(f"police {state}: {len(g)} features, name column '{col}'")
            REPORT.setdefault("police_name_columns", {})[state] = col
            parts.append(gpd.GeoDataFrame({"name": g[col].map(tidy), "state": state}, geometry=g.geometry, crs=4326))
        except Exception as e:  # one state's file failing must not stop the build
            warn(f"police {state}: {e}")
    if not parts:
        raise RuntimeError("no police data")
    return pd.concat(parts, ignore_index=True)


BUILT = {}   # small layers kept for later builders (country, district): places get their country / district from them


def admin_parents(pts: gpd.GeoDataFrame, args) -> pd.DataFrame:
    """Country for each point, plus district and state inside India (shown in search results and the sheet)."""
    country = BUILT.get("country")
    if country is None:
        country = BUILT["country"] = build_country(args)
    j = gpd.sjoin(pts[["geometry"]], country[["name", "geometry"]], how="left", predicate="within")
    out = pd.DataFrame({"country": j[~j.index.duplicated()]["name"].reindex(pts.index)}, index=pts.index)
    ind = out["country"] == "India"
    if ind.any():
        dist = BUILT.get("district")
        if dist is None:
            dist = BUILT["district"] = build_district(args)
        jd = gpd.sjoin(pts.loc[ind, ["geometry"]], dist[["name", "state", "geometry"]], how="left", predicate="within")
        jd = jd[~jd.index.duplicated()]
        out.loc[ind, "district"] = jd["name"]
        out.loc[ind, "state"] = jd["state"]
    return out.reindex(columns=["district", "state", "country"]).fillna("")


def overture(name: str, sql: str) -> pd.DataFrame:
    """Rows of the newest Overture Maps release. `sql` reads from {rel}, the release's folder; the result is kept as
    build/raw/overture_<name>_<release>.parquet. OVERTURE_RELEASE pins a release (offline tests:
    tests/make_places_sample.py writes those files)."""
    RAW.mkdir(parents=True, exist_ok=True)
    try:
        rel = os.environ.get("OVERTURE_RELEASE") or sorted(re.findall(r"<Prefix>release/([^/<]+)/</Prefix>",
              fetch("overture_releases.xml", f"{OVERTURE}/?list-type=2&prefix=release/&delimiter=/").read_text()))[-1]   # curl, with retries
    except Exception as e:
        cached = sorted(RAW.glob(f"overture_{name}_*.parquet"))
        if not cached:
            raise
        warn(f"Overture release list unavailable ({type(e).__name__}); using {cached[-1].name}")
        return pd.read_parquet(cached[-1])
    out = RAW / f"overture_{name}_{rel}.parquet"
    if not out.exists():
        import duckdb
        con = duckdb.connect()
        con.execute("INSTALL httpfs; LOAD httpfs; SET s3_region='us-west-2';")
        tmp = out.with_suffix(".part")
        con.execute(f"COPY ({sql.replace('{rel}', f's3://overturemaps-us-west-2/release/{rel}')}) TO '{tmp}' (FORMAT PARQUET)")
        tmp.replace(out)
    REPORT.setdefault("notes", {})["overture release"] = rel
    return pd.read_parquet(out)


def overture_stations() -> pd.DataFrame:
    """Railway, halt and metro stations worldwide: OpenStreetMap features as published by Overture Maps."""
    return overture("stations", """
        SELECT names.primary AS name, class, wikidata, to_json(source_tags) AS tags,
               (bbox.xmin + bbox.xmax) / 2 AS lon, (bbox.ymin + bbox.ymax) / 2 AS lat
        FROM read_parquet('{rel}/theme=base/type=infrastructure/*', hive_partitioning=1)
        WHERE subtype = 'transit' AND class IN ('railway_station', 'railway_halt', 'subway_station')""")


def build_hood(args):
    """Neighbourhoods and city districts worldwide: OpenStreetMap areas as published by Overture Maps (macrohood:
    a part of a city; neighborhood; the smaller microhoods are left out to keep the file small)."""
    a = overture("hoods", """
        WITH d AS (SELECT id, [x.name FOR x IN flatten(hierarchies) IF x.subtype = 'locality'] AS towns
                   FROM read_parquet('{rel}/theme=divisions/type=division/*', hive_partitioning=1)
                   WHERE subtype IN ('macrohood', 'neighborhood'))
        SELECT a.id, a.subtype, a.names.primary AS name, a.names.common['en'] AS en, d.towns[-1] AS city, a.geometry AS wkb
        FROM read_parquet('{rel}/theme=divisions/type=division_area/*', hive_partitioning=1) a LEFT JOIN d ON d.id = a.division_id
        WHERE a.subtype IN ('macrohood', 'neighborhood') AND a.names.primary IS NOT NULL""")
    g = gpd.GeoDataFrame(a.drop(columns="wkb"), geometry=shapely.from_wkb(a["wkb"].map(bytes).values), crs=4326)
    g["geometry"] = shapely.simplify(g.geometry.values, 0.0001, preserve_topology=True)
    g = clean(g)
    pts = gpd.GeoDataFrame(geometry=g.geometry.representative_point(), crs=4326)
    where = admin_parents(pts, args)
    size = shapely.area(g.geometry.values)   # square degrees; 0.002 is about 25 km² in the tropics
    z0, z1 = LAYERS["hood"]["tiles"]
    en = g["en"].fillna("").astype(str).str.strip()
    REPORT.setdefault("notes", {})["neighbourhoods"] = where["country"].value_counts().head(12).to_dict()
    return gpd.GeoDataFrame({"name": g["name"].map(tidy), "alt": en.where([norm(x) != norm(y) for x, y in zip(en, g["name"])], ""),
                             "city": g["city"].fillna("").astype(str), "state": where["state"], "country": where["country"],
                             "rank": (np.log2(np.maximum(size, 1e-12)) * 4 + 200).round().astype(int),   # by area: they nest, and the smaller one comes first
                             "code": [hash_code(x) for x in g["id"]], "_rank": 1, "_minzoom": np.where(size > 0.002, z0, z1)},
                            geometry=g.geometry.values, crs=4326)


# ---------------------------------------------------------------- names in the local language
STATE_LANGS = {"kn": "Karnataka", "ta": "Tamil Nadu|Puducherry", "te": "Andhra Pradesh|Telangana", "ml": "Kerala|Lakshadweep",
               "mr": "Maharashtra", "gu": "Gujarat|Dadra", "bn": "West Bengal|Tripura", "or": "Odisha", "pa": "Punjab", "as": "Assam",
               "kok": "Goa", "ne": "Sikkim", "ur": "Jammu",
               "hi": "Uttar Pradesh|Uttarakhand|Bihar|Jharkhand|Madhya Pradesh|Chhattisgarh|Rajasthan|Haryana|Himachal|Delhi|Chandigarh|Andaman"}
SCRIPT = {"hi": 0x900, "mr": 0x900, "kok": 0x900, "ne": 0x900, "bn": 0x980, "as": 0x980, "pa": 0xA00, "gu": 0xA80, "or": 0xB00,
          "ta": 0xB80, "te": 0xC00, "kn": 0xC80, "ml": 0xD00, "ur": 0x600}   # start of the language's Unicode block
UNIT_WORDS = ("ಜಿಲ್ಲೆ ತಾಲ್ಲೂಕು ತಾಲೂಕು जिला ज़िला ज़िला जनपद तहसील जिल्हा तालुका மாவட்டம் வட்டம் జిల్లా మండలం জেলা জিলা જિલ્લો જીલ્લો તાલુકો "
              "ਜ਼ਿਲ੍ਹਾ ਜ਼ਿਲ੍ਹਾ ਤਹਿਸੀਲ ଜିଲ୍ଲା ଜିଲ୍ଲାପାଳ ജില്ല താലൂക്ക് ضلع تحصیل")
UNIT_WORDS = {unicodedata.normalize("NFC", w) for w in UNIT_WORDS.split()}
# The Indic blocks share one layout, so a letter's place in its block gives its sound. Sounds that spellings mix up
# (voiced / unvoiced, s / sh / ch / j, b / v, m / n, l / zh) are one class; h, y and vowels count only at the start.
_SOUND = dict(enumerate("kkkkn" "ssssn" "ttttn" "ttttnn" "ppppn" "yrrlllpsssh", 0x15))
_SOUND.update({0x43: "r", 0x01: "n", 0x02: "n", 0x4E: "t", 0x58: "k", 0x59: "k", 0x5A: "k", 0x5B: "s", 0x5C: "r", 0x5D: "r", 0x5E: "p", 0x5F: "y"})
_EXTRA = {"ৰ": "r", "ৱ": "p", "ੰ": "n", "ൺ": "n", "ൻ": "n", "ർ": "r", "ൽ": "l", "ൾ": "l", "ൿ": "k"}
_LATIN = str.maketrans({**dict.fromkeys("kgqc", "k"), **dict.fromkeys("szj", "s"), **dict.fromkeys("td", "t"), **dict.fromkeys("nm", "n"),
                        **dict.fromkeys("pbfvw", "p"), "x": "ks", **dict.fromkeys("aeiou", "a")})


def nfc(s) -> str:   # one way of writing each letter (the Hindi za is one character or two)
    return unicodedata.normalize("NFC", str(s))


def sound(s: str) -> str:
    """A rough consonant skeleton that is the same for a name in Latin letters and in an Indian script:
    sound('Kolar') == sound('ಕೋಲಾರ') == 'klr'."""
    s = re.sub(r"\(.*?\)", "", str(s))
    if re.search(r"[a-zA-Z]", s):
        t = norm(s).replace("zh", "l").replace("ch", "s").replace("sh", "s").translate(_LATIN)
    else:
        t = "".join(_EXTRA.get(c) or ("a" if 0x05 <= (ord(c) - 0x900) % 0x80 <= 0x14 else _SOUND.get((ord(c) - 0x900) % 0x80, ""))
                    for c in s if 0x900 <= ord(c) < 0xD80)
    return re.sub(r"(.)\1+", r"\1", t[:1] + re.sub("[ahy]", "", t[1:]))


# Words that tell neighbours apart (Khurd / Budruk, Chikka / Dodda, old / new, upper / lower, north / south …):
# (axis, value, Latin spellings, spellings in Indian scripts). "Turbhe Bk." must not get the name of Turbhe Khurd.
QUALIFIERS = [
    ("size", "khurd", "khurd|kh|k h", "खुर्द|ಖುರ್ದ|খুর্দ|ਖੁਰਦ|ખુર્દ|ఖుర్ద్"),
    ("size", "budruk", "budruk|budrukh|bujurg|buzurg|buzrug|bk|b k", "बुद्रुक|बुद्रुख|बुजुर्ग|बुज़ुर्ग|ಬುದ್ರುಕ|ಬುದ್ರುಕ್|બુઝર્ગ|બુજર્ગ"),
    ("size", "kalan", "kalan", "कलां|कलाँ|कला|ਕਲਾਂ"),
    ("size", "small", "chikka|chik|chinna|china|chhota|chhoti|chota|choto|nana|nani", "ಚಿಕ್ಕ|ಚಿಕ್|చిన్న|చిన|சின்ன|छोटा|छोटी|ছোট|નાના|નાની"),
    ("size", "big", "dodda|dod|pedda|peda|periya|bada|badi|boro|mota|moti|hire", "ದೊಡ್ಡ|ಹಿರೇ|ಹಿರೆ|ಹಿರಿಯ|పెద్ద|పెద|பெரிய|बड़ा|बड़ी|বড়|મોટા|મોટી"),
    ("age", "old", "hale|old|purana|purani|juna|juni|patha|pazhaya", "ಹಳೆ|ಹಳೇ|ಹಲೆ|ಹಲೇ|पुराना|पुरानी|जुना|जुनी|পুরাতন|జూనా|పాత|பழைய|പഴയ|જુના|જૂના"),
    ("age", "new", "hosa|new|naya|nayi|nava|navi|kotha|pudu|pudhu|puthiya", "ಹೊಸ|नया|नयी|नई|नवा|नवी|নতুন|కొత్త|புது|புதிய|പുതിയ|નવા|નવી"),
    ("level", "upper", "upper|melina|melin|mel|mele|melu|uparla|upar|yeguva|eguva", "ಮೇಲಿನ|ಮೇಲ್|ಮೇಲು|மேல்|ఎగువ|ऊपर|ऊपरी|મેલ"),
    ("level", "lower", "lower|kelagina|kelgin|kelagin|kela|kil|keel|diguva", "ಕೆಳಗಿನ|ಕೆಳ|ಕೇಳಗಿನ|கீழ்|దిగువ|नीचे|निचला"),
    ("side", "north", "north|uttar|uttara|vadakku|vada|uttari", "उत्तर|उत्तरी|ಉತ್ತರ|ఉత్తర|উত্তর|வடக்கு|വടക്ക്|ଉତ୍ତର|ઉત્તર"),
    ("side", "south", "south|dakshin|dakshina|therku|then|dakkhin", "दक्षिण|दक्षिणी|ದಕ್ಷಿಣ|దక్షిణ|দক্ষিণ|தெற்கு|തെക്ക്|ଦକ୍ଷିଣ|દક્ષિણ"),
    ("side", "east", "east|purba|purva|poorva|purbi|kizhakku", "पूर्व|पूर्वी|ಪೂರ್ವ|తూర్పు|পূর্ব|கிழக்கு|കിഴക്ക്|ପୂର୍ବ|પૂર્વ"),
    ("side", "west", "west|paschim|paschima|pashchim|merku|pachhim", "पश्चिम|पश्चिमी|ಪಶ್ಚಿಮ|పడమర|పశ్చిమ|পশ্চিম|மேற்கு|പടിഞ്ഞാറ്|ପଶ୍ଚିମ|પશ્ચિમ"),
]
JOINED = {"small": "chikka|chinna", "big": "dodda|pedda|periya|hire", "old": "hale", "new": "hosa"}   # also written as one word


def qualifiers(name: str) -> tuple[dict, set]:
    """({axis: value} found anywhere, also joined to the front of the name; the values that stand as a word of their own)."""
    t = nfc(name).lower()
    words = " " + " ".join(re.split(r"[\s.()\-,]+", t)).strip() + " "
    found, alone = {}, set()
    for axis, value, latin, native in QUALIFIERS:
        native = nfc(native)
        if re.search(rf" (?:{latin}|{native}) ", words):
            found[axis] = value
            alone.add((axis, value))
        elif axis not in found and re.match(rf"(?:{JOINED.get(value, '$^')}|{native})", t):
            found[axis] = value
    return found, alone


def same_place(a: str, b: str) -> bool:
    """False when a qualifier says that two similar names are two places."""
    (fa, wa), (fb, wb) = qualifiers(a), qualifiers(b)
    return all(fb.get(x, v) == v for x, v in fa.items()) and all(fb.get(x) == v for x, v in wa) and all(fa.get(x) == v for x, v in wb)


def local_places() -> gpd.GeoDataFrame:
    """Places in India with their names by language: OpenStreetMap, as published by Overture Maps (cached in BUILT)."""
    if "local" not in BUILT:
        p = overture("names_in", """
            SELECT subtype, class, names.primary AS name, to_json(map_entries(names.common)) AS names,
                   (bbox.xmin + bbox.xmax) / 2 AS lon, (bbox.ymin + bbox.ymax) / 2 AS lat
            FROM read_parquet('{rel}/theme=divisions/type=division/*', hive_partitioning=1)
            WHERE country = 'IN' AND names.common IS NOT NULL""")
        p["names"] = [{e["key"]: e["value"] for e in json.loads(x)} if isinstance(x, str) else {} for x in p["names"]]
        big = p["subtype"].isin(["region", "county"])
        p["order"] = np.where(big, 0, np.where(p["class"].isin(["city", "town"]), 1, np.where(p["class"] == "village", 2, 3)))
        BUILT["local"] = gpd.GeoDataFrame(p, geometry=gpd.points_from_xy(p["lon"], p["lat"]), crs=4326)
    return BUILT["local"]


def local_names(gdf: gpd.GeoDataFrame, lid: str) -> pd.Series:
    """The name in the state's own language for Indian states, districts, taluks and villages: from a place inside the
    area whose name sounds like the area's. Nothing is transliterated: no match, no local name."""
    try:
        return match_names(gdf, lid, local_places())
    except Exception as e:   # names are an extra: the layer is built without them
        warn(f"{lid}: no local-language names this build ({type(e).__name__}: {e})")
        return pd.Series("", index=gdf.index)


def match_names(gdf: gpd.GeoDataFrame, lid: str, pts: gpd.GeoDataFrame) -> pd.Series:
    out = pd.Series("", index=gdf.index)
    state = gdf["name"] if lid == "state" else gdf["state"]
    ind = gdf["country"].eq("India") if lid == "state" else (gdf["country"].fillna("") == "") if "country" in gdf else pd.Series(True, index=gdf.index)
    lang = pd.Series("", index=gdf.index)
    for code, states in STATE_LANGS.items():
        lang[ind & state.str.contains(states, case=False, regex=True)] = code
    want = gdf[lang != ""]
    if lid == "state":
        pts = pts[pts["subtype"] == "region"]
    j = gpd.sjoin(pts[["order", "names", "name", "geometry"]].rename(columns={"name": "osm"}), want[["name", "geometry"]], predicate="within")
    best = {}
    for order, names, osm, i, name in zip(j["order"], j["names"], j["osm"], j["index_right"], j["name"]):
        lg = lang[i]
        loc = " ".join(w for w in re.split(r"[\s/;,(]+", nfc(names.get(lg) or "").split(";")[0].split("/")[0].split("(")[0]) if w and (order or w not in UNIT_WORDS))
        if not loc or not all(ch in " .-'’\u200c\u200d" or 0 <= ord(ch) - SCRIPT[lg] < (0x100 if lg == "ur" else 0x80) for ch in loc):
            continue
        a, b = sound(name), "" if lg == "ur" else sound(loc)
        heard = SequenceMatcher(None, a, b, autojunk=False).ratio() if min(len(a), len(b)) > 2 else float(a == b != "")
        latin = [re.sub(r"(?i)\s+(district|taluka?|tehsil|tahsil|mandal)$", "", x) for x in (names.get("en"), osm) if isinstance(x, str) and re.search("[A-Za-z]", x)]
        spelt = max((SequenceMatcher(None, norm(x), norm(name), autojunk=False).ratio() for x in latin), default=None)
        same_unit = order == 0 and lid != "village"
        if lid == "village" or same_unit:   # inside a village (or for the district's own entry) near enough will do
            ok = (heard >= 0.8 and (spelt is None or spelt >= 0.6)) or ((spelt or 0) >= 0.9 and (heard >= 0.75 or same_unit or lg == "ur"))
        else:   # one of the many places inside a taluk or district: only the one with the same name
            ok = spelt is not None and spelt >= 0.85 and (heard >= 0.99 or spelt >= 0.95)
        if not ok or not (same_unit or (same_place(name, loc) and all(same_place(name, x) for x in latin))):
            continue
        s = heard + (spelt or 0)
        key = (s, -order)
        if i not in best or key > best[i][0]:
            best[i] = (key, loc)
    for i, (_, loc) in best.items():
        out[i] = loc
    REPORT.setdefault("notes", {})[f"local names: {lid}"] = {c: f"{int((out[lang == c] != '').sum())} of {int((lang == c).sum())}" for c in STATE_LANGS if (lang == c).any()}
    REPORT["notes"][f"local names: {lid}, examples"] = {gdf.at[i, "name"]: out[i] for i in list(best)[:: max(1, len(best) // 25)][:25]}
    return out


def alt_names(name, *values, sep=";", limit=6) -> str:
    """Other names a place is searched by (codes, old and English names), ';'-separated, without the main name."""
    seen, out = {str(name).strip().casefold()}, []
    for v in values:
        for a in str(v or "").split(sep):
            a = a.strip()[:60]
            if a and a.casefold() not in seen:
                seen.add(a.casefold())
                out.append(a)
    return ";".join(out[:limit])


def build_rail(args):
    """Stations worldwide, shown from zoom 7 to 11 by importance, plus overview railway lines for zooms 3 to 8
    (from zoom 8 the OpenStreetMap railways in the base map take over)."""
    ne = gpd.read_file(fetch("ne_railroads.geojson"), engine="pyogrio")
    ne = ne[ne.geometry.notna() & ~ne.geometry.is_empty]
    rank = pd.to_numeric(ne.get("scalerank", pd.Series(10, index=ne.index)), errors="coerce").fillna(10)
    ferry = ne.get("featurecla", pd.Series("", index=ne.index)).astype(str).str.contains("ferry", case=False)
    # up to zoom 9: OpenFreeMap has main lines from zoom 8 and every railway from 10
    lines = gpd.GeoDataFrame({"kind": np.where(ferry, "ferry", "rail"), "_minzoom": np.clip(rank - 3, 3, 7).astype(int), "_maxzoom": 9},
                             geometry=ne.geometry.values, crs=4326)
    EXTRA["rail"] = {"rail_lines": lines}

    try:
        st = overture_stations()
    except Exception as e:   # keep the overview lines; the app falls back to OpenFreeMap's stations (zoom 12+)
        warn(f"rail: no stations this build ({type(e).__name__}: {e})")
        st = pd.DataFrame(columns=["name", "class", "wikidata", "tags", "lon", "lat"])
    st = st[st["name"].notna() & st["lon"].notna() & st["lat"].notna()].reset_index(drop=True)
    if 0 < len(st) < 50000:
        warn(f"rail: only {len(st)} stations from Overture (expected over 100,000)")
    tags = st["tags"].map(lambda t: json.loads(t) if isinstance(t, str) else {}).map(lambda t: t if isinstance(t, dict) else {})
    name = st["name"].astype(str).str.strip()
    ref = tags.map(lambda t: str(t.get("railway:ref") or t.get("ref") or "").strip()[:12])
    kind = st["class"].map({"railway_station": "station", "railway_halt": "halt", "subway_station": "metro"}).fillna("station")
    wd = st["wikidata"].fillna("").astype(str)
    wd = wd.where(wd != "", tags.map(lambda t: str(t.get("wikidata") or "")))
    big = name.str.contains(BIG_STATION)
    minz = np.select([(kind == "station") & big, (kind == "station") & (wd != ""), kind == "station"], [7, 8, 9], 11)
    # searched by code and by OpenStreetMap's other names: alternate, old (renamed stations), official, short, English
    alt = [alt_names(n, r, *(t.get(k) for k in ("alt_name", "old_name", "official_name", "short_name", "name:en")))
           for n, r, t in zip(name, ref, tags)]
    gdf = gpd.GeoDataFrame({"name": name, "ref": ref, "kind": kind, "op": tags.map(lambda t: str(t.get("operator") or "")[:60]),
                            "wd": wd, "alt": alt, "z": minz, "_minzoom": minz,   # z: first zoom, also used to rank labels
                            "_rank": np.select([minz == 7, minz == 8], [0, 1], 2)},   # search: big stations first
                           geometry=gpd.points_from_xy(st["lon"], st["lat"]), crs=4326)
    gdf = pd.concat([gdf, admin_parents(gdf, args)], axis=1)
    REPORT.setdefault("notes", {})["rail stations"] = {**gdf["kind"].value_counts().to_dict(),
                                                       "by first zoom": pd.Series(minz).value_counts().sort_index().to_dict()}
    return gdf


def build_airport(args):
    """International and domestic airports worldwide (OurAirports, public domain): large and medium airports and
    small ones with scheduled flights. Runways come along as a second tile layer."""
    a = pd.read_csv(fetch("ourairports_airports.csv"), dtype=str, keep_default_na=False)
    sched = a["scheduled_service"] == "yes"
    a = a[a["type"].isin(["large_airport", "medium_airport"]) | ((a["type"] == "small_airport") & sched)].copy()
    sched = a["scheduled_service"] == "yes"
    lat, lon = pd.to_numeric(a["latitude_deg"], errors="coerce"), pd.to_numeric(a["longitude_deg"], errors="coerce")
    ok = lat.between(-90, 90) & lon.between(-180, 180)
    a, lat, lon, sched = a[ok], lat[ok], lon[ok], sched[ok]
    # "international": large airports, or scheduled ones named International; "scheduled": other airports with
    # scheduled flights (domestic or international: OurAirports doesn't say); "airfield": no scheduled flights
    intl = (a["type"] == "large_airport") | (a["name"].str.contains("international", case=False) & sched)
    kind = np.where(intl, "international", np.where(sched, "scheduled", "airfield"))
    minz = np.select([intl & (a["type"] == "large_airport"), intl, sched], [3, 4, 5], 7)   # first zoom at which each shows
    # searched by IATA code, OurAirports keywords and, for airports with flights, "<city> Airport"
    city_ap = np.where(sched & (a["municipality"].str.strip() != ""), a["municipality"].str.strip() + " Airport", "")
    alt = [alt_names(n, i, c, *str(k).split(",")) for n, i, c, k in zip(a["name"].str.strip(), a["iata_code"], city_ap, a["keywords"])]
    gdf = gpd.GeoDataFrame({"name": a["name"].str.strip(), "iata": a["iata_code"], "icao": a["icao_code"],
                            "kind": kind, "city": a["municipality"], "web": a["home_link"], "wiki": a["wikipedia_link"],
                            "alt": alt, "code": pd.to_numeric(a["id"], errors="coerce").fillna(0).astype(int), "_minzoom": minz,
                            "_rank": np.select([kind == "international", kind == "scheduled"], [0, 1], 2)},
                           geometry=gpd.points_from_xy(lon, lat), crs=4326).reset_index(drop=True)
    gdf = pd.concat([gdf, admin_parents(gdf, args)], axis=1)

    r = pd.read_csv(fetch("ourairports_runways.csv"), dtype=str, keep_default_na=False)
    r = r[r["airport_ref"].isin(set(a["id"])) & (r["closed"] != "1")]
    c = r[["le_longitude_deg", "le_latitude_deg", "he_longitude_deg", "he_latitude_deg"]].apply(pd.to_numeric, errors="coerce")
    r, c = r[c.notna().all(axis=1)], c[c.notna().all(axis=1)]
    runways = gpd.GeoDataFrame({"name": (r["le_ident"] + "/" + r["he_ident"]).str.strip("/"), "_minzoom": 9},
                               geometry=shapely.linestrings(np.stack([c.iloc[:, [0, 1]].values, c.iloc[:, [2, 3]].values], axis=1)), crs=4326)
    EXTRA["airport"] = {"runways": runways}
    REPORT.setdefault("notes", {})["airports"] = {**pd.Series(kind).value_counts().to_dict(), "runways": len(runways)}
    return gdf


# GeoNames' German rows include large-recipient codes (Großempfänger: one code for a court, company or agency, placed at
# its address, e.g. 10863 for Berlin's courts). They are no answer to "what's the postal code here", so rows whose name
# marks an organisation are flagged and used only when no regular code is near. (The state name is no guide: GeoNames
# writes some states in English and Berlin as "Land Berlin" on regular rows too.)
ORG_ANY = re.compile(r"\b(?:gmbh|mbh|kgaa|cedex|postfach|postbus|apartado|p\.?\s?o\.?\s?box)\b", re.I)
ORG_DE = re.compile(r"\b(?:ag|kg|ohg|se|e\.\s?v)\b|gericht\b|\bamt$|finanzamt|bezirksamt|landratsamt|landesamt|bundesamt|bundesanstalt"
                    r"|ministerium|senatsverwaltung|stadtverwaltung|kreisverwaltung|agentur|versicherung|sparkasse|krankenkasse"
                    r"|bank\b|verlag\b|\baok\b|\bbkk\b|deutsche (?:post|telekom)", re.I)


def city_org_rows(names: pd.Series, district: pd.Series, lat: pd.Series, lon: pd.Series, km: float = 2.0, min_same: int = 3) -> np.ndarray:
    """Organisation codes without a telling name ("Dinea Restaurant" in Munich). In a German city every regular row
    carries the city's name ("Berlin", "München"), so a row with another name, in the same district, among at least
    `min_same` rows of one name within `km` is an organisation's code. Villages never have three same-named rows that
    close; a suburb or a neighbouring city is another district ("Landkreis München", "Kreisfreie Stadt Bochum")."""
    n = len(names)
    if n == 0:
        return np.zeros(0, dtype=bool)
    y = lat.values * 110.57
    x = lon.values * 111.32 * np.cos(np.radians(lat.values))
    tree = shapely.STRtree(shapely.points(x, y))
    i, j = tree.query(shapely.points(x, y), predicate="dwithin", distance=km)
    keep = i != j
    pairs = pd.DataFrame({"i": i[keep], "name": names.values[j[keep]], "dist": district.values[j[keep]]})
    counts = (pairs.groupby(["i", "name", "dist"]).size().rename("k").reset_index()
              .sort_values("k", ascending=False).drop_duplicates("i"))
    flag = np.zeros(n, dtype=bool)
    for r in counts[counts["k"] >= min_same].itertuples(index=False):
        own, dom = names.values[r.i], r.name
        if own != dom and district.values[r.i] == r.dist and not own.startswith((dom + " ", dom + "-", dom + ",")):
            flag[r.i] = True
    return flag


def build_postal(args):
    """Postal codes outside India (GeoNames, CC BY 4.0): points, used for "nearest postal code" when you tap.
    For Canada, the Netherlands and the UK only the first part of the code is in this file. India has PIN code areas."""
    with zipfile.ZipFile(fetch("geonames_postal.zip")) as z:
        df = pd.read_csv(z.open("allCountries.txt"), sep="\t", header=None, dtype=str, keep_default_na=False, quoting=3,
                         names=["cc", "code", "place", "a1", "a1c", "a2", "a2c", "a3", "a3c", "lat", "lon", "acc"])
    df = df[df["cc"] != "IN"]
    lat, lon = pd.to_numeric(df["lat"], errors="coerce"), pd.to_numeric(df["lon"], errors="coerce")
    ok = lat.between(-90, 90) & lon.between(-180, 180) & (df["code"].str.strip() != "")
    df, lat, lon = df[ok], lat[ok], lon[ok]
    ind = india()
    x0, y0, x1, y1 = ind.bounds
    near = lon.between(x0, x1) & lat.between(y0, y1)
    inside = pd.Series(False, index=df.index)
    inside[near] = shapely.contains_xy(ind, lon[near].values, lat[near].values)
    df, lat, lon = df[~inside], lat[~inside], lon[~inside]
    # q: how good an answer to "the postal code here" a row is. 2 = a regular code; 1 = position estimated by GeoNames
    # (accuracy 1 or 2: averaged from neighbouring codes); 0 = a code for one organisation or a PO box. The app takes
    # the nearest q 2 code, and a lower one only if no q 2 code is within 30 km.
    acc = pd.to_numeric(df["acc"], errors="coerce").fillna(0).astype(int)
    place, a1 = df["place"].str.strip(), df["a1"].str.strip()
    de = df["cc"] == "DE"
    org = place.str.contains(ORG_ANY) | (de & place.str.contains(ORG_DE))
    city = pd.Series(False, index=df.index)
    city[de] = city_org_rows(place[de], df["a3"][de].str.strip(), lat[de], lon[de])
    org |= city
    share = (df["cc"][org].value_counts() / df["cc"].value_counts()).dropna()
    for cc, f in share[share > 0.5].items():   # a rule that matches most of a country is a wrong rule
        warn(f"postal: {f:.0%} of {cc} rows flagged as single-organisation codes; check ORG_ANY / ORG_DE")
    q = np.where(org, 0, np.where(acc.isin([1, 2]), 1, 2))
    gdf = gpd.GeoDataFrame({"name": df["code"].str.strip(), "place": place, "region": a1, "cc": df["cc"], "q": q},
                           geometry=gpd.points_from_xy(lon, lat), crs=4326).reset_index(drop=True)
    REPORT.setdefault("notes", {})["postal codes"] = {
        "points": len(gdf), "countries": int(gdf["cc"].nunique()),
        "accuracy": {int(k): int(v) for k, v in acc.value_counts().sort_index().items()},
        "regular / estimated / organisation": [int((q == 2).sum()), int((q == 1).sum()), int((q == 0).sum())],
        "organisation rows by country": df["cc"][org].value_counts().head(8).to_dict(),
        "DE organisation rows found by the city rule": int(city.sum()),
        "DE state names: regular rows": a1[de & ~org].value_counts().to_dict(),
        "DE state names: organisation rows": a1[de & org].value_counts().head(12).to_dict()}
    return gdf


BUILDERS = {"country": build_country, "state": build_state, "district": build_district, "taluk": build_taluk,
            "village": build_village, "panchayat": build_panchayat, "ac": build_ac, "pc": build_pc, "pin": build_pin, "zip": build_zip, "police": build_police, "ward": build_ward, "hood": build_hood,
            "sea": build_sea, "rail": build_rail, "airport": build_airport, "postal": build_postal}
CORE = {"country", "state", "district", "taluk"}


# ---------------------------------------------------------------- outputs
def stable_ids(lid: str, gdf: gpd.GeoDataFrame):
    """Feature ids used in shared links and export file names. Where the official code (LGD code, AC id,
    PIN) is a unique positive integer it is used as the id, so links keep working after a data refresh;
    the rest get ids from 2,000,000,000 upwards (row based, may change between builds)."""
    col = "name" if lid == "pin" else "code"
    fallback = pd.Series(range(2_000_000_001, 2_000_000_001 + len(gdf)), index=gdf.index)
    if col not in gdf:
        return fallback.values
    code = pd.to_numeric(gdf[col], errors="coerce")
    ok = code.notna() & (code > 0) & (code < 2_000_000_000) & ~code.duplicated(keep=False)
    if (~ok).any():
        log(f"[{lid}] {int((~ok).sum())} features without a unique official code get build-specific ids")
    return code.where(ok, fallback).astype("int64").values


def write_geojsonl(gdf: gpd.GeoDataFrame, path: Path):
    """Line-delimited GeoJSON for tippecanoe. Columns starting with _ are not written as properties;
    _minzoom / _maxzoom become tippecanoe's per-feature zoom range."""
    props = [c for c in gdf.columns if c != "geometry" and not c.startswith("_")]
    zcols = [c for c in ("_minzoom", "_maxzoom") if c in gdf.columns]
    with open(path, "w") as f:
        for start in range(0, len(gdf), 20000):
            chunk = gdf.iloc[start:start + 20000]
            geoms = shapely.to_geojson(chunk.geometry.values)
            recs = chunk[props].to_dict("records")
            zooms = chunk[zcols].to_dict("records") if zcols else [{}] * len(chunk)
            for g, r, z in zip(geoms, recs, zooms):
                p = {k: v for k, v in r.items() if v not in ("", None) and v == v}
                tip = ',"tippecanoe":' + json.dumps({k[1:]: int(v) for k, v in z.items()}) if z else ""
                f.write('{"type":"Feature","properties":' + json.dumps(p, ensure_ascii=False, separators=(",", ":")) + tip + ',"geometry":' + g + "}\n")


def write_labels(gdf: gpd.GeoDataFrame, path: Path):
    """One point per feature (inside the polygon) so each name is labelled once, not once per tile."""
    pts = gpd.GeoDataFrame(gdf[["fid", "name"]], geometry=gdf.geometry.representative_point(), crs=4326)
    write_geojsonl(pts, path)


def tippecanoe(lid: str, src: Path, labels: Path, out: Path, extra: dict | None = None, part: str | None = None):
    L = LAYERS[lid]
    zmin, zmax = L.get("part_tiles", {}).get(part, L["tiles"])
    cmd = ["tippecanoe", "-q", "-f", "-o", str(out), f"-Z{zmin}", f"-z{zmax}",
           "-L", json.dumps({"file": str(src), "layer": lid}),
           "-L", json.dumps({"file": str(labels), "layer": f"{lid}_label"}),
           *[a for name, path in (extra or {}).items() for a in ("-L", json.dumps({"file": str(path), "layer": name}))],
           "--use-attribute-for-id=fid", "--detect-shared-borders", "--simplification=2", "-r1", "-P",  # -r1: keep every label point
           # coalescing merges features (and drops their names) when a tile is too big; overlapping sea zones must stay apart
           *(["--coalesce-densest-as-needed"] if L.get("coalesce", True) else []), *L.get("tippecanoe", [])]
    subprocess.run(cmd, check=True)


def write_shapes(lid: str, gdf: gpd.GeoDataFrame):
    out = WEB / "shapes" / lid
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    if "country" in gdf:   # districts: a file each for India's; the world's 49,000 would not fit
        gdf = gdf[gdf["country"].isna() | (gdf["country"] == "")]
    gdf = gdf[[c for c in gdf.columns if not c.startswith("_")]]
    # simplify in proportion to size: ~20 m for a ward, ~60 m for a taluk, ~150 m for a big district
    tol = pd.Series(shapely.area(gdf.geometry.values) ** 0.5 * 0.002).clip(0.0001, 0.002).values  # degrees on purpose
    simp = shapely.set_precision(shapely.simplify(gdf.geometry.values, tol, preserve_topology=True), 1e-5)
    props = [c for c in gdf.columns if c not in ("geometry",)]
    for g, r in zip(shapely.to_geojson(simp), gdf[props].to_dict("records")):
        p = {k: v for k, v in r.items() if v not in ("", None) and v == v}
        (out / f"{int(p['fid'])}.json").write_text('{"type":"Feature","properties":' + json.dumps(p, ensure_ascii=False) + ',"geometry":' + g + "}")


PARENT_KEYS = ["gp", "taluk", "district", "state", "country", "city"]


def search_rows(lid: str, gdf: gpd.GeoDataFrame, part: str | None = None):
    small = lid == "village" or LAYERS[lid].get("geom") == "point"   # a point is enough to fly to, and keeps the index small
    geo = (gdf.geometry.representative_point().get_coordinates().round(4).values.tolist() if small
           else gdf.geometry.bounds.round(3).values.tolist())
    cols = gdf.columns
    extra = {"pin": "office", "ac": "pc", "airport": "city"}
    keys = [k for k in PARENT_KEYS if (k != "gp" or lid != "village") and not (lid in extra and k == extra[lid])]
    for i, r in enumerate(gdf.drop(columns="geometry").to_dict("records")):
        parents = [r[k] for k in keys if k in cols and r.get(k) and r[k] == r[k]]   # not NaN
        if lid in extra and r.get(extra[lid]):
            parents.insert(0, r[extra[lid]])
        row = {"n": r["name"], "l": lid, "f": int(r["fid"]), ("c" if small else "b"): geo[i], "p": ", ".join(parents)}
        if part:
            row["v"] = part
        if "_rank" in r:
            row["i"] = int(r["_rank"])   # stations and airports: 0 = major, 1 = notable, 2 = other (ranks equal matches)
        yield row
        if r.get("alt"):
            for a in (str(r["alt"]).split(";") if LAYERS[lid].get("geom") == "point" else [r["alt"]]):
                if a.strip():
                    yield {**row, "n": a.strip(), "d": r["name"]}
        if r.get("local") and r["local"] == r["local"]:
            yield {**row, "n": r["local"], "d": r["name"]}


def write_search(rows_by_key: dict):
    out = WEB / "search"
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    order = {lid: i for i, lid in enumerate(LAYERS)}
    for key, rows in rows_by_key.items():
        rows.sort(key=lambda r: (order[r["l"]], r["n"]))
        (out / f"{key}.json").write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")))
    log(f"search: {sum(len(v) for v in rows_by_key.values())} rows in {len(rows_by_key)} shards")


def mb(p: Path) -> float:
    return round(p.stat().st_size / 1e6, 1) if p.exists() else 0


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--villages", default=os.environ.get("VILLAGE_STATES", "ALL"), help="ALL or comma-separated state names")
    ap.add_argument("--police", default=os.environ.get("POLICE_STATES", "ALL"), help="ALL or comma-separated state names")
    ap.add_argument("--only", default="", help="comma-separated layer ids to rebuild")
    args = ap.parse_args()
    REPORT["options"] = {"villages": args.villages, "police": args.police, "only": args.only}

    only = [s for s in args.only.split(",") if s] or list(LAYERS)
    for d in (CLEAN, WEB / "tiles"):
        d.mkdir(parents=True, exist_ok=True)

    # existing search rows for layers we don't rebuild (so --only keeps the index complete)
    rows_by_key = defaultdict(list)
    kept = CLEAN / "search_rows.jsonl"
    old_rows = [json.loads(l) for l in open(kept)] if kept.exists() and args.only else []
    for r in old_rows:
        if r["l"] not in only:
            rows_by_key[r.get("k") or shard_key(r["n"])].append(r)

    # panchayats are merged from the villages, so they come right after them
    todo = [l for lid in LAYERS if lid != "panchayat" for l in ([lid, "panchayat"] if lid == "village" and "panchayat" in LAYERS else [lid])]
    if "panchayat" not in only:
        BUILT["no_panchayat"] = True
    for lid in todo:
        if lid not in only:
            continue
        t0 = time.time()
        try:
            gdf = BUILDERS[lid](args)
            gdf = gdf[gdf["name"].astype(str).str.len() > 0].reset_index(drop=True)
            gdf.insert(0, "fid", stable_ids(lid, gdf))
            if lid in ("country", "district"):
                BUILT[lid] = gdf
            for old in (WEB / "tiles").glob(f"{lid}.pmtiles"):
                old.unlink()
            for old in (WEB / "tiles").glob(f"{lid}--*.pmtiles"):
                old.unlink()
            groups = [(p, g.drop(columns="_part")) for p, g in gdf.groupby("_part")] if "_part" in gdf else [(None, gdf)]
            sizes = {}
            for part, sub in groups:
                key = f"{lid}--{part}" if part else lid
                src, lab = CLEAN / f"{key}.geojsonl", CLEAN / f"{key}_label.geojsonl"
                nolabel = sub.pop("_nolabel").values if "_nolabel" in sub else None
                if LAYERS[lid].get("geom") == "point":   # points label themselves: no separate label layer
                    nolabel = np.ones(len(sub), dtype=bool)
                write_geojsonl(sub.drop(columns=[c for c in LAYERS[lid].get("search_only", []) if c in sub]), src)
                write_labels(sub if nolabel is None else sub[~nolabel], lab)
                extra = {}
                for name, eg in EXTRA.get(lid, {}).items():
                    extra[name] = CLEAN / f"{key}__{name}.geojsonl"
                    write_geojsonl(eg, extra[name])
                tippecanoe(lid, src, lab, WEB / "tiles" / f"{key}.pmtiles", extra, part)
                sizes[key] = mb(WEB / "tiles" / f"{key}.pmtiles")
                if sizes[key] > 95:
                    raise RuntimeError(f"{key}.pmtiles is {sizes[key]} MB, over GitHub Pages' ~100 MB file limit")
                if sum(sizes.values()) > LAYERS[lid].get("max_mb", 1e9):   # before its search rows are added
                    raise RuntimeError(f"{sum(sizes.values()):.0f} MB, over its limit of {LAYERS[lid]['max_mb']} MB")
                if LAYERS[lid].get("search"):
                    for row in search_rows(lid, sub, part):
                        k = shard_key(row["n"])
                        if k:
                            rows_by_key[k].append(row)
            if LAYERS[lid].get("export"):
                write_shapes(lid, gdf)
            REPORT["layers"][lid] = {"features": len(gdf), "pmtiles_mb": round(sum(sizes.values()), 1),
                                     "files": sizes if len(sizes) > 1 else None,
                                     "seconds": round(time.time() - t0), "columns": [c for c in gdf.columns if c != "geometry" and not c.startswith("_")]}
            log(f"[{lid}] {len(gdf)} features, {REPORT['layers'][lid]['pmtiles_mb']} MB tiles, {time.time() - t0:.0f}s")
            del gdf
        except Exception as e:
            REPORT["layers"][lid] = {"error": f"{type(e).__name__}: {e}"}
            if lid in CORE:
                write_report()
                raise
            for f in [*(WEB / "tiles").glob(f"{lid}.pmtiles"), *(WEB / "tiles").glob(f"{lid}--*.pmtiles")]:
                f.unlink()   # never publish a half-built or oversized layer
            warn(f"[{lid}] skipped: {type(e).__name__}: {e}")

    with open(kept, "w") as f:
        for k, rows in rows_by_key.items():
            for r in rows:
                f.write(json.dumps({**r, "k": k}, ensure_ascii=False) + "\n")
    write_search({k: [{kk: vv for kk, vv in r.items() if kk != "k"} for r in rows] for k, rows in rows_by_key.items()})
    shutil.copy(ROOT / "config" / "layers.json", WEB / "layers.json")
    write_report()


def write_report():
    REPORT["finished"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    stems = sorted(p.stem for p in (WEB / "tiles").glob("*.pmtiles"))
    present = sorted({s.split("--")[0] for s in stems})
    parts = {lid: sorted(s.split("--", 1)[1] for s in stems if s.startswith(lid + "--")) for lid in present}
    REPORT["present"] = stems
    counts = json.loads((WEB / "build.json").read_text()).get("counts", {}) if (WEB / "build.json").exists() else {}
    counts.update({k: v["features"] for k, v in REPORT["layers"].items() if "features" in v})   # 0 too: the app checks rail stations
    (WEB / "build.json").write_text(json.dumps({"built": REPORT["finished"], "layers": present,
                                                "parts": {k: v for k, v in parts.items() if v},
                                                "counts": counts}, indent=1))
    lines = [f"# Build report", f"started {REPORT['started']} · finished {REPORT['finished']}", "",
             f"options: `{json.dumps(REPORT.get('options', {}))}`", "", "| layer | features | tiles MB | seconds | notes |", "|---|---|---|---|---|"]
    for lid, r in REPORT["layers"].items():
        lines.append(f"| {lid} | {r.get('features', '')} | {r.get('pmtiles_mb', '')} | {r.get('seconds', '')} | {r.get('error', ', '.join(r.get('columns', [])))} |")
        if r.get("files"):
            lines.append(f"| ↳ files | | {json.dumps(r['files'])} | | |")
    site = sum(f.stat().st_size for d in ("tiles", "search", "shapes") if (WEB / d).exists() for f in (WEB / d).rglob("*") if f.is_file())
    lines += ["", f"site data: {site / 1e6:.0f} MB (GitHub Pages allows about 1,000 MB)"]
    if site > 950e6:
        lines += ["", "**Over 950 MB: drop or shrink a layer before the next deploy.**"]
    for k, v in REPORT.get("notes", {}).items():
        lines += ["", f"{k}: `{json.dumps(v, ensure_ascii=False)}`"]
    if REPORT.get("police_name_columns"):
        lines += ["", "police name columns: `" + json.dumps(REPORT["police_name_columns"]) + "`"]
    if REPORT["warnings"]:
        lines += ["", "## Warnings", *[f"- {w}" for w in REPORT["warnings"]]]
    (ROOT / "build").mkdir(exist_ok=True)
    (ROOT / "build" / "report.md").write_text("\n".join(lines) + "\n")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
