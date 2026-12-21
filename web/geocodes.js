/* Location codes for any point, and reading them back from search text:
 * - degrees, minutes, seconds
 * - Plus Codes (Open Location Code, worldwide; written from the published specification, Apache 2.0)
 * - UTM and MGRS grid references (WGS84, Krüger series), what search-and-rescue teams in many countries use
 * - DIGIPIN, India Post's 4 m address grid for India (from India Post's technical document; reference code Apache 2.0)
 * All of it runs offline. Exposed as window.GEO. */
(() => {
  const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;

  /* ---------------------------------------------------------------- degrees, minutes, seconds */
  function dmsPart(v, pos, neg) {
    const h = v < 0 ? neg : pos;
    let a = Math.round(Math.abs(v) * 36000);            // tenths of a second, so rounding never gives 60″
    const s = (a % 600) / 10; a = Math.floor(a / 600);
    const m = a % 60, d = Math.floor(a / 60);
    return `${d}°${String(m).padStart(2, '0')}′${s.toFixed(1).padStart(4, '0')}″${h}`;
  }
  const dms = (lat, lng) => `${dmsPart(lat, 'N', 'S')} ${dmsPart(lng, 'E', 'W')}`;

  /* ---------------------------------------------------------------- Plus Codes (Open Location Code) */
  const OLC = '23456789CFGHJMPQRVWX';
  const PAIR_PRECISION = 8000, FINAL_LAT = 8000 * 3125, FINAL_LNG = 8000 * 1024;   // 20³; × 5⁵ rows, × 4⁵ columns
  const normLng = lng => ((((lng + 180) % 360) + 360) % 360) - 180;

  function pluscode(lat, lng, len = 10) {
    lat = Math.min(90, Math.max(-90, lat)); lng = normLng(lng);
    if (lat === 90) lat -= len <= 10 ? 20 ** (Math.floor(len / -2) + 2) : 20 ** -3 / 5 ** (len - 10);
    // integers from here on, so floating point never shifts a digit (the specification's method)
    let la = Math.floor(Math.round((lat + 90) * FINAL_LAT * 1e6) / 1e6);
    let ln = Math.floor(Math.round((lng + 180) * FINAL_LNG * 1e6) / 1e6);
    let code = '';
    if (len > 10) {
      for (let i = 0; i < 5; i++) { code = OLC[(la % 5) * 4 + (ln % 4)] + code; la = Math.floor(la / 5); ln = Math.floor(ln / 4); }
    } else { la = Math.floor(la / 3125); ln = Math.floor(ln / 1024); }
    for (let i = 0; i < 5; i++) { code = OLC[la % 20] + OLC[ln % 20] + code; la = Math.floor(la / 20); ln = Math.floor(ln / 20); }
    return (code.slice(0, 8) + '+' + code.slice(8)).slice(0, Math.max(len, 8) + 1);
  }

  const OLC_FULL = /^[23456789CFGHJMPQRVWX]{8}\+[23456789CFGHJMPQRVWX]{0,7}$|^[23456789CFGHJMPQRVWX]{2,6}0{2,6}\+$/i;
  const OLC_SHORT = /^[23456789CFGHJMPQRVWX]{2,6}\+[23456789CFGHJMPQRVWX]{2,7}$/i;
  function olcValid(code) {
    if (OLC_SHORT.test(code)) return code.indexOf('+') % 2 === 0;
    if (!OLC_FULL.test(code) || code.indexOf('+') !== 8 || code.length === 10) return false;   // 8 digits before '+'; never 1 after
    const p = code.indexOf('0'), c = code.toUpperCase();
    if (p > 0 && (p % 2 || code.replace(/0+\+$/, '').length !== p)) return false;   // padding: whole pairs, only before '+'
    return OLC.indexOf(c[0]) * 20 < 180 && (c.length < 2 || OLC.indexOf(c[1]) * 20 < 360);
  }
  function pluscodeDecode(code) {   // full codes only; returns the centre of the code's area
    const c = code.toUpperCase().replace('+', '').replace(/0+$/, '');
    let la = -90 * PAIR_PRECISION, ln = -180 * PAIR_PRECISION, gla = 0, gln = 0, pv = 20 ** 4;
    const pairs = Math.min(c.length, 10);
    for (let i = 0; i < pairs; i += 2) {
      la += OLC.indexOf(c[i]) * pv; ln += OLC.indexOf(c[i + 1]) * pv;
      if (i < pairs - 2) pv /= 20;
    }
    let hLat = pv / PAIR_PRECISION, hLng = pv / PAIR_PRECISION;
    if (c.length > 10) {
      let rpv = 625, cpv = 256;
      const n = Math.min(c.length, 15);
      for (let i = 10; i < n; i++) {
        const v = OLC.indexOf(c[i]);
        gla += Math.floor(v / 4) * rpv; gln += (v % 4) * cpv;
        if (i < n - 1) { rpv /= 5; cpv /= 4; }
      }
      hLat = rpv / FINAL_LAT; hLng = cpv / FINAL_LNG;
    }
    const lat = la / PAIR_PRECISION + gla / FINAL_LAT, lng = ln / PAIR_PRECISION + gln / FINAL_LNG;
    return { lat: Math.min(lat + hLat / 2, 90), lng: Math.min(lng + hLng / 2, 180), size: hLat };
  }
  // a short code ("XH9C+7R") is the full code nearest a reference point
  function pluscodeRecover(short, ref) {
    ref = { lat: Math.min(90, Math.max(-90, ref.lat)), lng: normLng(ref.lng) };
    const s = short.toUpperCase(), pad = 8 - s.indexOf('+');
    const res = 20 ** (2 - pad / 2), half = res / 2;
    const a = pluscodeDecode(pluscode(ref.lat, ref.lng).slice(0, pad) + s);
    if (ref.lat + half < a.lat && a.lat - res >= -90) a.lat -= res;
    else if (ref.lat - half > a.lat && a.lat + res <= 90) a.lat += res;
    if (ref.lng + half < a.lng) a.lng -= res;
    else if (ref.lng - half > a.lng) a.lng += res;
    return { lat: a.lat, lng: normLng(a.lng), size: a.size };
  }

  /* ---------------------------------------------------------------- UTM and MGRS (WGS84) */
  const A_ = 6378137, F_ = 1 / 298.257223563, K0 = 0.9996;
  const N_ = F_ / (2 - F_), E_ = Math.sqrt(F_ * (2 - F_));
  const AA = A_ / (1 + N_) * (1 + N_ ** 2 / 4 + N_ ** 4 / 64);
  const ALPHA = [0, N_ / 2 - 2 / 3 * N_ ** 2 + 5 / 16 * N_ ** 3, 13 / 48 * N_ ** 2 - 3 / 5 * N_ ** 3, 61 / 240 * N_ ** 3];
  const BETA = [0, N_ / 2 - 2 / 3 * N_ ** 2 + 37 / 96 * N_ ** 3, 1 / 48 * N_ ** 2 + 1 / 15 * N_ ** 3, 17 / 480 * N_ ** 3];
  const DELTA = [0, 2 * N_ - 2 / 3 * N_ ** 2 - 2 * N_ ** 3, 7 / 3 * N_ ** 2 - 8 / 5 * N_ ** 3, 56 / 15 * N_ ** 3];
  const BANDS = 'CDEFGHJKLMNPQRSTUVWXX';   // 8° latitude bands from 80°S; X runs to 84°N
  const band = lat => BANDS[Math.floor((lat + 80) / 8)];

  function utmZone(lat, lng) {
    lng = normLng(lng);
    let z = Math.floor((lng + 180) / 6) + 1;
    if (lat >= 56 && lat < 64 && lng >= 3 && lng < 12) z = 32;   // south-west Norway
    if (lat >= 72 && lat < 84 && lng >= 0 && lng < 42) z = lng < 9 ? 31 : lng < 21 ? 33 : lng < 33 ? 35 : 37;   // Svalbard
    return z;
  }
  function utm(lat, lng, zone) {
    if (!(lat >= -80 && lat <= 84)) return null;   // polar regions use UPS, not UTM
    zone ||= utmZone(lat, lng);
    const φ = rad(lat), λ = rad(normLng(lng - ((zone - 1) * 6 - 180 + 3)));
    const t = Math.sinh(Math.atanh(Math.sin(φ)) - E_ * Math.atanh(E_ * Math.sin(φ)));
    const ξp = Math.atan2(t, Math.cos(λ)), ηp = Math.atanh(Math.sin(λ) / Math.sqrt(1 + t * t));
    let ξ = ξp, η = ηp;
    for (let j = 1; j <= 3; j++) {
      ξ += ALPHA[j] * Math.sin(2 * j * ξp) * Math.cosh(2 * j * ηp);
      η += ALPHA[j] * Math.cos(2 * j * ξp) * Math.sinh(2 * j * ηp);
    }
    return { zone, band: band(lat), e: 500000 + K0 * AA * η, n: K0 * AA * ξ + (lat < 0 ? 10000000 : 0) };
  }
  function utmToLatLng(zone, south, e, n) {
    const ξ = (n - (south ? 10000000 : 0)) / (K0 * AA), η = (e - 500000) / (K0 * AA);
    let ξp = ξ, ηp = η;
    for (let j = 1; j <= 3; j++) {
      ξp -= BETA[j] * Math.sin(2 * j * ξ) * Math.cosh(2 * j * η);
      ηp -= BETA[j] * Math.cos(2 * j * ξ) * Math.sinh(2 * j * η);
    }
    const χ = Math.asin(Math.sin(ξp) / Math.cosh(ηp));
    let φ = χ;
    for (let j = 1; j <= 3; j++) φ += DELTA[j] * Math.sin(2 * j * χ);
    return { lat: deg(φ), lng: normLng(deg(Math.atan2(Math.sinh(ηp), Math.cos(ξp))) + (zone - 1) * 6 - 180 + 3) };
  }
  const utmText = u => `${u.zone}${u.band} ${Math.floor(u.e)} ${Math.floor(u.n)}`;

  const MG_COLS = ['STUVWXYZ', 'ABCDEFGH', 'JKLMNPQR'];   // 100 km column letters, by zone mod 3
  const MG_ROWS = 'ABCDEFGHJKLMNPQRSTUV';                  // 100 km row letters; even zones start at F
  function mgrs(lat, lng) {
    const u = utm(lat, lng);
    if (!u) return null;
    const e = Math.floor(u.e), n = Math.floor(u.n);
    const col = MG_COLS[u.zone % 3][Math.floor(e / 100000) - 1];
    const row = MG_ROWS[(Math.floor(n / 100000) + (u.zone % 2 ? 0 : 5)) % 20];
    const p5 = v => String(v % 100000).padStart(5, '0');
    return `${u.zone}${u.band} ${col}${row} ${p5(e)} ${p5(n)}`;
  }
  const MGRS_RE = /^(\d{1,2})\s*([C-HJ-NP-X])\s*([A-HJ-NP-Z])([A-HJ-NP-V])\s*(\d{0,10})\s*(\d{0,5})$/i;
  function mgrsDecode(text) {
    const m = text.trim().toUpperCase().match(MGRS_RE);
    if (!m) return null;
    const zone = +m[1], b = m[2];
    if (zone < 1 || zone > 60) return null;
    if (m[6] && m[5].length !== m[6].length) return null;   // "787 36126": easting and northing must have the same precision
    const digits = m[5] + m[6];
    if (digits.length % 2) return null;
    const k = digits.length / 2, unit = 10 ** (5 - k);
    const e100 = MG_COLS[zone % 3].indexOf(m[3]) + 1, r = MG_ROWS.indexOf(m[4]);
    if (e100 < 1 || r < 0) return null;
    const e = e100 * 100000 + (+digits.slice(0, k) || 0) * unit + unit / 2;
    let n = ((r - (zone % 2 ? 0 : 5) + 20) % 20) * 100000 + (+digits.slice(k) || 0) * unit + unit / 2;
    // the row letters repeat every 2,000 km: move up to the band's latitude
    const south = BANDS.indexOf(b) < 10, bandSouth = BANDS.indexOf(b) * 8 - 80;
    const cm = (zone - 1) * 6 - 180 + 3;   // lowest northing in the band: on the central meridian in the north, at the zone edge in the south
    const floor = Math.min(utm(bandSouth, cm, zone).n, utm(bandSouth, cm + 3, zone).n) - 1000;
    while (n < floor) n += 2000000;
    const ll = utmToLatLng(zone, south, e, n);
    return band(ll.lat) === b || (b === 'X' && ll.lat >= 72) ? ll : null;
  }

  /* ---------------------------------------------------------------- DIGIPIN (India) */
  const DG = ['FC98', 'J327', 'K456', 'LMPT'];   // row 0 is the northern band, column 0 the western
  const DG_BOX = { s: 2.5, n: 38.5, w: 63.5, e: 99.5 };
  function digipin(lat, lng) {
    if (!(lat >= DG_BOX.s && lat <= DG_BOX.n && lng >= DG_BOX.w && lng <= DG_BOX.e)) return null;
    let { s, n, w, e } = DG_BOX, out = '';
    for (let i = 0; i < 10; i++) {
      const dLat = (n - s) / 4, dLng = (e - w) / 4;
      // a point on a line goes to the northern / eastern cell, except on the box's own north and east edges
      const row = Math.min(3, Math.max(0, 3 - Math.floor((lat - s) / dLat)));
      const col = Math.min(3, Math.max(0, Math.floor((lng - w) / dLng)));
      out += DG[row][col] + (i === 2 || i === 5 ? '-' : '');
      n = s + dLat * (4 - row); s += dLat * (3 - row);
      w += dLng * col; e = w + dLng;
    }
    return out;
  }
  function digipinDecode(code) {
    const c = code.toUpperCase().replace(/[-\s]/g, '');
    if (c.length !== 10) return null;
    let { s, n, w, e } = DG_BOX;
    for (const ch of c) {
      const row = DG.findIndex(r => r.includes(ch));
      if (row < 0) return null;
      const col = DG[row].indexOf(ch), dLat = (n - s) / 4, dLng = (e - w) / 4;
      n = s + dLat * (4 - row); s += dLat * (3 - row);
      w += dLng * col; e = w + dLng;
    }
    return { lat: (s + n) / 2, lng: (w + e) / 2 };
  }
  const DIGIPIN_RE = /^[FCJKLMPT2-9]{3}-?[FCJKLMPT2-9]{3}-?[FCJKLMPT2-9]{4}$/i;

  /* ---------------------------------------------------------------- coordinates typed as text */
  // "12.9716, 77.5946" · "-33.86 151.21" · "12.97°N 77.59°E" · "12°58'17.8"N 77°35'40.6"E" · "N 12 58.3 E 77 35.7"
  function latLng(text) {
    let t = text.trim().toUpperCase().replace(/^[([{]\s*|\s*[)\]}]$/g, '').replace(/[′’‘`]/g, "'").replace(/[″”“]|''/g, '"').replace(/º|˚/g, '°').replace(/(^|[\s,;])\+(?=\d)/g, '$1');
    const dc = t.match(/^(-?\d{1,2}),(\d+)\s+(-?\d{1,3}),(\d+)$/);   // decimal commas, separated by a space
    if (dc) t = `${dc[1]}.${dc[2]} ${dc[3]}.${dc[4]}`;
    let m = t.match(/^(-?\d{1,2}(?:\.\d+)?)\s*°?\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*°?$/);
    if (m && (m[1].includes('.') || m[2].includes('.') || t.includes('°'))) {
      const lat = +m[1], lng = +m[2];
      return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
    }
    const part = String.raw`(\d{1,3}(?:\.\d+)?)\s*°?\s*(?:(\d{1,2}(?:\.\d+)?)\s*'?\s*(?:(\d{1,2}(?:\.\d+)?)\s*"?)?)?`;
    m = t.match(new RegExp(String.raw`^([NS])?\s*${part}\s*([NS])?\s*[,;\s]?\s*([EW])?\s*${part}\s*([EW])?$`));
    if (!m) return null;
    const h1 = m[1] || m[5], h2 = m[6] || m[10];
    if (!h1 || !h2 || (m[1] && m[5]) || (m[6] && m[10])) return null;   // degrees-minutes forms need N/S and E/W
    const val = (d, mi, s) => +d + (+mi || 0) / 60 + (+s || 0) / 3600;
    if (+m[3] >= 60 || +m[4] >= 60 || +m[8] >= 60 || +m[9] >= 60) return null;
    const lat = val(m[2], m[3], m[4]) * (h1 === 'S' ? -1 : 1), lng = val(m[7], m[8], m[9]) * (h2 === 'W' ? -1 : 1);
    return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
  }

  /** A spot from search text: coordinates, a Plus Code (short ones near `ref`), MGRS or a DIGIPIN; else null. */
  function parse(text, ref) {
    const t = (text || '').trim();
    if (t.length < 6) return null;
    const c = t.replace(/\s+/g, '').toUpperCase();
    if (DIGIPIN_RE.test(c) && (/[A-Z]/.test(c) || /^\d{3}-\d{3}-\d{4}$/.test(c))) {   // all digits: only as 123-456-7890
      const p = digipinDecode(c);
      if (p) return { ...p, kind: 'DIGIPIN', code: digipin(p.lat, p.lng) };
    }
    if (c.includes('+') && olcValid(c)) {
      const p = OLC_SHORT.test(c) ? (ref ? pluscodeRecover(c, ref) : null) : pluscodeDecode(c);
      if (p) return { lat: p.lat, lng: p.lng, kind: 'Plus Code', code: c };
    }
    const g = mgrsDecode(t);
    if (g) return { ...g, kind: 'MGRS', code: mgrs(g.lat, g.lng) };
    const ll = latLng(t);
    return ll ? { ...ll, kind: 'Coordinates', code: `${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}` } : null;
  }

  /** Every code for a point, for the sheet. */
  function codes(lat, lng) {
    const u = utm(lat, lng);
    return { dec: `${lat.toFixed(5)}, ${lng.toFixed(5)}`, dms: dms(lat, lng), plus: pluscode(lat, lng), digipin: digipin(lat, lng),
      utm: u ? utmText(u) : null, mgrs: mgrs(lat, lng) };
  }

  window.GEO = { dms, pluscode, pluscodeDecode, pluscodeRecover, olcValid, utm, utmToLatLng, mgrs, mgrsDecode, digipin, digipinDecode, latLng, parse, codes };
})();
