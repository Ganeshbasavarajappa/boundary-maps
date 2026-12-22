"""A tiny OpenHistoricalMap-style tileset (the ohm and ohm_admin tilesets' layers, fields and decimal-year dates), so
"borders in the past" can be tested without network access.  usage: python tests/make_ohm_sample.py  (needs tippecanoe)

Synthetic history around Bengaluru: Mysore State (1950-1973) becomes Karnataka; Bangalore district splits in 1986;
India from August 1947, the British Raj before it."""
import json, shutil, subprocess
from pathlib import Path

OUT = Path(__file__).resolve().parent / "fixtures"
SRC, TILES = OUT / "ohm_src", OUT / "ohm_tiles"
AREAS = [  # name, admin_level, start, end, (w, s, e, n)
    ("British Raj", 2, 1858.5, 1947.62, (73, 10, 80, 19)),
    ("India", 2, 1947.62, None, (73, 10, 80, 19)),
    ("Mysore State", 4, 1950.07, 1973.84, (74, 11.5, 78.6, 18.5)),
    ("Karnataka", 4, 1973.84, None, (74, 11.5, 78.6, 18.5)),
    ("Bangalore", 6, 1950.0, 1986.6, (77.2, 12.6, 78.0, 13.5)),
    ("Bangalore Urban", 6, 1986.6, None, (77.3, 12.7, 77.9, 13.3)),
]


def ring(b):
    w, s, e, n = b
    return [[w, s], [e, s], [e, n], [w, n], [w, s]]


def write(path, feats):
    path.write_text("\n".join(json.dumps(f) for f in feats))


def main():
    shutil.rmtree(SRC, ignore_errors=True); shutil.rmtree(TILES, ignore_errors=True)
    SRC.mkdir(parents=True); TILES.mkdir(parents=True)
    props = lambda n, l, a, z: {k: v for k, v in {"name": n, "admin_level": l, "type": "administrative", "start_decdate": a, "end_decdate": z}.items() if v is not None}
    write(SRC / "boundaries.geojsonl", [{"type": "Feature", "properties": props(*a[:4]), "geometry": {"type": "Polygon", "coordinates": [ring(a[4])]}} for a in AREAS])
    write(SRC / "lines.geojsonl", [{"type": "Feature", "properties": {k: v for k, v in props(*a[:4]).items() if k != "name"}, "geometry": {"type": "LineString", "coordinates": ring(a[4])}} for a in AREAS])
    write(SRC / "centroids.geojsonl", [{"type": "Feature", "properties": props(*a[:4]), "geometry": {"type": "Point", "coordinates": [(a[4][0] + a[4][2]) / 2, (a[4][1] + a[4][3]) / 2]}} for a in AREAS])
    common = ["tippecanoe", "-q", "-Z0", "-z10", "--no-tile-compression", "-r1", "--no-feature-limit", "--no-tile-size-limit", "-B0"]
    subprocess.run(common + ["-e", str(TILES / "ohm"), "-L", f"land_ohm_lines:{SRC / 'lines.geojsonl'}", "-L", f"land_ohm_centroids:{SRC / 'centroids.geojsonl'}"], check=True)
    subprocess.run(common + ["-e", str(TILES / "ohm_admin"), "-L", f"boundaries:{SRC / 'boundaries.geojsonl'}"], check=True)
    print("tiles:", sum(1 for _ in TILES.rglob("*.pbf")))


if __name__ == "__main__":
    main()
