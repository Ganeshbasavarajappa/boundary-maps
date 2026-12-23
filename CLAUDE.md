# Boundary Maps: notes for Claude Code

## Goal
A Google-Maps-like web app (installable PWA) for India, and later the world. Administrative borders change with zoom (country → state → district → taluk/tehsil → village), and one tap answers *"which village / panchayat / taluk / district / constituency / PIN / police station / ward is this?"*, and at sea *"whose waters is this?"*. Map views add every road with highway numbers, railways and stations worldwide, airports worldwide, rivers and lakes, and terrain (contours, 3D, height on tap). Outside India the sheet gives the nearest postal code. User research said that tap-for-every-jurisdiction view is the most wanted feature; protect it.

## Hard rules
- **Never use Google Maps data** (tiles, API results, scraping). The base map is OpenStreetMap via OpenFreeMap; boundaries come from open datasets listed in `docs/DATA_SOURCES.md`. Add every new source there with its licence, and to the layer's `attribution` in `config/layers.json`.
- **India's outline must follow the Survey of India.** The `country` layer builds India from SOI state polygons, and other countries are cut so they never overlap it (`cut_out_india`). The app hides the base map's own boundary lines; keep it that way.
- Boundaries are **indicative**: keep the "not for legal use" notes. Don't republish restricted land-record (survey number) data; link out to Bhoomi / Dishaank instead.
- **GitHub Pages limits:** keep the whole site under ~1 GB and every file under ~90 MB. Big layers are split into parts (see `parts` on the village layer) and `pipeline/build.py` reports file sizes.
- No secrets, no personal data, no analytics without asking the owner.

## Layout
```
config/layers.json        levels + overlays: id, label, colours, zoom ranges, export/search flags, attribution, parts
pipeline/build.py         downloads sources and builds web/tiles/*.pmtiles, web/search/*.json, web/shapes/**, web/build.json
pipeline/serve.py         local server with HTTP Range support (needed for PMTiles)
pipeline/fetch_fonts.sh   downloads the label font (Noto Sans Regular glyphs, OFL) into web/fonts
web/index.html, app.js    the app: MapLibre GL 4.7.1 + pmtiles 3.2.1 from unpkg, plain JS, no build step
web/mvt.js                tiny vector-tile decoder + point-in-polygon for "what's here" (lines() for distance to roads)
web/geocodes.js           location codes (window.GEO): DMS, Plus Codes, UTM/MGRS, DIGIPIN, and parsing them from search
pipeline/emergency_numbers.py   web/emergency.json from Google libphonenumber, run at deploy time (Prepare site step)
pipeline/search_index.py   spelling-tolerant search: renamed-place rows and the sound-alike index web/search/~*.json, run at deploy time
pipeline/pack.py          last deploy step: gzips web/search and web/shapes in place, fails the deploy over 1 GB
web/sw.js, manifest.json  PWA; sw.js also serves saved offline areas
tests/                    offline browser tests (Playwright) and synthetic sample data
.github/workflows/build-and-deploy.yml   build data (cached between runs) and deploy to GitHub Pages
```
Generated output (`build/`, `web/tiles`, `web/search`, `web/shapes`, `web/build.json`, `web/layers.json`, `web/fonts`, `web/icons/*.png`) is git-ignored and built in CI.

## Commands
```bash
pip install -r pipeline/requirements.txt    # and tippecanoe on PATH
python pipeline/build.py --villages KARNATAKA --police Karnataka    # quick build, ~5 min
python pipeline/build.py --only ac,pc      # rebuild some layers and keep the rest
bash pipeline/fetch_fonts.sh               # label fonts (once)
python pipeline/serve.py                   # http://localhost:8000
```

## How to check your work
- **CI result:** every workflow run force-pushes `report.md`, `log-tail.txt`, `sizes.txt` and `RUN.txt` to the **`build-reports`** branch (job `report`). Read them after pushing. That is the quickest way to see what CI did.
- **Data cache:** builds are cached under `data-<hash of build.py/requirements/layers.json>-<month>-<options>-<run id>`; pushes that only touch the app reuse the newest one. Run the workflow manually with *rebuild* to force fresh data.
- **App:** test at phone width (~400px): tap → sheet lists every layer and the height; search "kolar" → district outlined; search "560001" → PIN area; deep link `#map=11/12.97/77.59&at=12.97,77.59` opens the sheet; `&at=9.95,76.10` → "Territorial sea of India" with sea depth; Layers → Map views → roads/rail/water/terrain/3D; KML download opens in Google Earth.
- **Location codes:** `python tests/test_geocodes.py` checks `web/geocodes.js` against openlocationcode, utm and mgrs on ~4,000 points, plus India Post's Dak Bhawan DIGIPIN example.
- **Browser tests:** `python tests/test_app.py` (setup at the top of the file; `tests/make_places_sample.py` stands in for Overture stations and GeoNames postal codes). It replaces OpenFreeMap, Mapterhorn, AWS and unpkg with synthetic data, so it runs without network access; `tests/make_sea_sample.py` lets `build.py --only sea` run offline too.
- Bump the `?v=` cache key? Not needed: the app appends `build.json`'s `built` timestamp to data URLs.

## Conventions
- Tile features: MVT id = `fid` (via `--use-attribute-for-id`). `fid` is the official code (LGD code / AC id / PIN) when unique, so shared links survive data refreshes; others get ids ≥ 2,000,000,001. Properties are `name` plus parent names (`taluk`, `district`, `state`, `gp`, `block`…). A `<layer>_label` point layer carries one label per feature.
- Split layers: file key `village--<part>`; the app's `L.keys` lists them; search rows carry `v` = part.
- Districts are split into `district--in` (LGD, exported as KML) and `district--world` (geoBoundaries, `country` property, tiles only to zoom 8 through `part_tiles`, no export files). Old links `sel=district:<id>` fall back to the first part.
- `panchayat` is merged from the villages (`BUILT['village']`, code column `gpc`), so it is built right after them.
- Search and shape files are plain JSON after a build and gzipped after `pack.py`; read them with `getJSON` / `readJSON`, never `r.json()`.
- Search shards: `web/search/<first 3 letters/digits, or 2 letters in a non-Latin script>.json` (`shard_key()` in both pipeline scripts, `shardKey()` in the app), rows `{n, l, f, p, b|c, v?, d?, i?}` (`d` = canonical name for alternate-spelling rows; `i` = importance of a station or airport from the `_rank` column, 0 = major). Point layers may list several alternates in `alt`, separated by `;` (codes, old and English names); each becomes a row. The app ranks by a score, match + level: exact 0, starts with the query or sounds the same 1.5, starts the way it sounds 3; district or bigger 0, taluk 1, other areas 2, districts outside India 2.5 (`i: 1`), village, panchayat or place 3.5. An exact code (BLR, SBC) comes first; for a station or airport, an exact alternate name that isn't a code counts as a prefix match, so a keyword like "Bengaluru" can't push the districts down. Ties: typed before sound-alike, then layer, `i`, name length, distance from the middle of the map.
- Spelling-tolerant search: `pipeline/search_index.py` (deploy step, idempotent) adds rows for renamed places (`ALIASES`: old name → current name of a country, state, district or taluk; such rows carry `a: 1`) and writes `web/search/~<skel3>.json` = `{shard key: [[skeleton, row index], …]}`. `skeleton()` (same in the script and `web/app.js`; `tests` compares them) keeps the first letter and the consonants after folding ph/f, w/v, q/k, z/j, h after a consonant and doubled letters. `soundAlike()` adds such rows to the typed matches.
- `local` (state, district, taluk, village): the name in the state's language from OpenStreetMap, matched by `local_names()` (position plus `sound()`, a consonant skeleton shared by Latin and Indic scripts; `same_place()` keeps Khurd / Budruk, Chikka / Dodda, old / new … apart). It is shown in the sheet and searchable, not drawn on the map: MapLibre can't shape Indic scripts. Never fill gaps by transliteration.
- `hood` (Overture neighbourhoods): areas nest, `rank` (from the area) puts the smallest first and the sheet names the bigger ones (`hits.hood.more`). `max_mb` in layers.json drops a layer whose tiles grow past it.
- Layout: `#tabs` (bottom bar; a rail on the left when wide, or low and landscape: `isWide()` reads which from the CSS), `#fabs` (SOS first, location, zoom on desktops), cards `#sheet` and `#panel`, bars `#dirBar`, `#measureBar`, `#yearBar` (their bottom edge is `--bar`). **Tabs, SOS and location must stay visible and uncovered** at any size, browser zoom, page pinch (`pinTabs()`) and "desktop site" on a phone (`.shrunk`); the tests check seven screens. Bars and cards use `touch-action: pan-x pan-y`, so pinching them never zooms the page. `syncUI()` marks the current tab.
- `#hint` is the place chip: names under the middle of the map from tiles already drawn (`queryRenderedFeatures`), no downloads.
- Directions (`dir`, `setDir()`, `findRoute()`, `renderDir()`): ends are `{name, ll, mine?, about?}`. `endFor()` turns a search result into a point: a district or taluk means its main town, else its middle, and the sheet says so. Link params `from`, `to`, `fn`, `tn`, `by`. Tests replace the server with `osrm()`.
- Keep `app.js` readable: plain functions, no framework, no bundler.
- Every map layer the app adds for a boundary layer carries `metadata['bm:key']` (layer key); `setVisible()` toggles by that, so a layer may have several style layers (the sea layer has one line layer per boundary type).
- A builder can put extra tile layers into its .pmtiles file through `EXTRA[lid] = {name: GeoDataFrame}` (the sea layer's `sea_lines`). `_nolabel` (bool column) skips a feature in `<layer>_label`.
- `draw: "sea"` in layers.json switches on the sea drawing (tinted 12/24 nm bands, lines from `sea_lines`); `rank` orders overlapping zones in "what's here" (most specific first). `on: true` shows an overlay by default, also for people who already have saved layer settings.
- Map views (roads, rail, water, terrain, 3D) are style layers with `metadata['bm:view']` drawn from the OpenFreeMap `openmaptiles` source; terrain and 3D rebuild the style (they add raster-dem sources and load maplibre-contour from unpkg on first use).
- **Places** (`places` in layers.json: `rail`, `airport`) are point layers drawn by a map view (`view`), searchable, tappable (`poiAt()` → `showHere(ll, {poi})`, link param `poi=<layer>:<fid>`), never part of the boundary lookup. `geom: "point"` layers get no `<layer>_label` layer. Per-feature zoom: columns `_minzoom` / `_maxzoom` become tippecanoe's per-feature zoom range (any `_` column is never written as a property).
- `lookup: "nearest"` (postal): not a polygon test; `nearestPostal()` reads the point tile (and a neighbour only when its edge is nearer than the best code so far) and keeps the nearest point in the tapped country (`iso2` on the country layer). It takes the nearest regular code (`q` 2) and falls back to estimated positions (`q` 1) or codes for one organisation / PO boxes (`q` 0, e.g. German Großempfänger) only when no regular code is within 30 km.
- Station and airport icons are drawn on a canvas at runtime (`ICON_DRAW`, added on `styleimagemissing`), so there is no sprite file.
- Road warnings and protected areas: `surroundings(ll, zoom)` reads the OpenFreeMap zoom-14 tile under a tap (and a neighbour near an edge) with `MVT.lines` / `MVT.hits`: `hazardOf()` picks `*_construction`, `brunnel=ford`, `access=no`; the `park` layer gives protected areas. Works without WebGL. The Roads view draws the same hazards; the `nature` view draws `park`.
- Location codes come from `GEO.codes()`; MGRS is truncated, not rounded (the square that contains the point). Search tries `codeSearch()` (coordinates, Plus Codes, MGRS, DIGIPIN) before the name shards; such results have `l: '_spot'`.
- SOS (`helpSheet()`): must work while the app loads, offline and on slow networks. `bindEarly()` wires it before any await; the call buttons show at once (the country of the user's own last position, from SOS or the locate button, stored as `country`; else 112), then the GPS fix (no deadline before the first fix: the permission prompt may take a while) and the place fill in. `lookup`/`surroundings` results count whenever they arrive (after 6 s the label says the connection is slow); lookups are numbered so an older one never overwrites a newer one. Numbers and labels come from `web/emergency.json` (112 first unless the country's own number differs). Plain characters in the SMS text. SOS is the first button on the right; bars stay left of that column and cards below it.
- DIGIPIN is shown only in India (`isIndia(hits)`): India Post's grid box also covers neighbouring countries.
- Trek planner (`routeSheet()`): the measure points (`mPts`; `mRoute` when they came from a file: drawn without area or vertex dots) or a GPX / KML / GeoJSON file (`parseTrack`, `simplify`). Heights at ≤ 240 samples along the route, read in order so each DEM tile is decoded once; borders crossed via `lookupMany()` (each boundary tile read once); protected areas and road warnings via `alongRoute()` from OpenFreeMap z14 tiles (≤ 40 per route, 4 at a time: OpenFreeMap's limit for apps). The profile cursor (`routeCursor`) moves a point on the map (`route-at` source). Exports: GPX with heights at the route's own points, KML.
- Offline areas (`saveArea()`; Layers → Offline): one cache `bm-area-<id>` per area, listed in localStorage `areas` with its `built`. It holds OpenFreeMap tiles z0–14 under `omtKey(z,x,y)` (any tile version; ≤ 3,000 tiles / 50 MB a download, 4 at a time: OpenFreeMap's terms), the byte ranges the app reads from each .pmtiles file under `rangeKey(url, a, b)` (recorded by `KeepSource`, a PMTiles source that keeps what it reads), the header of every other .pmtiles file (without it the map never finishes loading offline), Mapterhorn z6–12 and AWS z7 tiles, the style / TileJSON / sprite / glyph ranges / data files, and the search shards of the area's names (≤ 10 MB). `sw.js` answers those from the caches first (ranges as 206 without ETag). An area belongs to one data build (`?v=`), so the panel offers Update after a rebuild. The service worker registers on https, or on a local server with `?sw` (the offline test uses it with context-level routes).
- Borders in the past (view `history`; `year`, link param `y`): OpenHistoricalMap's general tileset (`OHM`: `land_ohm_lines`, `land_ohm_centroids`) drawn with `yearFilter(year)` on `start_decdate` / `end_decdate` (missing = open; a year means 31 December). Today's borders are hidden while it is on; the style is rebuilt when it turns on or off, and `setYear()` only changes filters. A tap reads the `boundaries` polygons of the `ohm_admin` tileset at z10 (`histAt()`) into the sheet's `#histBox`. Tests use `tests/make_ohm_sample.py`.
- Heights: `heightAt()` decodes one terrarium tile with a 2D canvas (works without WebGL): Mapterhorn z12 on land, AWS terrain tiles z7 at sea.

## Adding a layer (checklist)
1. Add it to `config/layers.json` (levels if it nests in the hierarchy, overlays otherwise).
2. Write `build_<id>()` in `pipeline/build.py` returning a GeoDataFrame with `name` + properties; register it in `BUILDERS`.
3. If it needs extra text in the "what's here" sheet, extend `rowHTML()` in `web/app.js`.
4. Add the source to `docs/DATA_SOURCES.md`; check the size in the build report.

The task list is in `docs/ROADMAP.md` and GitHub issues; the plan for going live is `docs/LAUNCH.md`.
