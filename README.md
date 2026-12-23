# Boundary Maps

**Which village, taluk, district and constituency is this?** An open map of India whose borders change as you zoom (state → district → taluk/tehsil → village) and that tells you every jurisdiction for any spot you tap.

**Live app:** https://ganeshbasavarajappa.github.io/boundary-maps/ (on a phone, open it and choose *Add to Home Screen*)

## What it does
- **Borders by zoom.** Country and state borders first, then district (zoom 5), taluk/tehsil (zoom 7) and village (zoom 10), drawn over an OpenStreetMap street map or satellite imagery.
- **Tap anywhere, see everything.** Tap or use *locate me* to get the village (with its gram panchayat and block), taluk, district, state, assembly and Lok Sabha constituency, PIN code area, police station limits and city ward for that spot. This works at any zoom, including for layers that are switched off.
- **Search that outlines.** Type a village, taluk, district, constituency or 6-digit PIN code. The map flies there and outlines the border. Add a district after a comma to narrow it down, e.g. `Hosur, Krishnagiri`.
- **Download a border** as KML (opens in Google Earth or Google My Maps) or GeoJSON, for districts, taluks, constituencies, police stations and wards.
- **Share a link** to a spot or a boundary, **save places** on your device, and **measure** distance and area (in km², hectares, acres and guntas).
- **Sea borders.** Territorial sea (12 nautical miles), contiguous zone (24 nm), Exclusive Economic Zone (200 nm) and the boundary lines between countries, such as the India–Sri Lanka line in the Palk Strait, with treaty years. Tap the sea to see whose waters it is, or "High seas" beyond every country's zone.
- **Map views** (Layers button): roads with highway numbers (NH, SH, expressways), railways and stations, rivers, lakes and tanks, and terrain with hill shading, contour lines in metres and 3D tilt.
- **Railways worldwide** (Map views → Railways): overview lines from zoom 3, major stations named from zoom 7, every station from zoom 11, with station codes (SBC, YPR). Tap a station for its details; search by name or code.
- **Airports worldwide** (Map views → Airports): international and domestic airports with IATA/ICAO codes and runways. Tap one for its codes, website and Wikipedia; search "BLR".
- **Every road** OpenStreetMap has (Map views → Roads), down to tracks and footpaths. A missing road can be added to OpenStreetMap from the sheet ("Add a missing road or place").
- **Postal codes outside India**: the sheet shows the nearest postal code (GeoNames).
- **Road warnings, worldwide.** Roads and bridges under construction, fords and roads closed to the public are drawn in the Roads view, and the sheet warns when you tap near one (OpenStreetMap data).
- **Parks and protected areas** (Map views → Parks, reserves and forests): national parks, nature reserves, wildlife sanctuaries and reserve forests worldwide. The sheet says when a spot is inside one, and in Karnataka links to the official trek bookings (Aranya Vihaara).
- **Directions** from A to B by car, cycle or on foot: distance, time, turns, other routes, and the districts and taluks on the way.
- **Names in the local language** (ಕನ್ನಡ, हिन्दी, தமிழ், తెలుగు, മലയാളം, …) for Indian states, districts, taluks and many villages, and search by typing them. **Neighbourhoods** of cities worldwide.
- **Gram panchayats** as their own border between taluk and village, **city wards** for 23 Indian cities, **districts and counties worldwide**, and **ZIP code areas** in the USA.
- **House numbers, shops and services** (Map views), and a link to street photos (Mapillary) for any spot.
- **Land records**: the sheet links to the official portal of the state you tap (31 states and union territories).
- **Move saved places** to another phone or computer with a file (Saved places).
- **Location codes.** Every spot's Plus Code (works anywhere), UTM and MGRS grid references (used by search and rescue) and, in India, its DIGIPIN. Tap one to copy it. Search accepts any of them, or coordinates such as `12.9716, 77.5946`.
- **Trek planner.** With the measure tool, tap out a route or open a GPX, KML or GeoJSON file, then tap Profile: length, climb and descent, an elevation profile you can scrub along (the point shows on the map), walking time, the villages, taluks, districts, states and countries it passes through, protected areas it enters and road warnings near it. Save it as GPX (with heights) or KML.
- **Spelling-tolerant search.** Old spellings and transliterations find the place: Tumkur finds Tumakuru, Chikmagalur Chikkamagaluru, Bangalore the Bengaluru districts, Muenchen München. Renamed places too: Belgaum finds Belagavi, Gulbarga Kalaburagi, Bombay Mumbai.
- **Offline areas.** Layers → Offline → Save this area keeps the map on screen for use without a connection: borders and “what’s here”, OpenStreetMap roads and warnings, heights, and search for the places in it. Saved areas are listed with their size; update or delete them there.
- **Borders in the past.** Layers → Map views → Borders in the past: pick a year (or open a link with `y=1956`) to see the borders of that time worldwide from OpenHistoricalMap, and tap to see the country, state and district a spot belonged to then, next to today's answer.
- **SOS.** Finds you by GPS and shows the emergency numbers for the country you are in (from Google's libphonenumber data), with a message giving your coordinates, Plus Code, place and police station limits, ready to send by SMS or WhatsApp.
- **Height on tap.** The sheet shows the height above sea level for any spot on land, and the approximate sea depth offshore.
- **Report a wrong border** in one tap. It opens a pre-filled GitHub issue.
- Works as an installable app (PWA). India's outline follows the Survey of India.

## Coverage (first release)
| Layer | Coverage | Source |
|---|---|---|
| Country, state | World (Natural Earth); India from the Survey of India | DataMeet / ramSeraph, Natural Earth |
| Sea borders | World oceans | Marine Regions Maritime Boundaries v12 (CC BY 4.0) |
| Roads, railways, water | World | OpenStreetMap via OpenFreeMap |
| Terrain and heights | World (30 m) | Mapterhorn (Copernicus GLO-30 DEM); sea depth from ETOPO1 |
| Railway stations | World | OpenStreetMap via Overture Maps; overview lines Natural Earth |
| Airports, runways | World | OurAirports (public domain) |
| Postal codes | ~120 countries (points) | GeoNames (CC BY 4.0) |
| District, taluk/tehsil | All of India (current LGD boundaries, ~785 districts, ~6,470 sub-districts) | LGD / Bharat Maps via DataMeet |
| Village | ~585,000 villages, all states except HP, J&K, Sikkim and the North-East hill states (missing in the source) | LGD / Bharat Maps via DataMeet |
| Assembly / Lok Sabha constituency | All of India (some states pre-delimitation) | LGD / ECI via DataMeet |
| PIN code areas | Most of India | India Post via data.gov.in |
| Police station limits | Karnataka, Tamil Nadu, Telangana, Andhra Pradesh, Bihar, Delhi, Rajasthan | State GIS portals via DataMeet |
| City wards | Bengaluru (BBMP, 243 wards) | K-GIS via DataMeet |

Details and licences: [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md). Borders are indicative and must not be used for legal purposes.

## How it works
```
open data (parquet / geojson) ──► pipeline/build.py ──► web/tiles/*.pmtiles   vector tiles, one file per layer (tippecanoe)
                                                    ├─► web/search/abc.json   prefix search index
                                                    └─► web/shapes/<layer>/<id>.json  borders for KML/GeoJSON download
web/ (MapLibre GL + PMTiles, plain JS, no build step) ──► GitHub Pages
```
"What's here" reads the most detailed tile of every layer under the tapped point straight from the PMTiles files and runs a point-in-polygon test in the browser (`web/mvt.js`), so no server is needed.

## Run it yourself
```bash
pip install -r pipeline/requirements.txt          # plus tippecanoe: brew install tippecanoe, or build github.com/felt/tippecanoe
python pipeline/build.py --villages KARNATAKA --police Karnataka   # quick build (~5 min); omit the flags for all of India
bash pipeline/fetch_fonts.sh                       # label fonts
python pipeline/serve.py                           # http://localhost:8000
```

## Deployment
Every push to `main` runs [`.github/workflows/build-and-deploy.yml`](.github/workflows/build-and-deploy.yml). It downloads the open data, builds the tiles (or reuses the cached build when only the app changed) and publishes `web/` to GitHub Pages. It also refreshes the data monthly. Each run writes its build report to the [`build-reports`](../../tree/build-reports) branch.

One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

## Working on it with Claude Code
Open the repo in Claude Code (claude.ai/code works on a phone). [`CLAUDE.md`](CLAUDE.md) has the goals and rules, [`docs/ROADMAP.md`](docs/ROADMAP.md) has the plan, and each open GitHub issue is a self-contained task. A good prompt is *"Read CLAUDE.md, then do issue #N"*.

## Licence
Code: MIT. Data: each source keeps its own licence (mostly CC0 / public domain; India Post data is GODL; Bengaluru wards are CC BY-SA 2.5 IN; sea borders and postal codes are CC BY 4.0). The street map and the railway station layer are © OpenStreetMap contributors under the ODbL: the station tiles and search entries are a derivative database, so they are shared under the ODbL too. See [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md).
