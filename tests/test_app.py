"""Browser test of the app at phone size, with every outside service replaced by synthetic data:
OpenFreeMap (base style, OpenStreetMap tiles, fonts), Mapterhorn and AWS elevation tiles, unpkg scripts.

setup (once):
  pip install playwright numpy pillow && python -m playwright install chromium
  npm install --prefix tests maplibre-gl@4.7.1 pmtiles@3.2.1 maplibre-contour@0.2.0
  python tests/make_osm_sample.py && python tests/make_ohm_sample.py
  python tests/make_sea_sample.py build/raw && python tests/make_places_sample.py build/raw
  OVERTURE_RELEASE=2026-12-16.0 python pipeline/build.py --villages KARNATAKA,KERALA --police Karnataka   # airports, overview railways: GitHub
  bash pipeline/fetch_fonts.sh
  python pipeline/emergency_numbers.py web/emergency.json    # SOS numbers (needs GitHub)
run:
  python tests/test_app.py          # prints checks; screenshots in tests/out/
Synthetic terrain: 900 m everywhere with a 1,500 m hill at Nandi Hills (13.37, 77.68). Sea depth: 2,500 m everywhere."""
import asyncio, json, io, re, subprocess, sys, time
from pathlib import Path
import numpy as np
from PIL import Image
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
T = ROOT / "tests"
NM = T / "node_modules"
OUT = T / "out"
PORT = 8797
SCRIPTS = {"maplibre-gl.js": NM / "maplibre-gl/dist/maplibre-gl.js", "maplibre-gl.css": NM / "maplibre-gl/dist/maplibre-gl.css",
           "pmtiles.js": NM / "pmtiles/dist/pmtiles.js", "index.min.js": NM / "maplibre-contour/dist/index.min.js"}
STREETS = {"version": 8, "glyphs": "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
           "sources": {"openmaptiles": {"type": "vector", "url": "https://tiles.openfreemap.org/planet"}},
           "layers": [{"id": "background", "type": "background", "paint": {"background-color": "#f8f4f0"}},
                      {"id": "water", "type": "fill", "source": "openmaptiles", "source-layer": "water", "paint": {"fill-color": "#a0c8f0"}},
                      {"id": "road", "type": "line", "source": "openmaptiles", "source-layer": "transportation", "paint": {"line-color": "#fff", "line-width": 2}},
                      {"id": "boundary", "type": "line", "source": "openmaptiles", "source-layer": "boundary", "paint": {"line-color": "#999"}}]}
EMPTY_PNG = io.BytesIO(); Image.new("RGBA", (1, 1)).save(EMPTY_PNG, "PNG"); EMPTY_PNG = EMPTY_PNG.getvalue()
FAIL = []


def check(ok, what):
    print(("PASS " if ok else "FAIL ") + what)
    if not ok:
        FAIL.append(what)


def terrarium(z, x, y, size, height, fmt):
    n, i = 2 ** z, (np.arange(size) + 0.5) / size
    lng = (x + i) / n * 360 - 180
    lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * (y + i) / n))))
    LNG, LAT = np.meshgrid(lng, lat)
    v = height(LAT, LNG) + 32768
    rgb = np.dstack([np.floor(v / 256), np.floor(v) % 256, np.floor((v - np.floor(v)) * 256)]).astype("uint8")
    buf = io.BytesIO()
    Image.fromarray(rgb, "RGB").save(buf, fmt, **({"lossless": True} if fmt == "WEBP" else {}))
    return buf.getvalue()


def hill(lat, lng):
    return 900 + 600 * np.exp(-((lat - 13.37) ** 2 + (lng - 77.68) ** 2) / (2 * 0.04 ** 2))


def polyline(pts):   # Google's encoded polyline format, as OSRM sends it
    out, prev = "", (0, 0)
    for lng, lat in pts:
        cur = (round(lat * 1e5), round(lng * 1e5))
        for a, b in zip(cur, prev):
            v = (a - b) << 1
            v = ~v if a < b else v
            while v >= 32:
                out += chr((32 | (v & 31)) + 63); v >>= 5
            out += chr(v + 63)
        prev = cur
    return out


ROUTE_CALLS = []


async def osrm(r):   # the route service: two routes between the ends asked for, bent north and south
    u = r.request.url
    ROUTE_CALLS.append((time.time(), u))
    m = re.search(r"/routed-(car|bike|foot)/route/v1/driving/([-\d.]+),([-\d.]+);([-\d.]+),([-\d.]+)\?", u)
    a, b = (float(m[2]), float(m[3])), (float(m[4]), float(m[5]))
    cors = {"Access-Control-Allow-Origin": "*"}
    if a[1] < 5:   # south of 5° N: no road
        return await r.fulfill(json={"code": "NoRoute", "message": "Impossible route between points"}, status=400, headers=cors)
    def route(bend, km, sec, via):
        mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + bend)
        man = lambda t, mod, at, **k: {"type": t, "modifier": mod, "location": list(at), "bearing_after": 225, **k}
        steps = [{"name": "", "distance": 100, "maneuver": man("depart", None, a)}, {"name": "Tekal Road", "ref": "SH99", "distance": 5000, "maneuver": man("turn", "right", a)},
                 {"name": "Tekal Road", "ref": "SH99", "distance": 900, "maneuver": man("new name", "straight", mid)},
                 {"name": "", "ref": "SH95", "distance": 50, "maneuver": man("roundabout", "left", mid, exit=2)}, {"name": "", "ref": "SH95", "distance": 9000, "maneuver": man("exit roundabout", "left", mid)},
                 {"name": "", "distance": 0, "maneuver": man("arrive", "left", b)}]
        return {"distance": km * 1000, "duration": sec, "geometry": polyline([a, mid, b]), "legs": [{"summary": via, "steps": steps}]}
    await r.fulfill(json={"code": "Ok", "waypoints": [{"distance": 4}, {"distance": 700}],
                          "routes": [route(0.03, 36.5, 2128, "SH99, SH95"), route(-0.05, 41.2, 2700, "NH75")]}, headers=cors)


async def routes(pg):
    await pg.route("https://routing.openstreetmap.de/**", osrm)
    async def unpkg(r):
        u = r.request.url.split("?")[0]
        for k, v in SCRIPTS.items():
            if u.endswith(k):
                return await r.fulfill(path=v, headers={"Access-Control-Allow-Origin": "*"})
        await r.abort()

    async def ofm(r):
        u = r.request.url
        if "/styles/" in u:
            return await r.fulfill(json=STREETS)
        if u.endswith("/planet"):
            return await r.fulfill(json={"tilejson": "3.0.0", "tiles": ["https://tiles.openfreemap.org/t/{z}/{x}/{y}.pbf"], "minzoom": 0, "maxzoom": 14})
        m = re.search(r"/t/(\d+)/(\d+)/(\d+)\.pbf", u)
        if m:
            f = T / "fixtures/osm_tiles" / m[1] / m[2] / f"{m[3]}.pbf"
            return await r.fulfill(body=f.read_bytes() if f.exists() else b"", content_type="application/x-protobuf")
        m = re.search(r"/fonts/[^/]+/(\d+-\d+)\.pbf", u)
        if m:
            return await r.fulfill(path=ROOT / "web/fonts/Noto Sans Regular" / f"{m[1]}.pbf")
        await r.abort()

    async def dem(r):
        z, x, y = map(int, re.search(r"/(\d+)/(\d+)/(\d+)\.webp", r.request.url).groups())
        await r.fulfill(body=terrarium(z, x, y, 512, hill, "WEBP"), content_type="image/webp", headers={"Access-Control-Allow-Origin": "*"})

    async def bathy(r):
        z, x, y = map(int, re.search(r"/(\d+)/(\d+)/(\d+)\.png", r.request.url).groups())
        await r.fulfill(body=terrarium(z, x, y, 256, lambda la, lo: la * 0 - 2500, "PNG"), content_type="image/png", headers={"Access-Control-Allow-Origin": "*"})

    async def ohm(r):   # OpenHistoricalMap: TileJSON and tiles from tests/make_ohm_sample.py
        u = r.request.url.split("?")[0]
        m = re.search(r"/maps/(ohm|ohm_admin)\.json$", u)
        if m:
            return await r.fulfill(json={"tilejson": "3.0.0", "tiles": [f"https://vtiles.openhistoricalmap.org/maps/{m[1]}/{{z}}/{{x}}/{{y}}.pbf"],
                                         "minzoom": 0, "maxzoom": 10, "attribution": "OpenHistoricalMap"}, headers={"Access-Control-Allow-Origin": "*"})
        m = re.search(r"/maps/(ohm|ohm_admin)/(\d+)/(\d+)/(\d+)\.pbf$", u)
        if m:
            f = T / "fixtures/ohm_tiles" / m[1] / m[2] / m[3] / f"{m[4]}.pbf"
            return await r.fulfill(body=f.read_bytes() if f.exists() else b"", content_type="application/x-protobuf", headers={"Access-Control-Allow-Origin": "*"})
        await r.abort()

    await pg.route("https://vtiles.openhistoricalmap.org/**", ohm)
    await pg.route("https://unpkg.com/**", unpkg)
    await pg.route("https://tiles.openfreemap.org/**", ofm)
    await pg.route("https://tiles.maps.eox.at/**", lambda r: r.fulfill(body=EMPTY_PNG, content_type="image/png"))
    await pg.route("https://tiles.mapterhorn.com/**", dem)
    await pg.route("https://s3.amazonaws.com/**", bathy)


def pixels(path, rgb, tol=40):
    a = np.asarray(Image.open(path).convert("RGB")).astype(int)
    return int((np.abs(a - np.array(rgb)).sum(axis=2) < tol).sum())


async def sheet_at(pg, at, wait_height=True):
    lat, lng = at.split(",")
    await pg.goto(f"http://localhost:{PORT}/?r={at}#map=9/{lat}/{lng}&at={at}")
    if wait_height:
        await pg.wait_for_selector("#elevRow .row", timeout=30000)
    else:
        await pg.wait_for_timeout(4000)
    return (await pg.inner_text("#sheetBody")).replace("\n", " | ")


async def main():
    OUT.mkdir(exist_ok=True)
    subprocess.run([sys.executable, str(ROOT / "pipeline/search_index.py"), str(ROOT / "web/search")], check=True)   # sound-alike index (deploy step)
    subprocess.run([sys.executable, str(ROOT / "pipeline/pack.py"), str(ROOT / "web")], check=True)   # gzip, as deployed
    srv = subprocess.Popen([sys.executable, str(ROOT / "pipeline/serve.py"), str(PORT)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1.5)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(args=["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
            pg = await (await b.new_context(viewport={"width": 400, "height": 860})).new_page()
            errors = []
            pg.on("pageerror", lambda e: errors.append(str(e)))
            await routes(pg)
            await pg.goto(f"http://localhost:{PORT}/#map=11.6/13.0/77.62")
            await pg.wait_for_timeout(4000)
            await pg.click("#layersBtn")
            for v in ("roads", "rail", "water"):
                await pg.check(f'[data-view="{v}"]')
            await pg.click("#layersBtn")
            await pg.wait_for_timeout(2500)
            await pg.screenshot(path=OUT / "views.png")
            check(pixels(OUT / "views.png", (234, 88, 12)) > 500, "roads view draws the national highway in orange")
            check(pixels(OUT / "views.png", (124, 58, 237)) > 100, "railway view draws the metro line in purple")
            await pg.click("#layersBtn"); await pg.check('[data-view="terrain"]'); await pg.wait_for_timeout(500); await pg.click("#layersBtn")
            await pg.evaluate("location.hash='#map=12.3/13.37/77.68'")
            await pg.wait_for_timeout(5000)
            await pg.screenshot(path=OUT / "terrain.png")
            # contour lines are semi-transparent brown: on this test's light background they blend to about (190, 160, 127)
            check(pixels(OUT / "terrain.png", (190, 160, 127), 45) > 200, "terrain view draws contour lines")
            await pg.click("#layersBtn"); await pg.check('[data-view="3d"]'); await pg.wait_for_timeout(500); await pg.click("#layersBtn")
            await pg.wait_for_timeout(3000)
            check(await pg.locator(".maplibregl-ctrl-compass").count() == 1, "3D shows the compass")
            check(re.search(r"#map=[\d.]+/[\d.]+/[\d.]+/[-\d.]+/[1-9]", await pg.evaluate("location.hash")) is not None, "3D tilts the map")
            # turning terrain off while in 3D must keep the map tilted (MapLibre 4.7's style diff can't change terrain)
            await pg.click("#layersBtn"); await pg.uncheck('[data-view="terrain"]'); await pg.click("#layersBtn"); await pg.wait_for_timeout(2500)
            check(await pg.locator(".maplibregl-ctrl-compass").count() == 1 and
                  re.search(r"#map=[\d.]+/[\d.]+/[\d.]+/[-\d.]+/[1-9]", await pg.evaluate("location.hash")) is not None,
                  "3D stays on and tilted when terrain is turned off")
            await pg.click("#layersBtn"); await pg.check('input[name=base][value=satellite]'); await pg.click("#layersBtn"); await pg.wait_for_timeout(2500)
            check(await pg.locator(".maplibregl-ctrl-compass").count() == 1, "3D survives a base map change")
            await pg.click("#layersBtn"); await pg.check('input[name=base][value=streets]'); await pg.uncheck('[data-view="3d"]'); await pg.click("#layersBtn")
            await pg.wait_for_timeout(1500)
            check(await pg.locator(".maplibregl-ctrl-compass").count() == 0, "turning 3D off removes the compass")
            t = await sheet_at(pg, "13.37000,77.68000")
            check("1,500 m above sea level" in t, f"height on a hill top: {t[:60]}…")
            t = await sheet_at(pg, "9.95000,76.10000")
            check(t.startswith("Territorial sea of India") and "About 2,500 m" in t, f"territorial sea + depth: {t[:70]}…")
            t = await sheet_at(pg, "9.00000,75.50000")
            check(t.startswith("Exclusive Economic Zone of India"), f"EEZ: {t[:50]}…")
            t = await sheet_at(pg, "3.00000,70.00000")
            check(t.startswith("High seas") and "International waters" in t, f"high seas: {t[:40]}…")
            t = await sheet_at(pg, "4.20000,73.30000")
            check(t.startswith("Archipelagic waters of Maldives"), f"archipelagic waters: {t[:45]}…")
            await pg.goto(f"http://localhost:{PORT}/?r=sea#map=7.2/9.6/79.0")
            await pg.wait_for_timeout(4000)
            await pg.screenshot(path=OUT / "sea.png")
            check(pixels(OUT / "sea.png", (3, 105, 161), 50) > 300, "sea borders draw the India–Sri Lanka line")
            await pg.click("#layersBtn"); await pg.uncheck('[data-layer="sea"]'); await pg.click("#layersBtn"); await pg.wait_for_timeout(1200)
            await pg.screenshot(path=OUT / "sea_off.png")
            check(pixels(OUT / "sea_off.png", (3, 105, 161), 50) == 0, "the Sea borders switch hides every sea line")
            # railways, airports, roads, postal codes
            await pg.goto(f"http://localhost:{PORT}/?r=views#map=12/12.9781/77.5695")
            await pg.wait_for_timeout(2500)
            await pg.click("#layersBtn")
            for v in ("rail", "air", "roads"):
                await pg.check(f'[data-view="{v}"]')
            await pg.click("#layersBtn")
            await pg.wait_for_timeout(3000)
            await pg.mouse.click(200, 430)
            await pg.wait_for_timeout(3000)
            t = (await pg.inner_text("#sheetBody")).replace("\n", " | ")
            check(t.startswith("KSR Bengaluru City Junction") and "Station code SBC" in t, f"tapping a station opens it: {t[:60]}…")
            await pg.click("#sheetClose")   # the open sheet would cover the spot we tap next
            await pg.evaluate("location.hash='#map=11/13.1979/77.7063'")
            await pg.wait_for_timeout(3500)
            await pg.mouse.click(200, 430)
            await pg.wait_for_timeout(3000)
            t = (await pg.inner_text("#sheetBody")).replace("\n", " | ")
            check("International airport" in t and "IATA BLR" in t, f"tapping an airport opens it: {t[:60]}…")
            await pg.click("#sheetClose")
            await pg.evaluate("location.hash='#map=5/13.1979/77.7063'")
            await pg.wait_for_timeout(2500)
            await pg.mouse.click(260, 430)   # 60 px from the airport icon: the tap is about that spot, not the airport
            await pg.wait_for_timeout(3000)
            t = (await pg.inner_text("#sheetBody")).replace("\n", " | ")
            check("IATA BLR" not in t, f"a tap near (not on) an airport is about the spot: {t[:50]}…")
            for q, want, first in (("Bangalore City", "KSR Bengaluru City Junction", False),   # old name (OpenStreetMap old_name)
                                   ("Tokyo", "東京", False),                                    # English name of a non-Latin one
                                   ("HEB", "Hebbal", True),     # same code, same rank: the one nearer the map first
                                   ("SBC", "KSR Bengaluru City Junction", True),
                                   ("Bengaluru", "District", True),   # not HAL Airport, whose OurAirports keyword is "Bengaluru"
                                   ("BLR", "Kempegowda", True)):    # an international airport before a station with that code
                await pg.fill("#q", q)
                await pg.wait_for_timeout(1500)
                got = await pg.inner_text('#results li[data-i="0"]' if first else "#results")
                check(want in got, f"search {q} {'lists first' if first else 'finds'} {want}: {got[:50]}")
            await pg.click('#results li[data-i="0"]')
            await pg.wait_for_timeout(3000)
            check("poi=airport:" in await pg.evaluate("location.hash"), "a picked airport gets a shareable link")
            await pg.click("#sheetClose")
            # spelling-tolerant search: old spellings, transliteration variants and renamed places
            for q, want in (("Tumkur", "Tumakuru"), ("Chikmagalur", "Chikkamagaluru"), ("Hubli", "Hubballi"), ("Kolapur", "Kolhapur"),
                            ("Belgaum", "Belgaum (Belagavi)"), ("Gulbarga", "Kalaburagi"), ("Bangalore", "Bengaluru")):
                await pg.fill("#q", q)
                await pg.wait_for_timeout(1500)
                top = [(await pg.inner_text(f'#results li[data-i="{i}"]')).split("\n")[0] for i in range(3) if await pg.locator(f'#results li[data-i="{i}"]').count()]
                check(any(want in t for t in top), f"search {q} finds {want} near the top (by name): {top}")
            await pg.fill("#q", "Hassan")
            await pg.wait_for_timeout(1500)
            first = await pg.inner_text('#results li[data-i="0"]')
            check(first.startswith("Hassan") and "District" in first, f"a name typed right still comes first: {first[:40]!r}")
            for q, want in (("Hebbal", "Hebbal"), ("560001", "PIN")):   # a short sound-alike (Hubballi) or a code never comes first
                await pg.fill("#q", q)
                await pg.wait_for_timeout(1500)
                first = await pg.inner_text('#results li[data-i="0"]')
                check(want in first and "Hubballi" not in first, f"search {q}: the exact match comes first: {first[:50]!r}")
            await pg.fill("#q", "")
            await pg.evaluate("location.hash='#map=14.2/13.008/77.62'")
            await pg.wait_for_timeout(3500)
            await pg.screenshot(path=OUT / "roads.png")
            check(pixels(OUT / "roads.png", (161, 98, 7), 80) > 40, "roads view draws tracks (every road class)")
            t = await sheet_at(pg, "52.52500,13.36900")
            check("10557" in t and "Nearest postal code" in t, f"postal code outside India: {t[:80]}…")
            t = await sheet_at(pg, "48.13740,11.57550")
            check("80331" in t and "Dinea" not in t, f"a company's code is passed over for the area's: {t[:80]}…")
            # road warnings, protected areas and location codes, from the synthetic OpenStreetMap tiles
            async def sheet_wait(at, sel):
                await sheet_at(pg, at, wait_height=False)
                try:
                    await pg.wait_for_selector(sel, timeout=15000)
                except Exception:
                    pass
                return (await pg.inner_text("#sheetBody")).replace("\n", " | ")
            t = await sheet_wait("12.95000,77.70600", ".warn")
            check("Bridge under construction" in t, f"a bridge under construction is flagged: {t[:90]}…")
            t = await sheet_wait("13.04200,77.64000", ".warn")
            check("Ford" in t, f"a ford is flagged: {t[:80]}…")
            t = await sheet_wait("13.02600,77.61500", ".warn")
            check("Road closed to the public" in t, f"a closed public road is flagged: {t[:80]}…")
            t = await sheet_wait("13.06050,77.70100", "#elevRow .row")
            await pg.wait_for_timeout(1500)
            check("⚠" not in await pg.inner_text("#sheetBody"), "a private driveway is not flagged")
            t = await sheet_wait("27.71720,85.32400", ".codes")
            check("Plus Code" in t and "DIGIPIN" not in t, "no DIGIPIN outside India (Kathmandu)")
            t = await sheet_wait("12.80000,77.58000", "#parkRow .row")
            check("Bannerghatta National Park" in t and "permit" in t, f"a national park is named in the sheet: {t[:100]}…")
            t = await sheet_wait("12.97000,77.75000", "#elevRow .row")
            check("⚠" not in t and "Protected area" not in t, "no warnings where there is nothing to warn about")
            t = await sheet_wait("12.97817,77.56957", ".codes")
            check(all(c in t for c in ("7J4VXHH9+7R", "4P3-JJL-TJ83", "12.97817, 77.56957")), f"the sheet gives Plus Code, DIGIPIN and coordinates: …{t[-160:]}")
            await pg.click(".codes summary")
            t = await pg.inner_text("#sheetBody")
            check("43P GQ 78756 36126" in t and "12°58′41.4″N" in t, "more formats: MGRS and degrees")
            await pg.goto(f"http://localhost:{PORT}/?r=haz#map=14.5/12.951/77.712")
            await pg.wait_for_timeout(3500)
            await pg.screenshot(path=OUT / "hazards.png")
            check(pixels(OUT / "hazards.png", (220, 38, 38), 40) > 150, "the roads view draws roads under construction in red")
            await pg.fill("#q", "kol")
            await pg.wait_for_selector("#results li[data-i='0']", timeout=10000)
            await pg.click("#layersBtn")
            check(await pg.is_hidden("#results") and await pg.is_visible("#panel"), "opening a panel closes the search results (they sit above panels)")
            await pg.click("#layersBtn"); await pg.fill("#q", "")
            await pg.click("#layersBtn"); await pg.check('[data-view="nature"]'); await pg.click("#layersBtn")
            await pg.evaluate("location.hash='#map=11/12.80/77.58'")
            await pg.wait_for_timeout(3500)
            await pg.screenshot(path=OUT / "parks.png")
            check(pixels(OUT / "parks.png", (21, 128, 61), 50) > 150, "the parks view outlines the national park")
            # panchayats, wards of other cities, world districts, ZIP areas, land records, moving saved places
            t = await sheet_at(pg, "13.04821,78.16788")
            check("Gram panchayat" in t and "Land records (Bhoomi)" in t and "Street photos" in t, f"a Karnataka village shows its panchayat and land records: {t[:200]!r}")
            t = await sheet_at(pg, "28.63000,77.22000")
            check("City ward" in t and "Land records (Bhu-lekh)" in t, f"Delhi: ward and land records: {t[:260]!r}")
            t = await sheet_at(pg, "40.75000,-73.99000")
            check("New York" in t and "District / county" in t and re.search(r"ZIP code area \| 100\d\d", t) is not None and "Nearest postal code" not in t, f"Manhattan: county and ZIP area: {t[:300]!r}")
            check(await pg.locator('[data-dl^="district:"]').count() == 0, "no KML button for districts without export files")
            # directions: From and To, travel modes, alternatives, steps, dragging, link
            await pg.goto(f"http://localhost:{PORT}/?r=dir#map=9/13.0/77.9"); await pg.wait_for_timeout(3000)
            chip = await pg.inner_text("#hint")
            check("Kolar" in chip and "›" in chip, f"a chip names the place in the middle of the map: {chip!r}")
            await pg.click("#dirBtn")
            check(await pg.is_visible("#dirBar") and await pg.is_hidden("#top") and await pg.get_attribute("#dirBtn", "aria-current") == "page", "the Directions tab opens From and To")
            check("My location" in await pg.inner_text("#dList") and "Choose on the map" in await pg.inner_text("#dList"), "an empty box offers my location and the map")
            await pg.fill("#dFrom", "kolar"); await pg.wait_for_selector("#dList .tag")
            await pg.press("#dFrom", "Enter"); await pg.wait_for_function("document.querySelector('#dFrom').value.startsWith('Kolar')")
            n = len(ROUTE_CALLS)
            await pg.fill("#dTo", "malur"); await pg.wait_for_selector("#dList .tag"); await pg.wait_for_timeout(300)
            await pg.click("#dList li:has-text('Taluk')"); await pg.wait_for_selector(".d-sum")
            u = ROUTE_CALLS[-1][1]
            check("78.12870,13.13390;77.93950,13.00100" in u, f"a district and a taluk mean their main towns, not the middle of the area: {u[60:110]}")
            check(len(ROUTE_CALLS) == n + 1, "one request for one route")
            t = (await pg.inner_text("#sheetBody")).replace("\n", " | ")
            check("35 min" in t and "36.5 km" in t and "in a straight line" in t and "via SH99, SH95" in t, f"distance by road, time and straight line: {t[:150]!r}")
            check("Turn right onto Tekal Road (SH99)" in t and "take exit 2 onto SH95" in t and "Arrive at Malur" in t and "5.90 km" in t, "turns in words, with steps that need no action joined")
            check("nearest mapped road is 700 m from" in t and "Fix the map" in t, "says when a place is off the road, and credits OpenStreetMap")
            await pg.wait_for_timeout(1500); await pg.screenshot(path=OUT / "directions.png")
            check(pixels(OUT / "directions.png", (29, 78, 216), 40) > 400 and pixels(OUT / "directions.png", (148, 163, 184), 30) > 150, "the route is drawn, with the other one in grey")
            await pg.click('[data-route="1"]')
            check("41.2 km" in await pg.inner_text(".d-sum"), "picking the other route shows its distance")
            await pg.click('[data-by="foot"]'); await pg.wait_for_timeout(1800)
            check("/routed-foot/" in ROUTE_CALLS[-1][1] and ROUTE_CALLS[-1][0] - ROUTE_CALLS[-2][0] >= 1, "walking asks the walking router")
            await pg.click('[data-by="car"]'); await pg.wait_for_selector(".d-sum")
            check("/routed-foot/" in ROUTE_CALLS[-1][1], "a route already fetched is not asked for again")
            await pg.click("#dSwap"); await pg.wait_for_timeout(1800)
            check("77.93950,13.00100;78.12870,13.13390" in ROUTE_CALLS[-1][1], "swap turns the route around")
            link = await pg.evaluate("location.hash")
            check("from=13.00100,77.93950" in link and "to=13.13390,78.12870" in link and "by=car" in link, f"the route has a link: {link[-120:]}")
            m = await pg.locator(".mark.b").bounding_box()
            await pg.mouse.move(m["x"] + 16, m["y"] + 16); await pg.mouse.down(); await pg.mouse.move(m["x"] - 30, m["y"] + 40, steps=6); await pg.mouse.up(); await pg.wait_for_timeout(2500)
            check((await pg.input_value("#dTo")).startswith("Point in ") and "78.12870,13.13390" not in ROUTE_CALLS[-1][1], f"dragging B changes the route: {await pg.input_value('#dTo')}")
            await pg.click('[data-act="dir-along"]'); await pg.wait_for_selector("#alongRows .row", timeout=60000)
            t = await pg.inner_text("#sheetBody")
            check("Districts" in t and "Walking time" not in t, "places on the way lists the districts the road passes")
            await pg.click('[data-act="dir-back"]')
            check(await pg.is_visible(".d-sum"), "and goes back to the directions")
            await pg.click("#dClose")
            check(await pg.is_hidden("#dirBar") and await pg.is_visible("#top") and "from=" not in await pg.evaluate("location.hash") and await pg.locator(".mark").count() == 0, "closing Directions clears it")
            # each end keeps to what was meant for it: slow searches, late GPS, double taps
            async def slow(r):
                await asyncio.sleep(1.5); await r.continue_()
            async def ends(): return [await pg.input_value("#dFrom"), await pg.input_value("#dTo")]
            async def fresh(tag):
                await pg.goto(f"http://localhost:{PORT}/?r={tag}#map=9/13.0/77.9"); await pg.wait_for_timeout(2500); await pg.click("#dirBtn")
            await fresh("slow"); await pg.route("**/search/**", slow)
            await pg.fill("#dFrom", "kolar"); await pg.press("#dFrom", "Enter"); await pg.focus("#dTo"); await pg.wait_for_timeout(5000)
            check((await ends())[0].startswith("Kolar") and (await ends())[1] == "", f"a slow search fills the box it was typed in: {await ends()}")
            await pg.unroute("**/search/**", slow)
            await fresh("gps")
            await pg.evaluate("void (navigator.geolocation.getCurrentPosition = ok => setTimeout(() => ok({coords: {latitude: 13.1, longitude: 77.6, accuracy: 9}}), 1500))")
            await pg.focus("#dFrom"); await pg.click("#dList li:has-text('My location')"); await pg.fill("#dTo", "mal"); await pg.wait_for_timeout(2500)
            check(await ends() == ["My location", "mal"], f"a late GPS fix doesn't wipe the other box: {await ends()}")
            await pg.fill("#dTo", ""); await pg.focus("#dFrom"); await pg.fill("#dFrom", ""); await pg.click("#dList li:has-text('My location')")
            await pg.fill("#dFrom", "kolar"); await pg.wait_for_selector("#dList .tag"); await pg.press("#dFrom", "Enter"); await pg.wait_for_timeout(2500)
            check((await ends())[0].startswith("Kolar"), f"nor replace a place picked meanwhile: {await ends()}")
            await pg.fill("#dTo", "malur"); await pg.wait_for_selector("#dList .tag"); await pg.press("#dTo", "Enter"); await pg.wait_for_selector(".d-sum")
            await pg.fill("#dTo", "")
            check(await pg.is_hidden("#sheet") and "&to=" not in await pg.evaluate("location.hash"), "emptying a box takes the old route away")
            await fresh("tap"); await pg.keyboard.press("Escape"); await pg.mouse.dblclick(150, 420); await pg.wait_for_timeout(1500)
            check(await ends() == ["", ""], f"a double tap zooms and sets no end: {await ends()}")
            await pg.mouse.click(120, 420); await pg.wait_for_timeout(500); await pg.mouse.click(260, 560); await pg.wait_for_selector(".d-sum"); await pg.wait_for_timeout(1500)
            check(all(x.startswith("Point in") for x in await ends()), f"two quick taps set A and B: {await ends()}")
            for q, near in (("mysuru", (76.65, 12.31)), ("ballari", (76.92, 15.14)), ("vijayapura", (75.72, 16.83)), ("mangaluru", (74.85, 12.88)), ("gadag", (75.62, 15.43)), ("hubballi", (75.12, 15.36)), ("tumakuru", (77.10, 13.34)), ("belagavi", (74.50, 15.85))):
                await fresh("end" + q); await pg.fill("#dTo", q); await pg.wait_for_selector("#dList .tag"); await pg.press("#dTo", "Enter"); await pg.wait_for_function("location.hash.includes('to=')")
                la, lo = map(float, re.search(r"to=([-\d.]+),([-\d.]+)", await pg.evaluate("location.hash")).groups())
                km = ((la - near[1]) ** 2 + ((lo - near[0]) * 0.97) ** 2) ** .5 * 111
                check(km < 6, f"{q} means the city: {km:.1f} km from its middle")
            await pg.goto(f"http://localhost:{PORT}/?r=dir2{link}"); await pg.wait_for_selector(".d-sum", timeout=20000)
            check((await pg.input_value("#dFrom")).startswith("Malur"), "a shared route link opens the route")
            await pg.goto(f"http://localhost:{PORT}/?r=dir3#map=9/13.0/77.9&from=3.0,73.0&to=13.0,77.9"); await pg.wait_for_selector("#sheet .warn", timeout=20000)
            check("No road route found" in await pg.inner_text("#sheetBody") and "in a straight line" in await pg.inner_text("#sheetBody"), "no road: says so, with the straight distance")
            await sheet_at(pg, "13.13670,78.13260"); await pg.click('[data-act="dir"]')
            check((await pg.input_value("#dTo")).startswith("Kolar"), "Directions on a place sheet fills in To")
            await pg.click("#exploreBtn")
            # the tabs and SOS stay on screen at every size and zoom, and nothing covers them
            onscreen = """() => { const v = visualViewport, out = [];
              for (const q of ['#exploreBtn', '#dirBtn', '#layersBtn', '#measureBtn', '#savedBtn', '#helpBtn', '#locateBtn']) {
                const e = document.querySelector(q), r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
                const seen = r.left >= v.offsetLeft - 1 && r.right <= v.offsetLeft + v.width + 1 && r.top >= v.offsetTop - 1 && r.bottom <= v.offsetTop + v.height + 1;
                if (!seen || !e.contains(document.elementFromPoint(x, y))) out.push(q); }
              return out; }"""
            for name, w, h, touch, zoom in (("phone", 360, 640, True, 1), ("phone, page pinched 2x", 400, 860, True, 2), ("phone on its side", 800, 360, True, 1), ("desktop", 1366, 680, False, 1),
                                            ("desktop at 250%", 546, 272, False, 1), ("desktop at 175%", 780, 390, False, 1), ("desktop site on a phone", 980, 2000, True, 1)):
                cx = await b.new_context(viewport={"width": w, "height": h}, has_touch=touch, is_mobile=touch, **({"screen": {"width": 412, "height": 860}} if h == 2000 else {}))
                pz = await cx.new_page(); await routes(pz)
                await pz.goto(f"http://localhost:{PORT}/#map=12/13.1367/78.1326&at=13.13670,78.13260"); await pz.wait_for_selector("#elevRow .row", timeout=30000)
                if zoom > 1:
                    await (await cx.new_cdp_session(pz)).send("Emulation.setPageScaleFactor", {"pageScaleFactor": zoom}); await pz.wait_for_timeout(500)
                gone = [f"card: {await pz.evaluate(onscreen)}"]
                if zoom == 1:
                    for tab in ("layersBtn", "savedBtn", "measureBtn", "dirBtn"):
                        await pz.click("#" + tab); await pz.wait_for_timeout(250); gone.append(f"{tab}: {await pz.evaluate(onscreen)}")
                    await pz.goto(f"http://localhost:{PORT}/?r=z{link}"); await pz.wait_for_selector(".d-sum", timeout=20000); await pz.wait_for_timeout(300)
                    gone.append("travel modes: " + str(await pz.evaluate("""() => [...document.querySelectorAll('[data-by],#dSwap,#dClose,#dFrom,#dTo')].filter(e => { const r = e.getBoundingClientRect(); return (e.matches('input') && r.width < 80) || !e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }).map(e => e.id || e.dataset.by)""")))
                await pz.screenshot(path=OUT / f"ui_{w}x{h}.png")
                check(all(g.endswith("[]") for g in gone), f"tabs, SOS and location stay on screen: {name} {[g for g in gone if not g.endswith('[]')]}")
                await cx.close()
            # names in the local language, and neighbourhoods
            t = await sheet_at(pg, "13.13670,78.13260")
            check(t.count("ಕೋಲಾರ") >= 2 and "ಜಿಲ್ಲೆ" not in t and "ಕರ್ನಾಟಕ" in t, f"Kolar: district, taluk and state in Kannada: {t[:260]!r}")
            t = await sheet_at(pg, "13.00370,77.93970")
            check("ಮಾಲೂರು" in t and "ನಲ್ಲೂರು" not in t, f"Malur taluk gets its own name, not a sound-alike village's: {t[:260]!r}")
            t = await sheet_at(pg, "12.97500,77.64000")
            check("Neighbourhood" in t and "Indiranagar" in t and "Bengaluru East" in t, f"the smallest neighbourhood first, then the bigger one: {t[:260]!r}")
            t = await sheet_at(pg, "35.67200,139.73500")
            check("赤坂" in t and "Akasaka" in t, f"Tokyo: neighbourhood with its English name: {t[:260]!r}")
            for q, want in (("ಕೋಲಾರ", "ಕೋಲಾರ (Kolar)"), ("ಕೋಲ", "ಕೋಲಾರ (Kolar)"), ("赤坂", "赤坂"), ("akasaka", "Akasaka (赤坂)"), ("indiranagar", "Indiranagar")):
                await pg.fill("#q", ""); await pg.fill("#q", q); await pg.wait_for_timeout(1200)
                r = [x.replace("\n", " ") for x in (await pg.locator("#results li").all_inner_texts())[:12]]
                check(any(x.startswith(want) for x in r), f"search {q}: {r[:4]}")
            await pg.fill("#q", ""); await pg.keyboard.press("Escape")
            await pg.evaluate("localStorage.setItem('bm.saved', JSON.stringify([{name:'Home <b>x</b>', sub:'s', lat:12.9, lng:77.5, t:1}]))")
            await pg.click("#sheetClose"); await pg.click("#savedBtn")
            async with pg.expect_download() as dl:
                await pg.click('[data-saved="export"]')
            saved = Path(await (await dl.value).path()).read_bytes()
            await pg.evaluate("localStorage.removeItem('bm.saved')")
            await pg.set_input_files("#sFile", files=[{"name": "s.geojson", "mimeType": "application/geo+json", "buffer": saved}])
            await pg.wait_for_selector("#panel [data-go]", timeout=5000)
            check("Home <b>x</b>" in await pg.inner_text("#panel"), "saved places move through a file, with names shown as plain text")
            await pg.set_input_files("#sFile", files=[{"name": "bad.txt", "mimeType": "text/plain", "buffer": b"nope"}])
            await pg.wait_for_timeout(400)
            check("No places found" in await pg.inner_text("#toast"), "a file without places says so")
            await pg.click("#savedBtn")

            # trek planner: a GPX route over the test hill (900 m plain, 1,500 m top at 13.37, 77.68)
            def gpx(pts):
                return ('<?xml version="1.0"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>'
                        + "".join(f'<trkpt lat="{la:.4f}" lon="{lo:.4f}"/>' for la, lo in pts) + "</trkseg></trk></gpx>").encode()
            async def open_route(name, data, mime="application/gpx+xml"):
                await pg.set_input_files("#mFile", files=[{"name": name, "mimeType": mime, "buffer": data}])
            await pg.evaluate("location.hash='#map=11/13.37/77.68'")
            await pg.wait_for_timeout(1500)
            await pg.click("#measureBtn")
            await open_route("Nandi hills.gpx", gpx([(13.37, 77.60 + i * 0.002) for i in range(81)]))
            await pg.wait_for_selector("#sheet svg.profile", timeout=30000)
            t = await pg.inner_text("#sheetBody")
            m = re.search(r"([\d.]+) km · ↑ ([\d,]+) m climb · ↓ ([\d,]+) m descent", t)
            check(m is not None and abs(float(m[1]) - 17.33) < 0.1 and 480 <= int(m[2].replace(",", "")) <= 540 and 480 <= int(m[3].replace(",", "")) <= 540,
                  f"a GPX route: length, climb and descent over the hill: {m and m.group(0)}")
            check("Nandi hills" in t and re.search(r"Highest point\s*1,(49\d|50\d) m", t) is not None and re.search(r"About 4 h (1[05]|2[05]) min", t) is not None,
                  f"the route sheet names the file and gives the highest point and walking time: {t[:150]!r}")
            await pg.wait_for_function("document.querySelector('#alongRows')?.textContent.includes('Districts')", timeout=30000)
            t = await pg.inner_text("#alongRows")
            check("Villages" in t and "→" in t, f"along the way: the villages the route passes through, in order: {t[:110]!r}")
            box = await pg.eval_on_selector("#sheet svg.profile", "e => { const r = e.getBoundingClientRect(); return [r.x + r.width * (44 + 306 / 2) / 360, r.y + r.height / 2]; }")
            await pg.mouse.move(*box)
            at = await pg.inner_text("#profAt")
            m = re.search(r"At ([\d.]+) km: ([\d,]+) m above sea level", at)
            check(m is not None and abs(float(m[1]) - 8.67) < 0.3 and int(m[2].replace(",", "")) >= 1480, f"the profile cursor reads the top of the hill mid-way: {at!r}")
            await pg.wait_for_timeout(800)
            await pg.screenshot(path=OUT / "route_sheet.png")
            await pg.screenshot(path=OUT / "route.png", clip={"x": 0, "y": 0, "width": 400, "height": 380})
            check(pixels(OUT / "route.png", (146, 64, 14), 40) > 20, "the map marks the point under the profile cursor")
            await pg.focus("#sheet svg.profile")
            await pg.keyboard.press("ArrowRight")
            check("At " in await pg.inner_text("#profAt"), "the profile cursor moves with the arrow keys")
            async with pg.expect_download() as dl:
                await pg.click('[data-act="route-gpx"]')
            d = await dl.value
            txt = Path(await d.path()).read_text()
            check(d.suggested_filename == "Nandi_hills.gpx" and txt.count("<trkpt") == 2 and "<ele>" in txt, f"GPX download with heights: {d.suggested_filename}, {txt.count('<trkpt')} points")
            async with pg.expect_download() as dl:
                await pg.click('[data-act="route-kml"]')
            d = await dl.value
            txt = Path(await d.path()).read_text()
            check(d.suggested_filename == "Nandi_hills.kml" and "<LineString>" in txt and "77.6,13.37" in txt, f"KML download of the route: {d.suggested_filename}")
            kml = ('<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2"><Document><Placemark><gx:Track>'
                   + "".join(f"<gx:coord>{77.62 + i * 0.001:.3f} {13.30 + i * 0.001:.3f} 0</gx:coord>" for i in range(30)) + "</gx:Track></Placemark></Document></kml>")
            await open_route("walk.kml", kml.encode(), "application/vnd.google-earth.kml+xml")
            await pg.wait_for_function("document.querySelector('#sheet .sh-title')?.textContent === 'walk' && document.querySelector('#sheet svg.profile')", timeout=30000)
            t = await pg.inner_text("#sheet .sh-sub")
            check(re.search(r"^4\.[45]\d km", t) is not None, f"a Google Earth track (gx:coord) opens as a route: {t!r}")
            geo = {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {}, "geometry": {"type": "LineString", "coordinates": [[77.640, 13.030], [77.640, 13.055]]}}]}
            await open_route("ford walk.geojson", json.dumps(geo).encode(), "application/geo+json")
            await pg.wait_for_function("document.querySelector('#alongRows')?.textContent.includes('Districts') && document.querySelector('#sheet .sh-title')?.textContent === 'ford walk'", timeout=30000)
            t = await pg.inner_text("#alongRows")
            check(re.search(r"Ford: the road crosses water at 1\.3\d km", t) is not None, f"a GeoJSON route across a ford warns about it: {t[-120:]!r}")
            await open_route("park.gpx", gpx([(12.80, 77.50), (12.80, 77.66)]))
            await pg.wait_for_function("document.querySelector('#alongRows')?.textContent.includes('Districts') && document.querySelector('#sheet .sh-title')?.textContent === 'park'", timeout=30000)
            t = await pg.inner_text("#alongRows")
            check("Bannerghatta National Park (at 4." in t, f"a route into a national park names it and where it enters: {t[-140:]!r}")
            await open_route("notes.txt", b"hello", "text/plain")
            await pg.wait_for_timeout(500)
            check("No route found" in await pg.inner_text("#toast"), "a file without a route says so")
            await pg.click("#sheetClose"); await pg.click("#mClear")
            await pg.mouse.click(120, 420); await pg.mouse.click(280, 470)
            await pg.click("#mProfile")
            await pg.wait_for_function("document.querySelector('#sheet .sh-title')?.textContent === 'Your route' && document.querySelector('#sheet svg.profile')", timeout=30000)
            check(re.search(r"\d", await pg.inner_text("#sheet .sh-sub")) is not None, "Profile works for a route tapped on the map")
            await pg.click("#mDone")
            await pg.click("#sheetClose")
            for q, la, ln, what in (("XHCV+JR", 12.9716, 77.5946, "a short Plus Code near the map"), ("39J-49L-L8T4", 28.6228, 77.2130, "DIGIPIN"),
                                    ("XHCV+JR Bengaluru", 12.9716, 77.5946, "a short Plus Code and a place"),
                                    ("8FW4V75V+8Q", 48.8584, 2.2945, "a Plus Code"), ("12.9716, 77.5946", 12.9716, 77.5946, "coordinates"),
                                    ("43P GQ 78756 36126", 12.97817, 77.56957, "MGRS")):
                await pg.evaluate("location.hash='#map=11/12.97/77.59'")
                await pg.wait_for_timeout(800)
                await pg.fill("#q", q)
                await pg.wait_for_timeout(1200)
                first = await pg.inner_text('#results li[data-i="0"]')
                if " " in q and "+" in q:
                    check(first.startswith(q), f"a short Plus Code and a place is labelled as typed: {first[:30]!r}")
                await pg.click('#results li[data-i="0"]')
                await pg.wait_for_timeout(3000)
                at = re.search(r"at=(-?[\d.]+),(-?[\d.]+)", await pg.evaluate("location.hash"))
                check("Location" in first and at is not None and abs(float(at[1]) - la) < 0.001 and abs(float(at[2]) - ln) < 0.001,
                      f"search by {what} opens that spot: {first[:40]!r} → {at and at.group(0)}")
                await pg.click("#sheetClose")
            check(not errors, f"no page errors {errors[:2]}")

            # SOS: a GPS fix, the local emergency numbers and a message to send
            for la, ln, call, country, extra in ((12.9781, 77.5695, "Call 112", "India", "DIGIPIN:"), (40.7484, -73.9967, "Call 911", "United States", "Plus Code:")):
                ctx = await b.new_context(viewport={"width": 400, "height": 860}, geolocation={"latitude": la, "longitude": ln, "accuracy": 12}, permissions=["geolocation"])
                pg2 = await ctx.new_page()
                await routes(pg2)
                await pg2.goto(f"http://localhost:{PORT}/#map=11/{la}/{ln}")
                await pg2.wait_for_timeout(3000)
                await pg2.click("#helpBtn")
                await pg2.wait_for_selector("#sosLoc .msg", timeout=20000)
                await pg2.wait_for_function("document.querySelector('#sosLoc .msg')?.textContent.includes('Place:')", timeout=20000)
                t = (await pg2.inner_text("#sheetBody")).replace("\n", " | ")
                sms = await pg2.get_attribute('a[href^="sms:"]', "href") or ""
                check(call in t and country in t and f"{la:.5f}, {ln:.5f}" in t and extra in t, f"SOS in {country}: {t[:110]}…")
                check("Plus%20Code" in sms and f"{la:.5f}" in sms, "the SOS message goes into the SMS link")
                await ctx.close()
            ctx = await b.new_context(viewport={"width": 400, "height": 860})   # location not allowed
            pg2 = await ctx.new_page()
            await routes(pg2)
            await pg2.goto(f"http://localhost:{PORT}/#map=11/12.97/77.59")
            await pg2.wait_for_timeout(3000)
            await pg2.click("#helpBtn")
            await pg2.wait_for_selector("#sosLoc .warn", timeout=25000)
            t = (await pg2.inner_text("#sheetBody")).replace("\n", " | ")
            check("Location access is off" in t and "Call 112" in t, f"SOS with location blocked still offers a call: {t[:100]}…")
            await ctx.close()

            # Safari private browsing adds noise to canvas reads: heights must then come through VideoFrame, still exact
            ctx = await b.new_context(viewport={"width": 400, "height": 860})
            await ctx.add_init_script("""(() => { const g = CanvasRenderingContext2D.prototype.getImageData;
              CanvasRenderingContext2D.prototype.getImageData = function (...a) { const d = g.apply(this, a);
                for (let i = 0; i < d.data.length; i += 4) d.data[i] = Math.min(255, d.data[i] + 1); return d; }; })()""")
            pg = await ctx.new_page()
            await routes(pg)
            t = await sheet_at(pg, "13.37000,77.68000")
            check("1,500 m above sea level" in t, "height stays exact when canvas reads are noisy")
            # borders in the past (OpenHistoricalMap): a year from a link, the sheet's "In <year>", a new year, Done
            await pg.goto(f"http://localhost:{PORT}/?r=hist#map=5.5/14/76.5&y=1960&at=12.97000,77.59000")
            await pg.wait_for_selector("#histBox .rows", timeout=30000)
            t = await pg.inner_text("#histBox")
            check("In 1960" in t and "Mysore State" in t and "India" in t and "Bangalore" in t and "Karnataka" not in t and "Raj" not in t,
                  f"borders in 1960 at Bengaluru: {t[:140]!r}")
            check(await pg.is_visible("#yearBar") and await pg.input_value("#yearIn") == "1960", "a link with y= opens the year bar at that year")
            await pg.wait_for_timeout(1500)
            await pg.screenshot(path=OUT / "history.png")
            check(pixels(OUT / "history.png", (124, 58, 237), 60) > 100, "the map draws the borders of that year")
            await pg.fill("#yearIn", "1980"); await pg.press("#yearIn", "Enter")
            await pg.wait_for_function("document.querySelector('#histBox')?.textContent.includes('Karnataka')", timeout=20000)
            t = await pg.inner_text("#histBox")
            check("In 1980" in t and "Karnataka" in t and "Mysore State" not in t and "y=1980" in await pg.evaluate("location.hash"),
                  f"another year updates the sheet and the link: {t[:100]!r}")
            await pg.click("#yearPrev")
            await pg.wait_for_timeout(800)
            check(await pg.input_value("#yearIn") == "1979", "the minus button goes a year back")
            await pg.fill("#q", "kolar")
            await pg.wait_for_timeout(1500)
            await pg.click('#results li[data-i="0"]')
            await pg.wait_for_timeout(3500)
            await pg.screenshot(path=OUT / "history_sel.png")
            check(pixels(OUT / "history_sel.png", (37, 99, 235), 50) > 60 and await pg.is_visible("#yearBar"),
                  "in the past, a picked border is still outlined (and the year stays)")
            await pg.evaluate("location.hash = '#map=8/12.97/77.59&y=1955&at=12.97000,77.59000'")
            await pg.wait_for_function("document.querySelector('#yearIn')?.value === '1955' && document.querySelector('#histBox')?.textContent.includes('In 1955')", timeout=20000)
            check(True, "a link with another year, opened in the same tab, switches to it")
            await pg.click("#yearDone")
            await pg.wait_for_timeout(1500)
            check(await pg.is_hidden("#yearBar") and (await pg.inner_text("#histBox")).strip() == "" and "y=" not in await pg.evaluate("location.hash"),
                  "Done ends borders in the past")
            await pg.click("#sheetClose")
            # offline areas: save the area on screen, then use it with no connection (service worker on: ?sw)
            ctx = await b.new_context(viewport={"width": 400, "height": 860})
            await routes(ctx)   # on the context, so the service worker's own requests get the stand-in data too
            po = await ctx.new_page()
            await po.goto(f"http://localhost:{PORT}/?sw=1#map=12.5/12.95/77.70")
            await po.wait_for_function("navigator.serviceWorker && navigator.serviceWorker.controller", timeout=30000)
            await po.wait_for_timeout(1500)
            await po.click("#layersBtn")
            await po.click('[data-area="plan"]')
            await po.wait_for_selector('[data-area="save"]', timeout=20000)
            t = await po.inner_text("#areaStatus")
            check(re.search(r"About [\d.]+ MB", t) is not None, f"saving an area first says how big it is: {t[:90]!r}")
            await po.click('[data-area="save"]')
            await po.wait_for_selector(".areas li", timeout=240000)
            t = await po.inner_text(".areas")
            check(re.search(r"[\d.]+ MB", t) is not None and "Bengaluru" in t, f"the saved area is listed with its name and size: {t[:80]!r}")
            await po.click("#layersBtn")
            await ctx.set_offline(True)
            t = await sheet_at(po, "12.95000,77.70600")
            check("Bengaluru Urban" in t and "Bridge under construction" in t and "above sea level" in t,
                  f"offline, in the saved area: borders, road warnings and height: {t[:160]!r}")
            village = (await po.inner_text("#sheet .sh-title")).strip()
            await po.click("#sheetClose")
            await po.fill("#q", village)
            await po.wait_for_timeout(1500)
            check(village in await po.inner_text("#results"), f"offline search finds a place in the saved area: {village!r}")
            await po.fill("#q", "")
            await ctx.set_offline(False)
            await po.click("#layersBtn")
            await po.click("[data-area-del]")
            await po.wait_for_timeout(800)
            left = await po.evaluate("caches.keys().then(k => k.filter(n => n.startsWith('bm-area-')))")
            check(await po.locator(".areas li").count() == 0 and not left, f"deleting the area removes its files: {left}")
            await ctx.close()

            await b.close()

            b = await p.chromium.launch(args=["--disable-webgl", "--disable-3d-apis"])
            pg = await b.new_page(viewport={"width": 400, "height": 860}, geolocation={"latitude": 12.9781, "longitude": 77.5695, "accuracy": 12}, permissions=["geolocation"])
            await routes(pg)
            await pg.goto(f"http://localhost:{PORT}/#map=8/12.9/77.5")
            await pg.wait_for_selector("#notice:not([hidden])", timeout=15000)
            await pg.fill("#q", "kolar")
            await pg.wait_for_selector("#results li[data-i='0']", timeout=10000)
            box = await pg.eval_on_selector("#notice", "n => { const r = n.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }")
            on_top = await pg.evaluate("([x, y]) => !!document.elementFromPoint(x, y)?.closest('#results')", box)
            check(on_top, "search results are drawn above the WebGL notice")
            await pg.fill("#q", "12.9716, 77.5946")
            await pg.wait_for_function("document.querySelector(\"#results li[data-i='0']\")?.textContent.includes('Location')", timeout=10000)
            r0 = await pg.eval_on_selector("#results li[data-i='0']", "e => { const r = e.getBoundingClientRect(); return [r.x + 40, r.y + r.height / 2]; }")
            await pg.mouse.click(*r0)   # a real press: the search box loses focus before the button comes up
            await pg.wait_for_selector("#sheetBody .codes", timeout=15000)
            check("Plus Code" in await pg.inner_text("#sheetBody"), "a result under the notice can be picked with a mouse")
            t = await sheet_at(pg, "9.95000,76.10000")
            check("Territorial sea of India" in t and "About 2,500 m" in t, "without WebGL: sea zone and depth still work")
            t = await sheet_at(pg, "12.95000,77.70600", wait_height=False)
            await pg.wait_for_selector(".warn", timeout=15000)
            check("Bridge under construction" in await pg.inner_text("#sheetBody"), "without WebGL: road warnings still work")
            await pg.click("#helpBtn")
            await pg.wait_for_selector("#sosLoc .msg", timeout=20000)
            check("Call 112" in await pg.inner_text("#sheetBody"), "without WebGL: SOS still works")
            await pg.goto(f"http://localhost:{PORT}/?r=hist2#map=9/12.97/77.59&y=1990&at=12.97000,77.59000")
            await pg.wait_for_selector("#histBox .rows", timeout=30000)
            t = await pg.inner_text("#histBox")
            check("In 1990" in t and "Karnataka" in t and "Bangalore Urban" in t and await pg.is_visible("#yearBar"), f"without WebGL: borders in the past in the sheet: {t[:90]!r}")
            await b.close()
    finally:
        srv.kill()
    print(f"\n{len(FAIL)} failed" if FAIL else "\nall passed")
    sys.exit(1 if FAIL else 0)


if __name__ == "__main__":
    asyncio.run(main())
