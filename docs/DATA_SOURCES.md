# Data sources

Every dataset must be open, credited in the app (`attribution` in `config/layers.json`) and listed here.

| Layer | Dataset | Download used by the build | Licence | Notes |
|---|---|---|---|---|
| Country (world) | Natural Earth 1:10m admin-0, **India's point of view** | `nvkelso/natural-earth-vector` `ne_10m_admin_0_countries_ind.geojson` | Public domain | India removed and replaced by the SOI outline; neighbours cut to it |
| State / province (world) | Natural Earth 1:10m admin-1 | `ne_10m_admin_1_states_provinces.geojson` | Public domain | Indian states removed (replaced below) |
| State (India) + India outline | Survey of India states (`SOI_States`) | `ramSeraph/indian_admin_boundaries` release `states` | CC0 (attribute DataMeet + Survey of India) | Includes the inter-state disputed areas, labelled "Disputed area (…)" |
| District | LGD / Bharat Maps (`LGD_Districts`) | release `districts` | CC0 (attribute DataMeet + LGD/NIC) | ~785 districts, LGD codes |
| Taluk / tehsil | LGD / Bharat Maps (`LGD_Subdistricts`) | release `subdistricts` | CC0 (attribute DataMeet + LGD/NIC) | ~6,470 sub-districts |
| Village | LGD / Bharat Maps (`LGD_Villages`) | release `villages` | CC0 (attribute DataMeet + LGD/NIC) | 584,615 villages with gram panchayat and block names. Missing in source: HP, J&K, Sikkim, Meghalaya, Mizoram, Manipur, Nagaland, Arunachal Pradesh |
| Assembly constituency | LGD / Bharat Maps / ECI (`LGD_Assembly_Constituencies`) | release `constituencies` | CC0 (attribute DataMeet + source) | Assam, J&K, Jharkhand, Manipur, Arunachal, Nagaland marked "pre-delimitation" |
| Lok Sabha constituency | LGD / Bharat Maps / ECI (`LGD_Parliament_Constituencies`) | release `constituencies` | CC0 | |
| PIN code area | India Post via data.gov.in (`Datagov_Pincode_Boundaries`) | release `postal` | GODL-India | 19,312 PIN areas |
| Police station limits | K-GIS (Karnataka), TNGIS (Tamil Nadu), TRAC (Telangana), APSAC (Andhra Pradesh), i-Bhugoal (Bihar), GSDL (Delhi), Rajdharaa (Rajasthan) | release `police` | CC0 (attribute DataMeet + state portal) | Other states: not published yet |
| City ward (Bengaluru) | BBMP 243 wards (2022 delimitation) from K-GIS | `datameet/Municipal_Spatial_Data` `Bangalore/BBMP.geojson` | CC BY-SA 2.5 India | Share-alike applies to this layer |
| Sea borders (zones + boundary lines) | Marine Regions **Maritime Boundaries Geodatabase v12** (Flanders Marine Institute, 2023): `eez`, `eez_12nm`, `eez_24nm`, `eez_internal_waters`, `eez_boundaries` | WFS `geo.vliz.be/geoserver/MarineRegions/wfs` (GeoJSON) | CC BY 4.0, cite "Flanders Marine Institute (2023). Maritime Boundaries Geodatabase, version 12. https://doi.org/10.14284/628" | Other countries' zones are cut where they overlap India's SOI outline. Normal baselines (coastlines) are not drawn |
| Map views: roads, railways, rivers and lakes | OpenStreetMap via OpenFreeMap vector tiles (`tiles.openfreemap.org/planet`, OpenMapTiles schema) | loaded by the browser | ODbL, © OpenStreetMap contributors | Highway numbers are OSM `ref` tags |
| Terrain, contour lines, 3D, height on tap | Mapterhorn terrain tiles (`tiles.mapterhorn.com/{z}/{x}/{y}.webp`, terrarium, 512 px, z0–12 worldwide) built mainly from Copernicus GLO-30 | loaded by the browser | Copernicus DEM licence (free, attribution: © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018 provided under COPERNICUS by the EU and ESA); full list at mapterhorn.com/attribution | Contours are drawn in the browser by `maplibre-contour` 0.2.0 (BSD-3-Clause, from unpkg). Heights are a surface model: they include trees and buildings |
| Sea depth on tap | Mapzen terrain tiles on AWS Open Data (`s3.amazonaws.com/elevation-tiles-prod/terrarium`), ETOPO1 offshore | loaded by the browser | Open data; credit Mapzen and NOAA ETOPO1 | ~1.8 km grid, approximate |
| Railway, halt and metro stations (worldwide) | OpenStreetMap `railway=station/halt` as published by **Overture Maps** (base theme, `infrastructure`, subtype `transit`), latest release found from the S3 listing | DuckDB over `s3://overturemaps-us-west-2/release/<release>/theme=base/type=infrastructure/*` | ODbL, © OpenStreetMap contributors | Station code from the OSM `railway:ref` tag; first zoom by importance (junctions/central 7, Wikidata-linked 8, others 9, halts and metro 11) |
| Overview railway lines (zoom 3–10) | Natural Earth 10m railroads | `nvkelso/natural-earth-vector` geojson on GitHub | Public domain | Detailed OpenStreetMap railways from OpenFreeMap take over (main lines from zoom 8, all from 10) |
| Airports and runways (worldwide) | **OurAirports** `airports.csv`, `runways.csv`: large and medium airports, small ones with scheduled flights | `davidmegginson/ourairports-data` on GitHub | Public domain | "International" = large airports and names containing "International" |
| Postal codes outside India | **GeoNames** postal codes `allCountries.zip` (~120 countries) | `download.geonames.org/export/zip/` | CC BY 4.0 (credit GeoNames); UK codes contain Royal Mail data © Royal Mail | Points, so the app shows the *nearest* postal code. Canada, the Netherlands and the UK: first part of the code only; China, Chile, Ireland, Malta, Argentina, Brazil: partial codes |
| Road warnings and protected areas (worldwide) | **OpenStreetMap** in the OpenFreeMap tiles the map views already use: `transportation` (`*_construction` classes, `brunnel=ford`, `access`) and `park` (national parks, nature reserves, protected areas such as reserve forests) | `tiles.openfreemap.org/planet` | ODbL (© OpenStreetMap contributors) | Read from the zoom-14 tile under a tapped spot, so only as current as OpenStreetMap |
| Offline areas | The same OpenStreetMap tiles from **OpenFreeMap**, saved in the browser when someone saves an area | `tiles.openfreemap.org` | ODbL (data), OpenFreeMap terms | Each download stays within OpenFreeMap's limits for offline use: at most 3,000 tiles and 50 MB, 4 requests at a time |
| Borders in the past | **OpenHistoricalMap**: boundary lines, labels and areas with start and end dates, worldwide (vector tiles) | `vtiles.openhistoricalmap.org` (`maps/ohm.json`, `maps/ohm_admin.json`) | CC0 (public domain) | Credit requested: "OpenHistoricalMap contributors". Coverage depends on its volunteers |
| Emergency numbers (SOS) | **Google libphonenumber** `ShortNumberMetadata.xml`: the emergency number patterns for 240 countries and territories | `raw.githubusercontent.com/google/libphonenumber/master/resources/` | Apache 2.0 | Turned into `web/emergency.json` at deploy time by `pipeline/emergency_numbers.py`; the app falls back to 112. A few main numbers are set by hand where libphonenumber is out of date or ambiguous, each checked against an official source (Oman 9999, Royal Oman Police; Colombia 123; Honduras 911, SNE-911 law of 2015; Nigeria 112, NCC) |
| Location codes | **Plus Codes** (Open Location Code specification), **DIGIPIN** (India Post technical document; reference code Apache 2.0), UTM and MGRS (public standards) | `github.com/google/open-location-code`, `indiapost.gov.in/digipin` | Apache 2.0 | Computed in the browser by `web/geocodes.js`; `tests/test_geocodes.py` checks it against the official libraries |
| Street base map | OpenStreetMap via OpenFreeMap (`tiles.openfreemap.org/styles/liberty`) | loaded by the browser | ODbL, © OpenStreetMap contributors | Its own border lines are hidden |
| Label font | Noto Sans Regular glyphs from `protomaps/basemaps-assets` | fetched by `pipeline/fetch_fonts.sh` | SIL Open Font License 1.1 | Self-hosted so borders never depend on a font server |
| Satellite base map | EOX Sentinel-2 cloudless **2016** | `tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/...` | CC BY 4.0 | Newer EOX mosaics are CC BY-NC-SA (non-commercial only) |

Release URL pattern: `https://github.com/ramSeraph/indian_admin_boundaries/releases/download/<tag>/<file>`. Licence notes: https://github.com/ramSeraph/indianopenmaps/blob/main/DATA_LICENSE.md.

## Candidates for later (see ROADMAP)
- ramSeraph releases `blocks`, `panchayats`, `urban`, `forests`, `historical` (district boundaries 1941–2001 + change tables 1951–2024).
- K-GIS Karnataka hobli and village layers (source.coop `krishnaglodha/ksrsac-gis`; licence to confirm).
- Ward boundaries for other cities: `datameet/Municipal_Spatial_Data` (CC BY-SA).
- World: geoBoundaries CGAZ ADM2 and per-country ADM3+ (large; CC BY 4.0 / per boundary).

## Not allowed (and why the map views use OpenStreetMap)
Google Maps / Google Earth content of any kind, data scraped from map apps, and datasets without a clear licence. Bhoomi / Dishaank land-parcel data is not open: link out, don't copy.
