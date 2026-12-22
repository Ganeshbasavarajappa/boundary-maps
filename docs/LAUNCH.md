# Going live: plan

The app is already public at https://ganeshbasavarajappa.github.io/boundary-maps/. "Going live" means it holds up when many people use it, and they can find it, trust it and report problems.

## What limits it today
| Limit | Today | Effect |
|---|---|---|
| Traffic | GitHub Pages: about 100 GB a month (soft limit) | Measured: 1.3 MB for a short visit (open, search, one tap). Planning on 5 MB for a longer session, that is roughly 20,000 sessions a month |
| Site size | GitHub Pages: 1 GB | Nearly full; `pipeline/pack.py` stops a deploy that is over it. New layers need other storage |
| Purpose | GitHub Pages is not meant for running a business | Move before adding ads, payments or a paid plan |
| Single points of failure | unpkg (map library), OpenFreeMap (streets), Mapterhorn (heights) are free public services | If unpkg is down, the map can't start for a first-time visitor |

## Stage 1: private beta (weeks 1-2), no cost
- [ ] Owner tests on a real Android phone and an iPhone: map views, trek planner, saving an offline area and airplane mode, SOS (don't place the call).
- [ ] 20 to 30 testers from different states and 2 or 3 other countries. Ask each to look up five places they know well.
- [ ] Fix wrong-answer reports first, then crashes, then looks.
- [ ] Serve the map library from our own site instead of unpkg.
- **Go to stage 2 when:** no known crash, and testers found the right taluk and district for at least 95% of the places they know.

## Stage 2: own domain and storage (weeks 3-4)
- [ ] Owner: buy a domain and open a Cloudflare account (both need the owner's own details and payment).
- [ ] Put `tiles/`, `search/` and `shapes/` in Cloudflare R2 behind the domain. Free each month: 10 GB stored, 10 million reads, no charge for traffic. The data is about 1 GB.
- [ ] Keep the app itself on GitHub Pages under the domain. Old links redirect.
- [ ] R2 needs CORS for the domain and HTTP Range (PMTiles). Keep the Pages copy until a week has passed without errors.
- [ ] Uptime check on the page, one border file and one search file, with an alert to the owner.
- [ ] Decide on visitor counts. None are collected now; a cookie-free counter is enough. Update `privacy.html` first.

## Stage 3: public launch (weeks 5-6)
- [ ] A feedback form that needs no GitHub account.
- [ ] Post where the need is: DataMeet, OpenStreetMap India, trekking groups, r/india and r/karnataka, civic groups, Show HN. One post a day, so problems surface one group at a time.
- [ ] Short demo video: "Which panchayat is this?" answered in one tap.
- [ ] Optional: Google Play listing as a Trusted Web Activity (developer account needed).

## Stage 4: after launch
- [ ] Monthly data refresh (already scheduled) with a look at the build report.
- [ ] Fix wrong borders at the source where possible (OpenStreetMap, LGD).
- [ ] Accounts and sync (#10), only if people ask for them.

## Check before the public launch
- [ ] Written permission or a clear licence for every dataset (`DATA_SOURCES.md`). Not used for this reason: census-year districts (#28), Karnataka hoblis (#2).
- [ ] India's outline follows the Survey of India in every view, including "Borders in the past", which draws OpenHistoricalMap's own lines. Have someone who knows the map rules look at this before promoting that view in India.
- [ ] SOS numbers checked by a local for the ten countries with the most visitors.
- [ ] "Indicative, not for legal use" visible in the sheet and the About panel.
