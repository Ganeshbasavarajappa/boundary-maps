"""Synthetic stand-ins for the sources this workspace can't download (Overture stations, neighbourhoods and names,
GeoNames postal codes), in their real formats, so `pipeline/build.py --only rail,airport,postal,hood` runs offline.
usage: python tests/make_places_sample.py build/raw"""
import io, json, sys, zipfile
from pathlib import Path
import pandas as pd
import shapely

raw = Path(sys.argv[1]); raw.mkdir(parents=True, exist_ok=True)
S = [  # name, class, wikidata, tags, lon, lat
    ("KSR Bengaluru City Junction", "railway_station", "Q3595543", {"railway:ref": "SBC", "operator": "South Western Railway",
                                                                     "old_name": "Bangalore City Junction", "alt_name": "KSR Bengaluru;Bengaluru City"}, 77.5695, 12.9781),
    ("Bengaluru Cantonment", "railway_station", "Q4885129", {"railway:ref": "BNC"}, 77.5980, 12.9936),
    ("Yesvantpur Junction", "railway_station", "Q8053253", {"railway:ref": "YPR"}, 77.5503, 13.0237),
    ("Hebbal", "railway_station", None, {"railway:ref": "HEB"}, 77.5920, 13.0386),
    ("Chikkabanavara", "railway_halt", None, {"railway:ref": "BAW"}, 77.4920, 13.0790),
    ("Majestic", "subway_station", "Q24909066", {"operator": "BMRCL"}, 77.5713, 12.9757),
    ("Nandi Halt", "railway_halt", None, {}, 77.7010, 13.3380),
    ("Berlin Hauptbahnhof", "railway_station", "Q1097", {"operator": "DB InfraGO"}, 13.3694, 52.5251),
    # codes shared with other places: search must rank the airport / the nearer station first
    ("Balganur", "railway_station", None, {"railway:ref": "BLR"}, 75.5300, 15.3600),
    ("Saint-Brieuc", "railway_station", "Q2091290", {"railway:ref": "SBC"}, -2.7652, 48.5075),
    ("Hebertshausen", "railway_station", None, {"railway:ref": "HEB"}, 11.4620, 48.2900),
    ("東京", "railway_station", "Q801124", {"name:en": "Tokyo"}, 139.7671, 35.6812),   # found by its English name
    (None, "railway_station", None, {}, 77.60, 13.00),   # unnamed: dropped
]
pd.DataFrame([{"id": f"o{i}", "name": n, "class": c, "wikidata": w, "tags": json.dumps(t), "lon": x, "lat": y}
              for i, (n, c, w, t, x, y) in enumerate(S)]).to_parquet(raw / "overture_stations_2026-12-16.0.parquet")
# local-language names of places in India: subtype, class, OpenStreetMap name, names by language, lon, lat
N = [("county", None, "Kolar", {"kn": "ಕೋಲಾರ ಜಿಲ್ಲೆ", "en": "Kolar district"}, 78.13, 13.14), ("region", None, "Karnataka", {"kn": "ಕರ್ನಾಟಕ", "en": "Karnataka"}, 76.17, 14.52),
     ("locality", "town", "Kolar", {"kn": "ಕೋಲಾರ", "ta": "கோலார்"}, 78.1326, 13.1367),
     ("locality", "village", "Nallur", {"kn": "ನಲ್ಲೂರು"}, 77.98, 13.02),          # sounds like Malur (n, m): must not become the taluk's name
     ("locality", "town", "Malur", {"kn": "ಮಾಲೂರು"}, 77.9397, 13.0037), ("locality", "town", "Mulbagal", {"kn": "Mulbagal"}, 78.3936, 13.1637)]   # not in Kannada script
pd.DataFrame([{"subtype": s, "class": c, "name": n, "names": json.dumps([{"key": k, "value": v} for k, v in d.items()], ensure_ascii=False), "lon": x, "lat": y}
              for s, c, n, d, x, y in N]).to_parquet(raw / "overture_names_in_2026-12-16.0.parquet")
def box_wkb(x0, y0, x1, y1):
    return shapely.to_wkb(shapely.box(x0, y0, x1, y1))
H = [("h1", "neighborhood", "Indiranagar", None, "Bengaluru", box_wkb(77.63, 12.965, 77.65, 12.985)),
     ("h2", "macrohood", "Bengaluru East", None, "Bengaluru", box_wkb(77.60, 12.95, 77.68, 13.00)),
     ("h3", "neighborhood", "赤坂", "Akasaka", "港区", box_wkb(139.728, 35.665, 139.745, 35.680))]
pd.DataFrame(H, columns=["id", "subtype", "name", "en", "city", "wkb"]).to_parquet(raw / "overture_hoods_2026-12-16.0.parquet")
P = [("DE", "10557", "Berlin", "Land Berlin", 52.5244, 13.3647, "6"), ("DE", "10115", "Berlin", "Land Berlin", 52.5323, 13.3846, "6"),
     # a code for one organisation (Großempfänger), placed at its address; the app must prefer the area's 10557
     ("DE", "10863", "Landessozialgericht Berlin", "Land Berlin", 52.5251, 13.3692, "6"),
     ("DE", "10548", "Siemens AG Unternehmensbereich KWU", "Land Berlin", 52.5250, 13.3689, "6"),
     # Munich: regular rows carry the city's name (and an English state name); a company code without a telling name
     # sits right at Marienplatz and must lose to 80331
     ("DE", "80331", "München", "Bavaria", 48.1360, 11.5740, "6", "Kreisfreie Stadt München"),
     ("DE", "80333", "München", "Bavaria", 48.1445, 11.5690, "6", "Kreisfreie Stadt München"),
     ("DE", "80335", "München", "Bavaria", 48.1440, 11.5530, "6", "Kreisfreie Stadt München"),
     ("DE", "80469", "München", "Bavaria", 48.1300, 11.5740, "6", "Kreisfreie Stadt München"),
     ("DE", "80326", "Dinea Restaurant", "Bavaria", 48.1374, 11.5756, "6", "Kreisfreie Stadt München"),
     # a suburb next to the city rows, in another district: a regular code, not flagged
     ("DE", "82008", "Unterhaching", "Bavaria", 48.1420, 11.5600, "6", "Landkreis München"),
     ("DE", "85661", "Forstinning", "Bavaria", 48.1667, 11.9167, "4", "Landkreis Ebersberg"),   # a village: never flagged
     ("US", "10001", "New York", "New York", 40.7484, -73.9967, "4"), ("LK", "40000", "Jaffna", "Northern", 9.6615, 80.0255, "4"),
     ("IN", "560001", "Bangalore GPO", "Karnataka", 12.98, 77.59, "4")]
txt = "\n".join("\t".join([cc, code, place, a1, "", "", "", (rest or [""])[0], "", str(lat), str(lon), acc])
                for cc, code, place, a1, lat, lon, acc, *rest in P)
with zipfile.ZipFile(raw / "geonames_postal.zip", "w") as z:
    z.writestr("allCountries.txt", txt + "\n")
print("ok")
