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
| Street base map | OpenStreetMap via OpenFreeMap (`tiles.openfreemap.org/styles/liberty`) | loaded by the browser | ODbL, © OpenStreetMap contributors | Its own border lines are hidden |
| Label font | Noto Sans Regular glyphs from `protomaps/basemaps-assets` | fetched by `pipeline/fetch_fonts.sh` | SIL Open Font License 1.1 | Self-hosted so borders never depend on a font server |
| Satellite base map | EOX Sentinel-2 cloudless **2016** | `tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/...` | CC BY 4.0 | Newer EOX mosaics are CC BY-NC-SA (non-commercial only) |

Release URL pattern: `https://github.com/ramSeraph/indian_admin_boundaries/releases/download/<tag>/<file>`. Licence notes: https://github.com/ramSeraph/indianopenmaps/blob/main/DATA_LICENSE.md.

## Candidates for later (see ROADMAP)
- ramSeraph releases `blocks`, `panchayats`, `urban`, `forests`, `historical` (district boundaries 1941–2001 + change tables 1951–2024).
- K-GIS Karnataka hobli and village layers (source.coop `krishnaglodha/ksrsac-gis`; licence to confirm).
- Ward boundaries for other cities: `datameet/Municipal_Spatial_Data` (CC BY-SA).
- World: geoBoundaries CGAZ ADM2 and per-country ADM3+ (large; CC BY 4.0 / per boundary).

## Not allowed
Google Maps / Google Earth content of any kind, data scraped from map apps, and datasets without a clear licence. Bhoomi / Dishaank land-parcel data is not open: link out, don't copy.
