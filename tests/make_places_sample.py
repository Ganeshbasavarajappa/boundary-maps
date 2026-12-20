"""Synthetic stand-ins for the two sources this workspace can't download (Overture stations, GeoNames postal codes),
in their real formats, so `pipeline/build.py --only rail,airport,postal` runs offline.
usage: python tests/make_places_sample.py build/raw"""
import io, json, sys, zipfile
from pathlib import Path
import pandas as pd

raw = Path(sys.argv[1]); raw.mkdir(parents=True, exist_ok=True)
S = [  # name, class, wikidata, tags, lon, lat
    ("KSR Bengaluru City Junction", "railway_station", "Q3595543", {"railway:ref": "SBC", "operator": "South Western Railway"}, 77.5695, 12.9781),
    ("Bengaluru Cantonment", "railway_station", "Q4885129", {"railway:ref": "BNC"}, 77.5980, 12.9936),
    ("Yesvantpur Junction", "railway_station", "Q8053253", {"railway:ref": "YPR"}, 77.5503, 13.0237),
    ("Hebbal", "railway_station", None, {"railway:ref": "HEB"}, 77.5920, 13.0386),
    ("Chikkabanavara", "railway_halt", None, {"railway:ref": "BAW"}, 77.4920, 13.0790),
    ("Majestic", "subway_station", "Q24909066", {"operator": "BMRCL"}, 77.5713, 12.9757),
    ("Nandi Halt", "railway_halt", None, {}, 77.7010, 13.3380),
    ("Berlin Hauptbahnhof", "railway_station", "Q1097", {"operator": "DB InfraGO"}, 13.3694, 52.5251),
    (None, "railway_station", None, {}, 77.60, 13.00),   # unnamed: dropped
]
pd.DataFrame([{"id": f"o{i}", "name": n, "class": c, "wikidata": w, "tags": json.dumps(t), "lon": x, "lat": y}
              for i, (n, c, w, t, x, y) in enumerate(S)]).to_parquet(raw / "overture_stations_2026-12-16.0.parquet")
P = [("DE", "10557", "Berlin Moabit", "Berlin", 52.5244, 13.3647), ("DE", "10115", "Berlin Mitte", "Berlin", 52.5323, 13.3846),
     ("US", "10001", "New York", "New York", 40.7484, -73.9967), ("LK", "40000", "Jaffna", "Northern", 9.6615, 80.0255),
     ("IN", "560001", "Bangalore GPO", "Karnataka", 12.98, 77.59)]
txt = "\n".join("\t".join([cc, code, place, a1, "", "", "", "", "", str(lat), str(lon), "4"]) for cc, code, place, a1, lat, lon in P)
with zipfile.ZipFile(raw / "geonames_postal.zip", "w") as z:
    z.writestr("allCountries.txt", txt + "\n")
print("ok")
