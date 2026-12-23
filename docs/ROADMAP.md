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
- [ ] India's districts at each census, 1941–2001 (#28): India State Stories digitised them, but its site says "All rights reserved" and shares the files on request, and the GitHub copy states no licence. Waiting for permission before using them.

## v1.4 (December 2026): every ticket that open data allows
- [x] Gram panchayat borders (#1), wards for 23 cities (#4), villages for Himachal Pradesh, Mizoram, Sikkim and J&K, and a small part of Nagaland, Manipur and Meghalaya (#5 stays open for the rest)
- [x] Land-record links for 31 states and union territories (#7), districts worldwide (#9)
- [x] ZIP code areas in the USA (#14), house numbers, shops and a street-photo link (#16), saved places to and from a file (part of #10)
- [x] Search and shape files are gzipped at deploy time, which makes room under the 1 GB limit

## v1.5 (December 2026)
- [x] Names in the local language for Indian states, districts, taluks and villages, in the sheet and in search (#6)
- [x] Neighbourhoods and city districts worldwide (#15)

## v1.6 (December 2026)
- [x] Tabs (Explore, Directions, Layers, Measure, Saved) that stay on screen at any page zoom, screen size and in "desktop site"; draggable card; place chip; pin; larger text
- [x] Directions from A to B: drive, cycle, walk; other routes; turns; places on the way; links

## Next (each is a GitHub issue)
0. **Streets, shops and addresses in From / To**: needs a geocoder whose terms allow it (Photon and Nominatim could not be tested yet)
1. **Accounts and sync** (#10): needs the owner's Supabase project.
2. **Karnataka hoblis** (#2) and **census-year districts** (#28): need permission from K-GIS and India State Stories.
3. **Villages of Arunachal Pradesh, Meghalaya, Manipur and Nagaland** (#5): the open sources cover 0 to 24% of the land.
4. **Going live**: see [LAUNCH.md](LAUNCH.md).
