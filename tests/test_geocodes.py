"""Checks web/geocodes.js against the reference libraries, on thousands of points worldwide.
setup: pip install openlocationcode utm mgrs   (and node on PATH)
run:   python tests/test_geocodes.py"""
import json, math, random, subprocess, sys
from pathlib import Path
from openlocationcode import openlocationcode as olc
import mgrs as mgrs_lib
import utm as utm_lib

ROOT = Path(__file__).resolve().parents[1]
FAIL = []


def check(ok, what):
    print(("PASS " if ok else "FAIL ") + what)
    if not ok:
        FAIL.append(what)


def metres(a, b):
    dφ, dλ = math.radians(b[0] - a[0]), math.radians(b[1] - a[1])
    h = math.sin(dφ / 2) ** 2 + math.cos(math.radians(a[0])) * math.cos(math.radians(b[0])) * math.sin(dλ / 2) ** 2
    return 2 * 6371008.8 * math.asin(math.sqrt(h))


JS = r"""
const vm = require('vm'), fs = require('fs');
const ctx = { window: {} }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], 'utf8'), ctx);   // node -e: the first argument is argv[1]
const G = ctx.window.GEO, inp = JSON.parse(fs.readFileSync(0, 'utf8'));
const out = inp.points.map(([lat, lng]) => {
  const c = G.codes(lat, lng);
  return { plus: c.plus, plus11: G.pluscode(lat, lng, 11), mgrs: c.mgrs, utm: G.utm(lat, lng), digipin: c.digipin,
    dpBack: c.digipin ? G.digipinDecode(c.digipin) : null, mgBack: c.mgrs ? G.mgrsDecode(c.mgrs) : null,
    plusBack: G.pluscodeDecode(c.plus) };
});
const rec = inp.recover.map(([code, lat, lng]) => G.pluscodeRecover(code, { lat, lng }));
const parsed = inp.parse.map(t => G.parse(t, { lat: 12.97, lng: 77.59 }));
console.log(JSON.stringify({ out, rec, parsed, valid: inp.valid.map(c => G.olcValid(c)) }));
"""


def main():
    rnd = random.Random(7)
    pts = [(rnd.uniform(-79.9, 83.9), rnd.uniform(-180, 180)) for _ in range(2500)]
    pts += [(rnd.uniform(6.5, 37), rnd.uniform(68, 97.5)) for _ in range(1500)]   # India, for DIGIPIN
    pts += [(28.622788, 77.213033), (0.0, 0.0), (-33.8688, 151.2093), (60.0, 5.0), (78.2, 15.6), (89.99999, 10), (-90, 0), (12.97817, 77.56957)]
    recover = []
    for lat, lng in pts[:400]:
        full = olc.encode(lat, lng)
        ref = (lat + rnd.uniform(-0.2, 0.2), lng + rnd.uniform(-0.2, 0.2))
        recover.append([full[4:], ref[0], ref[1], olc.recoverNearest(full[4:], ref[0], ref[1])])
    parse = ["12.9716, 77.5946", "-33.8688 151.2093", "12.97°N 77.59°E", "12°58'17.8\"N 77°35'40.6\"E", "N 12 58.3 E 77 35.7",
             "39J-49L-L8T4", "39j49ll8t4", "8FW4V75V+8Q", "VXH9+7R", "43P GQ 78756 36126", "43PGQ7875636126", "33U UU 89011 20180",
             "Hebbal", "560001", "12 77", "4th Cross", "91.5, 10.2",
             "56J KK 21287 56314", "22K HU 00148 43182", "35L RC 15759 29930",      # southern bands near a zone edge
             "43P GQ 787 36126", "9845298452", "398-765-4329", "(12.9716, 77.5946)", "+12.9716 +77.5946", "52,5200 13,4050"]
    valid = ["8FW4V75V+8Q", "8FW4V75V+8", "8FW40000+", "8FW4000+", "VXH9+7R", "XH9+7R", "8FW4V75V+8QX", "ZZZZZZZZ+", "8FW4V75V"]
    res = subprocess.run(["node", "-e", JS, str(ROOT / "web/geocodes.js")],
                         input=json.dumps({"points": pts, "recover": [r[:3] for r in recover], "parse": parse, "valid": valid}),
                         capture_output=True, text=True)
    if res.returncode:
        sys.exit("node failed:\n" + res.stderr[-2000:])
    js = json.loads(res.stdout)
    m = mgrs_lib.MGRS()
    bad = {"plus": [], "plus11": [], "mgrs": [], "utm": [], "dpBack": [], "mgBack": [], "plusBack": []}
    for (lat, lng), o in zip(pts, js["out"]):
        if o["plus"] != olc.encode(lat, lng):
            bad["plus"].append((lat, lng, o["plus"], olc.encode(lat, lng)))
        if o["plus11"] != olc.encode(lat, lng, 11):
            bad["plus11"].append((lat, lng, o["plus11"], olc.encode(lat, lng, 11)))
        d = olc.decode(o["plus"])
        if abs(o["plusBack"]["lat"] - d.latitudeCenter) > 1e-9 or abs(o["plusBack"]["lng"] - d.longitudeCenter) > 1e-9:
            bad["plusBack"].append((o["plus"], o["plusBack"], (d.latitudeCenter, d.longitudeCenter)))
        if -80 <= lat <= 84:
            # MGRS readings are truncated, not rounded (the square that contains the point), so the digits are checked
            # against the exact UTM values; the reference library (GeoTrans) rounds, so only its letters are used
            want = m.toMGRS(lat, lng, MGRSPrecision=5)
            want = want.decode() if isinstance(want, bytes) else want
            e, n, zn, _ = utm_lib.from_latlon(lat, lng)
            ours = (o["mgrs"] or "").replace(" ", "")
            edge = (e % 100000) > 99999.4 or (n % 100000) > 99999.4   # rounding there moves GeoTrans into the next square
            ok_e = ours[-10:-5] in {f"{int(e + d) % 100000:05d}" for d in (-0.002, 0.002)}   # a value within 2 mm of a whole
            ok_n = ours[-5:] in {f"{int(n + d) % 100000:05d}" for d in (-0.002, 0.002)}      # metre may floor either way
            if ours[:-10] != want.lstrip("0")[:-10] and not edge or not (ok_e and ok_n):
                bad["mgrs"].append((lat, lng, o["mgrs"], want))
            if o["utm"]["zone"] == zn and (abs(o["utm"]["e"] - e) > 0.001 or abs(o["utm"]["n"] - n) > 0.001):
                bad["utm"].append((lat, lng, o["utm"], (e, n, zn)))
            if o["mgBack"] is None or metres((lat, lng), (o["mgBack"]["lat"], o["mgBack"]["lng"])) > 1.5:
                bad["mgBack"].append((lat, lng, o["mgrs"], o["mgBack"]))
        if o["digipin"] and metres((lat, lng), (o["dpBack"]["lat"], o["dpBack"]["lng"])) > 3.0:
            bad["dpBack"].append((lat, lng, o["digipin"], o["dpBack"]))
    for k, v in bad.items():
        check(not v, f"{k}: {len(pts)} points agree with the reference" + (f" — first mismatch {v[0]}" if v else ""))
    check(js["out"][4000]["digipin"] == "39J-49L-L8T4", f"DIGIPIN of Dak Bhawan is 39J-49L-L8T4 (India Post's example): {js['out'][4000]['digipin']}")
    check(js["out"][4005]["digipin"] is None and js["out"][4004]["digipin"] is None, "no DIGIPIN outside India's box")
    rec_bad = []
    js_wrapped = subprocess.run(["node", "-e", JS, str(ROOT / "web/geocodes.js")], capture_output=True, text=True,
                                input=json.dumps({"points": [], "recover": [[r[0], r[1], r[2] + 360] for r in recover], "parse": [], "valid": []}))
    wrapped = json.loads(js_wrapped.stdout)["rec"]
    check(all(abs(a["lat"] - b["lat"]) < 1e-9 and abs(a["lng"] - b["lng"]) < 1e-9 for a, b in zip(js["rec"], wrapped)),
          "short Plus Codes recover the same with the reference longitude shifted by 360°")
    for (code, la, ln, want), got in zip(recover, js["rec"]):
        w = olc.decode(want)
        if abs(got["lat"] - w.latitudeCenter) > 1e-9 or abs(got["lng"] - w.longitudeCenter) > 1e-9:
            rec_bad.append((code, la, ln, got, want))
    check(not rec_bad, "short Plus Codes recover to the reference's full code" + (f" — {rec_bad[0]}" if rec_bad else ""))
    p = js["parsed"]
    near = lambda r, la, ln, tol=30: r is not None and metres((r["lat"], r["lng"]), (la, ln)) < tol
    check(near(p[0], 12.9716, 77.5946, 1) and p[0]["kind"] == "Coordinates", "parses '12.9716, 77.5946'")
    check(near(p[1], -33.8688, 151.2093, 1), "parses signed coordinates")
    check(near(p[2], 12.97, 77.59, 1), "parses 12.97°N 77.59°E")
    check(near(p[3], 12 + 58 / 60 + 17.8 / 3600, 77 + 35 / 60 + 40.6 / 3600, 1), "parses degrees, minutes, seconds")
    check(near(p[4], 12 + 58.3 / 60, 77 + 35.7 / 60, 1), "parses N 12 58.3 E 77 35.7")
    check(near(p[5], 28.622788, 77.213033, 5) and p[5]["kind"] == "DIGIPIN" and near(p[6], 28.622788, 77.213033, 5), "parses DIGIPIN with or without hyphens")
    check(near(p[7], 48.8583701, 2.2944813, 15) and p[7]["kind"] == "Plus Code", "parses a full Plus Code")
    check(p[8] is not None and p[8]["kind"] == "Plus Code" and abs(p[8]["lat"] - 12.97) < 0.5, "parses a short Plus Code near the reference point")
    check(near(p[9], 12.97817, 77.56957, 2) and near(p[10], 12.97817, 77.56957, 2) and p[9]["kind"] == "MGRS", "parses MGRS with and without spaces")
    check(near(p[11], 52.52, 13.37, 3000), f"parses an MGRS reference in Germany: {p[11]}")
    check(all(x is None for x in p[12:17]), f"names, a PIN, '12 77' and out-of-range numbers are not coordinates: {p[12:17]}")
    for q, r in zip(parse[17:20], p[17:20]):
        la, ln = m.toLatLon(q.replace(" ", ""))
        check(near(r, la, ln, 3), f"MGRS {q} decodes like the reference: {r}")
    check(p[20] is None, "MGRS digit groups of different lengths are rejected")
    check(p[21] is None and p[22] is not None and p[22]["kind"] == "DIGIPIN", "a 10-digit number is a DIGIPIN only when written 123-456-7890")
    check(near(p[23], 12.9716, 77.5946, 1) and near(p[24], 12.9716, 77.5946, 1) and near(p[25], 52.52, 13.405, 1), "brackets, leading '+' and decimal commas")
    want_valid = [True, False, True, False, True, False, True, False, False]
    check(js["valid"] == want_valid, f"Plus Code validity: {js['valid']} (want {want_valid})")
    print(f"\n{len(FAIL)} failed" if FAIL else "\nall passed")
    sys.exit(1 if FAIL else 0)


if __name__ == "__main__":
    main()
