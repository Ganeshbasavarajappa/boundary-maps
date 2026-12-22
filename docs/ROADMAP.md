# Roadmap

## v1 (this release)
- [x] All-India districts, taluks/tehsils and ~585k villages from LGD; world countries and provinces from Natural Earth; India outline from the Survey of India
- [x] Overlays: assembly and Lok Sabha constituencies, PIN code areas, police station limits (7 states), Bengaluru wards
- [x] Tap / locate → every jurisdiction for that spot (works at any zoom, even for hidden layers)
- [x] Search that outlines (village, taluk, district, constituency, PIN; "name, district" filter; Survey-of-India alternate spellings)
- [x] KML / GeoJSON download, share links, saved places, distance/area measure (acres + guntas), report-a-wrong-border link
- [x] Streets / satellite / borders-only base maps, PWA install
- [x] CI: build data → cache → GitHub Pages, monthly refresh, build report branch

## v1.1 (December 2026)
- [x] Sea borders: territorial sea, contiguous zone, EEZ, maritime boundary lines with treaty years, "whose waters is this?" on tap, high seas (#11)
- [x] Map views: roads with NH/SH numbers, railways and stations, rivers, lakes and tanks, on any base map (#12)
- [x] Terrain: hill shading, contour lines in metres, 3D tilt, height above sea level and sea depth on tap (#13)

## v1.2 (December 2026)
- [x] Railways worldwide: overview lines at every zoom, station names from zoom 7 by importance, station codes, tap and search stations
- [x] Airports worldwide (OurAirports): international/domestic, IATA/ICAO, runways, tap and search
- [x] Roads view shows every OpenStreetMap road class; "Add a missing road or place" opens an OpenStreetMap note
- [x] Postal codes outside India: nearest code from GeoNames (#14 continues for real postcode areas)

## v1.3 (December 2026): for travellers and explorers everywhere
- [x] Road warnings worldwide: roads and bridges under construction, fords, closed roads (#20)
- [x] Location codes: Plus Code, UTM/MGRS, DIGIPIN, degrees; search by any of them (#21)
- [x] SOS: GPS fix, the local emergency numbers (240 countries), a message to send (#22)
- [x] Parks, reserves and forests view; the sheet says when a spot is inside one (#23)
- [x] Trek planner: distance, climb, elevation profile, places along a route (#24)
- [x] Save an area for offline use (#25)
- [x] Spelling-tolerant search (#26)
- [x] Boundary history slider, worldwide from OpenHistoricalMap (#27)
- [ ] India's districts at each census, 1941–2001 (#27): India State Stories digitised them, but its site says "All rights reserved" and shares the files on request, and the GitHub copy states no licence. Waiting for permission before using them.

## Next (each is a GitHub issue)
1. **Gram panchayat boundaries**: dissolve villages by `gp_code` into a `panchayat` level between taluk and village.
2. **Block (CD block) boundaries** as an overlay, dissolved from villages by `block_lgd` or from the ramSeraph `blocks` release.
3. **Karnataka hoblis** from K-GIS (source.coop `ksrsac-gis/hobli/`), shown between taluk and village in Karnataka.
4. **History mode**: year slider using ramSeraph `historical` district boundaries (1941–2001) and change tables; port the Karnataka 1956–2026 timeline.
5. **More city wards**: Mumbai, Chennai, Delhi, Hyderabad, Pune, Kolkata, Ahmedabad (datameet `Municipal_Spatial_Data`), plus the new Greater Bengaluru corporations when published.
6. **Missing villages**: HP, J&K, Sikkim, North-East (ramSeraph `bhuvan_villages` / `Bhuvan_JK_Villages`).
7. **Local-language names** (Kannada, Hindi, Tamil…) from LGD or Wikidata, shown under the English name and searchable.
8. **Land-record links per state** (Bhulekh portals), shown in the sheet for that state.
9. **Offline**: cache the tiles of an area you choose, for field use without signal.
10. **World level 2+**: geoBoundaries ADM2 (districts/counties) worldwide, with search (#9).
13. **Postal codes outside India** (#14), **city wards worldwide** (#15), **street-level detail** (#16).
11. **Accounts and community corrections** (optional backend, e.g. Supabase): sync saved places across devices and review boundary reports.
12. **Performance**: measure first load on a slow 4G phone and trim what loads first.
