# Tests

`test_app.py` drives the app in headless Chromium at phone size and checks the map views, terrain, 3D, heights and sea zones.
Every outside service (OpenFreeMap, Mapterhorn, AWS terrain tiles, unpkg) is replaced with synthetic data, so it runs
without network access. Setup and run instructions are at the top of `test_app.py`.

- `make_osm_sample.py`: a tiny OpenMapTiles-schema tileset near Bengaluru (a national highway, a state highway, a railway, a metro line, a lake, a river, a peak).
- `make_sea_sample.py`: synthetic Marine Regions files (EEZs, 12/24 nm bands, internal waters, an India–Sri Lanka treaty line, a 200 nm limit) written into `build/raw/`, so `pipeline/build.py --only sea` can run offline.

Generated files (`fixtures/`, `out/`, `node_modules/`) are git-ignored.
