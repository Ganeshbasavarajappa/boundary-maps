"""A tiny OpenMapTiles-schema tileset near Bengaluru, so the road / railway / water / terrain views can be tested
without network access to OpenFreeMap.  usage: python tests/make_osm_sample.py   (needs tippecanoe on PATH)"""
import json, os, shutil, subprocess
from pathlib import Path
from shapely.geometry import LineString, Point, Polygon, mapping

OUT = Path(__file__).resolve().parent / "fixtures"
SRC, TILES = OUT / "osm_src", OUT / "osm_tiles"


def write(name, feats):
    with open(SRC / f"{name}.geojsonl", "w") as f:
        for p, g in feats:
            f.write(json.dumps({"type": "Feature", "properties": p, "geometry": mapping(g)}) + "\n")


def main():
    SRC.mkdir(parents=True, exist_ok=True)
    nh = LineString([(77.30, 12.80), (77.45, 12.92), (77.594, 12.972), (77.70, 13.10), (77.85, 13.30)])
    sh = LineString([(77.40, 13.20), (77.55, 13.05), (77.62, 12.90)])
    mw = LineString([(77.30, 12.75), (77.60, 12.80), (77.90, 12.86)])
    rail = LineString([(77.30, 13.00), (77.50, 12.98), (77.57, 12.977), (77.75, 13.05), (77.95, 13.15)])
    metro = LineString([(77.52, 12.98), (77.57, 12.976), (77.64, 12.98)])
    river = LineString([(77.30, 13.30), (77.45, 13.20), (77.60, 13.15), (77.80, 13.05)])
    stream = LineString([(77.62, 13.02), (77.64, 13.05), (77.66, 13.09)])
    minor = LineString([(77.60, 13.000), (77.62, 13.004), (77.64, 13.000)])
    track = LineString([(77.60, 13.010), (77.64, 13.012)])
    path = LineString([(77.60, 13.016), (77.64, 13.018)])
    write("transportation", [({"class": "minor"}, minor), ({"class": "track"}, track), ({"class": "path"}, path),
                             ({"class": "trunk"}, nh), ({"class": "primary"}, sh), ({"class": "motorway"}, mw),
                             ({"class": "rail", "subclass": "rail"}, rail), ({"class": "transit", "subclass": "subway"}, metro)])
    write("transportation_name", [({"class": "trunk", "ref": "NH44", "name": "Bellary Road"}, nh),
                                  ({"class": "primary", "ref": "SH9", "name": "Hosur Road"}, sh), ({"class": "motorway", "name": "Expressway"}, mw)])
    write("waterway", [({"class": "river", "name": "Arkavathi"}, river), ({"class": "stream", "intermittent": 1}, stream)])
    write("water", [({"class": "lake"}, Polygon([(77.60, 12.94), (77.63, 12.94), (77.635, 12.96), (77.60, 12.965)])),
                    ({"class": "lake", "intermittent": 1}, Polygon([(77.66, 13.02), (77.68, 13.02), (77.68, 13.035), (77.66, 13.035)]))])
    write("water_name", [({"class": "lake", "name": "Bellandur Lake"}, Point(77.615, 12.952))])
    write("poi", [({"class": "railway", "subclass": "station", "name": "KSR Bengaluru"}, Point(77.57, 12.977))])
    write("mountain_peak", [({"class": "peak", "name": "Nandi Hills", "ele": 1478}, Point(77.68, 13.37))])
    shutil.rmtree(TILES, ignore_errors=True)
    cmd = ["tippecanoe", "-q", "-e", str(TILES), "-Z4", "-z14", "--no-tile-compression", "-r1", "--no-feature-limit", "--no-tile-size-limit", "-B0"]
    for n in ["transportation", "transportation_name", "waterway", "water", "water_name", "poi", "mountain_peak"]:
        cmd += ["-L", json.dumps({"file": str(SRC / f"{n}.geojsonl"), "layer": n})]
    subprocess.run(cmd, check=True)
    print("tiles in", TILES)


if __name__ == "__main__":
    main()
