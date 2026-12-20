/* Boundary Maps — borders that change with zoom, and "what's here" for any point.
 * Data: one PMTiles file per layer in tiles/, prefix search shards in search/, export shapes in shapes/.
 * Layer list, colours and zoom ranges: layers.json (copied from config/layers.json by the build). */
(() => {
'use strict';
const REPO = 'Ganeshbasavarajappa/boundary-maps';
const STREETS = 'https://tiles.openfreemap.org/styles/liberty';
// label fonts are served with the app (web/fonts, fetched at build time) so borders never depend on a font server
const GLYPHS = `${location.origin}${location.pathname.replace(/[^/]*$/, '')}fonts/{fontstack}/{range}.pbf`;
const FONT = ['Noto Sans Regular'];
const SATELLITE = {
  tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg'],
  attribution: '<a href="https://s2maps.eu" target="_blank" rel="noopener">Sentinel-2 cloudless 2016</a> by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016)',
};
const LEVELS = ['village', 'taluk', 'district', 'state', 'country'];          // most detailed first
const ROWS = [...LEVELS, 'ac', 'pc', 'pin', 'police', 'ward'];
const ICON = {
  share: '<svg viewBox="0 0 24 24"><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 10.9l7.6-3.8M8.2 13.1l7.6 3.8"/></svg>',
  star: '<svg viewBox="0 0 24 24"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M12 21s-7-6.1-7-11.5A7 7 0 0 1 19 9.5C19 14.9 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  doc: '<svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/></svg>',
  flag: '<svg viewBox="0 0 24 24"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
};

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');
const store = {
  get(k, d) { try { const v = localStorage.getItem('bm.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('bm.' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
async function getJSON(url) { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); return r.json(); }

let CFG, BUILD, LAYERS = [], map, geo, V = '';
const BY = {}, PM = {}, HEAD = {};
let base = store.get('base', 'streets');
let visible = new Set();
let selected = null;           // {id, fid}
let here = null;               // {ll, hits, title}
let measuring = false, mPts = [];
let sheetSeq = 0;              // newest sheet request wins; older async results are dropped
let tapTimer = null;           // a single tap waits briefly so a double-tap can zoom instead

/* ------------------------------------------------------------------ start */
async function init() {
  try {
    CFG = await getJSON('layers.json');
    BUILD = await getJSON('build.json');
  } catch {
    notice('The map data hasn’t been built yet. It appears here after the first GitHub Actions build finishes.');
    CFG ||= { levels: [], overlays: [] }; BUILD = { layers: [] };
  }
  V = encodeURIComponent(BUILD.built || '');
  const present = new Set(BUILD.layers);
  LAYERS = [...CFG.levels.map(l => ({ ...l, kind: 'level' })), ...CFG.overlays.map(l => ({ ...l, kind: 'overlay' }))]
    .filter(l => present.has(l.id));
  LAYERS.forEach(L => { BY[L.id] = L; L.keys = (BUILD.parts?.[L.id] || []).map(p => `${L.id}--${p}`); if (!L.keys.length) L.keys = [L.id]; });
  visible = new Set(store.get('visible', LAYERS.filter(l => l.kind === 'level').map(l => l.id)).filter(id => BY[id]));

  const proto = new pmtiles.Protocol();
  maplibregl.addProtocol('pmtiles', proto.tile);
  for (const L of LAYERS) for (const key of L.keys) {
    const p = new pmtiles.PMTiles(new URL(`tiles/${key}.pmtiles?v=${V}`, location.href).href);
    proto.add(p); PM[key] = p;
  }

  if (!webglOK()) {   // no map, but search, "what's here" and exports still work
    notice('This browser has WebGL turned off, so the map can’t be drawn. Search and “What’s at my location” still work.');
    $('#layersBtn').hidden = true; $('#measureBtn').hidden = true;
    bindUI();
    const q0 = hashParams();
    if (q0.at) { const [lat, lng] = q0.at.split(',').map(Number); if (Number.isFinite(lat) && Number.isFinite(lng)) showHere({ lng, lat }, { keepView: true }); }
    else if (q0.sel) { const [key, fid] = q0.sel.split(':'), id = key.split('--')[0]; if (BY[id] && +fid) openFeature(id, +fid, q0.n ? { n: q0.n } : null, { keepView: true, key }); }
    return;
  }
  map = new maplibregl.Map({
    container: 'map', style: await buildStyle(), center: [79.5, 22.5], zoom: innerWidth < 600 ? 3.7 : 4.2, hash: 'map',
    attributionControl: false, maxPitch: 0, dragRotate: false, pitchWithRotate: false,
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: '<a href="#" data-about>Boundary data sources</a>' }), 'bottom-right');
  map.addControl(new maplibregl.ScaleControl({ maxWidth: 90 }), 'bottom-left');
  geo = new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: false, fitBoundsOptions: { maxZoom: 14 } });
  map.addControl(geo, 'bottom-right');
  geo.on('geolocate', p => showHere({ lng: p.coords.longitude, lat: p.coords.latitude }));
  geo.on('error', () => toast('Couldn’t get your location. Check that location access is allowed.'));
  map.on('zoom', hint); map.on('idle', hint);
  map.on('click', e => {
    if (measuring) return addPoint(e.lngLat);
    clearTimeout(tapTimer);
    tapTimer = setTimeout(() => showHere(e.lngLat), 280);
  });
  map.on('dblclick', () => clearTimeout(tapTimer));
  map.on('zoomstart', () => clearTimeout(tapTimer));
  map.on('style.load', () => { drawMeasure(); if (selected) paintSel(selected, true); });
  bindUI();

  const q = hashParams();
  map.once('load', () => {
    if (q.at) {
      const [lat, lng] = q.at.split(',').map(Number);
      if (Number.isFinite(lat) && Number.isFinite(lng)) showHere({ lng, lat }, { keepView: true });
    } else if (q.sel) {
      const [key, fid] = q.sel.split(':'), id = key.split('--')[0];
      if (BY[id] && +fid) openFeature(id, +fid, q.n ? { n: q.n } : null, { keepView: true, key });
    }
  });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}

function webglOK() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}

/* ------------------------------------------------------------------ style */
const lighten = hex => { const n = parseInt(hex.slice(1), 16), f = c => Math.round(c + (255 - c) * 0.55); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };

async function baseStyle() {
  if (base === 'streets') {
    try {
      const s = await getJSON(STREETS);
      // hide the base map's own borders: ours replace them and show India's official outline
      s.layers.forEach(l => { if (l['source-layer'] === 'boundary') (l.layout ||= {}).visibility = 'none'; });
      return s;
    } catch (e) { console.warn('street map unavailable', e); toast('Street map unavailable, showing borders only'); }
  }
  return { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': base === 'satellite' ? '#0b1220' : '#eef1f4' } }] };
}

async function buildStyle() {
  const s = await baseStyle();
  s.glyphs ||= GLYPHS;
  const sat = base === 'satellite';
  if (sat) {
    s.sources.sat = { type: 'raster', tiles: SATELLITE.tiles, tileSize: 256, maxzoom: 15, attribution: SATELLITE.attribution };
    s.layers.push({ id: 'sat', type: 'raster', source: 'sat' });
  }
  const sel = ['boolean', ['feature-state', 'sel'], false];
  const vis = L => ({ visibility: visible.has(L.id) ? 'visible' : 'none' });
  const each = (list, fn) => list.forEach(L => L.keys.forEach(k => fn(L, k)));
  each(LAYERS, (L, k) => { s.sources['s_' + k] = { type: 'vector', url: 'pmtiles://' + PM[k].source.getKey() }; });
  const small = [...LAYERS].reverse();       // most detailed first, so bigger borders draw on top
  each(small, (L, k) => {
    s.layers.push({ id: 'f_' + k, type: 'fill', source: 's_' + k, 'source-layer': L.id, minzoom: L.tiles[0], layout: vis(L),
      paint: { 'fill-color': '#2563eb', 'fill-opacity': ['case', sel, 0.14, 0] } });
  });
  each(small, (L, k) => {
    const w = L.width, stops = [];
    for (let i = 0; i < w.length; i += 2) stops.push(w[i], w[i + 1]);
    s.layers.push({ id: 'l_' + k, type: 'line', source: 's_' + k, 'source-layer': L.id, minzoom: L.minzoom,
      layout: { ...vis(L), 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': sat ? lighten(L.color) : L.color, 'line-width': ['interpolate', ['linear'], ['zoom'], ...stops], 'line-opacity': 0.9,
        ...(L.dash ? { 'line-dasharray': L.dash } : {}) } });
  });
  each(LAYERS, (L, k) => {
    s.layers.push({ id: 'h_' + k, type: 'line', source: 's_' + k, 'source-layer': L.id, layout: { ...vis(L), 'line-join': 'round' },
      paint: { 'line-color': '#2563eb', 'line-width': ['case', sel, 4, 0], 'line-opacity': ['case', sel, 1, 0] } });
  });
  each(LAYERS, (L, k) => {
    s.layers.push({ id: 'n_' + k, type: 'symbol', source: 's_' + k, 'source-layer': L.id + '_label',
      minzoom: L.labels[0], maxzoom: L.labels[1],
      layout: { ...vis(L), 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': L.kind === 'level' ? 12.5 : 11,
        'text-max-width': 8, 'text-padding': 6, 'symbol-sort-key': ['id'] },
      paint: { 'text-color': sat ? '#fff' : (L.kind === 'level' ? '#1f2937' : L.color), 'text-halo-color': sat ? 'rgba(0,0,0,.8)' : 'rgba(255,255,255,.95)', 'text-halo-width': 1.5 } });
  });
  s.sources.measure = { type: 'geojson', data: { type: 'FeatureCollection', features: [] } };
  s.layers.push({ id: 'm_fill', type: 'fill', source: 'measure', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#f59e0b', 'fill-opacity': 0.18 } });
  s.layers.push({ id: 'm_line', type: 'line', source: 'measure', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': '#d97706', 'line-width': 2.5, 'line-dasharray': [2, 1] } });
  s.layers.push({ id: 'm_pt', type: 'circle', source: 'measure', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-color': '#d97706', 'circle-stroke-width': 2.5 } });
  return s;
}

function hint() {
  if (!map) return;
  const z = map.getZoom();
  const lv = LAYERS.filter(l => l.kind === 'level' && visible.has(l.id));
  const cur = [...lv].reverse().find(l => z >= l.minzoom), next = lv.find(l => z < l.minzoom);
  $('#hint').textContent = [cur && `${cur.label} borders`, next && `zoom in for ${next.label.toLowerCase()}`].filter(Boolean).join(' · ');
}

/* ------------------------------------------------------------------ selection */
function paintSel(s, on) {
  if (!s || !map || !map.getSource('s_' + s.key)) return;
  try { map.setFeatureState({ source: 's_' + s.key, sourceLayer: s.key.split('--')[0], id: s.fid }, { sel: on }); } catch { /* style reloading */ }
}
function select(key, fid) {          // key = layer id, or "village--<part>" for split layers
  paintSel(selected, false);
  selected = key ? { key, fid } : null;
  paintSel(selected, true);
}

/* ------------------------------------------------------------------ what's here */
async function lookup(lng, lat) {
  const hits = {};
  await Promise.all(LAYERS.flatMap(L => L.keys.map(async key => {
    try {
      const p = PM[key];
      const h = HEAD[key] || (HEAD[key] = await p.getHeader());
      if (lng < h.minLon || lng > h.maxLon || lat < h.minLat || lat > h.maxLat) return;
      const t = MVT.tileAt(lng, lat, h.maxZoom);
      const r = await p.getZxy(t.z, t.x, t.y);
      if (!r || !r.data) return;
      const found = MVT.hits(r.data, L.id, t);
      if (found.length && !hits[L.id]) hits[L.id] = { ...found[0], key };
    } catch (e) { console.warn('lookup', key, e); }
  })));
  return hits;
}

async function showHere(ll, opts = {}) {
  const my = ++sheetSeq;
  ll = { lng: ((ll.lng + 540) % 360) - 180, lat: ll.lat };
  $('#results').hidden = true; closePanel();
  openSheet('<div class="loading">Looking up this spot…</div>');
  const hits = await lookup(ll.lng, ll.lat);
  if (my !== sheetSeq) return;
  const top = LEVELS.find(id => hits[id]);
  here = { ll, hits, title: top ? hits[top].props.name : 'Unmapped area' };
  const z = map ? map.getZoom() : 99;
  const pick = LEVELS.find(id => hits[id] && visible.has(id) && z >= BY[id].minzoom - 0.5) || top;
  select(pick ? hits[pick].key : null, pick ? hits[pick].id : 0);
  if (!opts.keepView && map && map.getZoom() < 4) map.easeTo({ center: ll, zoom: 6 });
  renderHere();
  setHash({ at: `${ll.lat.toFixed(5)},${ll.lng.toFixed(5)}`, sel: null, n: null });
}

function chainText(id, p) {
  const parts = { village: [p.taluk, p.district, p.state], taluk: [p.district, p.state], district: [p.state], state: [p.country] }[id] || [];
  const words = { village: 'Village', taluk: 'Taluk / tehsil', district: 'District', state: 'State', country: 'Country' };
  return [words[id] || BY[id]?.label, parts.filter(Boolean).join(', ')].filter(Boolean).join(' in ');
}

function rowHTML(id, h) {
  const L = BY[id], p = h.props, extra = [];
  if (id === 'village') {
    if (p.gp) extra.push(`Gram panchayat: ${p.gp}`);
    if (p.block) extra.push(`Block: ${p.block}`);
    if (p.alt) extra.push(`Survey of India name: ${p.alt}`);
  }
  if (id === 'ac' && p.pc) extra.push(`Lok Sabha: ${p.pc}`);
  if (id === 'pin' && p.office) extra.push(p.office);
  if (id === 'ward' && p.city) extra.push(p.city);
  if (p.note) extra.push(p.note);
  return `<div class="row"><span class="k"><i style="background:${L.color}"></i>${esc(L.label)}</span>
    <span class="v" data-show="${h.key}:${h.id}" role="button" tabindex="0">${esc(p.name)}${extra.length ? `<small>${esc(extra.join(' · '))}</small>` : ''}</span>
    ${L.export ? `<button class="dl" data-dl="${id}:${h.id}:kml" aria-label="Download ${esc(L.label)} boundary as KML">KML</button>` : ''}</div>`;
}

function renderHere() {
  const { ll, hits } = here;
  const top = LEVELS.find(id => hits[id]);
  const inKA = /karnataka/i.test(hits.state?.props.name || '');
  const saved = isSaved(ll);
  openSheet(`
    <h2 class="sh-title">${esc(here.title)}</h2>
    <div class="sh-sub">${esc(top ? chainText(top, hits[top].props) : 'No boundary data for this spot')}</div>
    <div class="rows">${ROWS.filter(id => hits[id]).map(id => rowHTML(id, hits[id])).join('')}</div>
    <div class="actions">
      <button data-act="share">${ICON.share}Share</button>
      <button data-act="save" aria-pressed="${saved}">${ICON.star}${saved ? 'Saved' : 'Save'}</button>
      <a href="https://www.google.com/maps/search/?api=1&query=${ll.lat.toFixed(6)},${ll.lng.toFixed(6)}" target="_blank" rel="noopener">${ICON.pin}Google Maps</a>
      ${inKA ? `<a href="https://landrecords.karnataka.gov.in/" target="_blank" rel="noopener">${ICON.doc}Land records (Bhoomi)</a>` : ''}
      <a href="${esc(issueURL())}" target="_blank" rel="noopener">${ICON.flag}Report a wrong border</a>
    </div>
    <div class="coords">${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}</div>
    ${inKA ? '<div class="note">Survey numbers and plot borders: use the Dishaank app (KSRSAC, Government of Karnataka).</div>' : ''}
    <div class="note">Tap a name to outline it. Borders are indicative, not for legal use.</div>`);
}

/* a single boundary, opened from search, a shared link or a row tap */
async function openFeature(id, fid, row, opts = {}) {
  const my = ++sheetSeq;
  const L = BY[id], key = row?.v ? `${id}--${row.v}` : (opts.key || L.keys[0]);
  select(key, fid);
  let f = null;
  if (L.export) { try { f = await getJSON(`shapes/${id}/${fid}.json?v=${V}`); } catch { /* no shape file */ } }
  if (my !== sheetSeq) return;
  const name = f?.properties.name || row?.d || row?.n || '';
  const parents = row?.p || (f ? [f.properties.district, f.properties.state].filter(Boolean).join(', ') : '');
  const bbox = row?.b || (f && bboxOf(f.geometry));
  if (!opts.keepView && map) {
    if (bbox) map.fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], { padding: fitPad(), maxZoom: 12.5, duration: 900 });
    else if (row?.c) {   // offset (not padding: padding would stick to the map and break later fits)
      const pad = fitPad();
      map.flyTo({ center: row.c, zoom: 13.5, offset: [(pad.left - pad.right) / 2, (pad.top - pad.bottom) / 2], duration: 1200 });
    }
  }
  setHash({ sel: `${key}:${fid}`, n: name || null, at: null });
  openSheet(`
    <h2 class="sh-title">${esc(name)}</h2>
    <div class="sh-sub">${esc(L.label)}${parents ? ' in ' + esc(parents) : ''}</div>
    <div class="actions">
      <button data-act="share-sel">${ICON.share}Share</button>
      ${L.export ? `<button data-dl="${id}:${fid}:kml">${ICON.down}KML (Google Earth)</button><button data-dl="${id}:${fid}:geojson">${ICON.down}GeoJSON</button>` : ''}
    </div>
    <div class="note">Tap anywhere inside to see the village, taluk, constituency and more for that spot.</div>`);
}

function fitPad() {
  const wide = innerWidth >= 760;
  return { top: 70, left: wide ? 430 : 24, right: 64, bottom: wide ? 30 : Math.max(20, Math.min(innerHeight * 0.42, 360, innerHeight - 200)) };
}
function bboxOf(g) {
  const b = [180, 90, -180, -90];
  const walk = c => { if (typeof c[0] === 'number') { b[0] = Math.min(b[0], c[0]); b[1] = Math.min(b[1], c[1]); b[2] = Math.max(b[2], c[0]); b[3] = Math.max(b[3], c[1]); } else c.forEach(walk); };
  walk(g.coordinates); return b;
}

/* ------------------------------------------------------------------ export */
function toKML(f, id) {
  const p = f.properties, x = s => esc(s);
  const ring = r => `<LinearRing><coordinates>${r.map(c => c[0] + ',' + c[1]).join(' ')}</coordinates></LinearRing>`;
  const poly = rs => `<Polygon><outerBoundaryIs>${ring(rs[0])}</outerBoundaryIs>${rs.slice(1).map(r => `<innerBoundaryIs>${ring(r)}</innerBoundaryIs>`).join('')}</Polygon>`;
  const g = f.geometry, geom = g.type === 'Polygon' ? poly(g.coordinates) : `<MultiGeometry>${g.coordinates.map(poly).join('')}</MultiGeometry>`;
  const desc = Object.entries(p).filter(([k]) => !['fid', 'name'].includes(k)).map(([k, v]) => `${k}: ${v}`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${x(p.name)} (${x(BY[id].label)})</name>
<Style id="b"><LineStyle><color>ffeb6325</color><width>3</width></LineStyle><PolyStyle><color>33eb6325</color></PolyStyle></Style>
<Placemark><name>${x(p.name)}</name><description>${x(desc + '\nSource: Boundary Maps (open data, indicative only)')}</description><styleUrl>#b</styleUrl>${geom}</Placemark>
</Document></kml>`;
}
async function download(id, fid, fmt) {
  try {
    const f = await getJSON(`shapes/${id}/${fid}.json?v=${V}`);
    const file = `${f.properties.name} ${BY[id].label}`.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().replace(/\s+/g, '_');
    const blob = fmt === 'kml'
      ? new Blob([toKML(f, id)], { type: 'application/vnd.google-earth.kml+xml' })
      : new Blob([JSON.stringify({ type: 'FeatureCollection', features: [f] })], { type: 'application/geo+json' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${file}.${fmt}` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast(`Downloaded ${a.download}`);
  } catch (e) { console.warn(e); toast('Download failed — try again'); }
}

/* ------------------------------------------------------------------ search */
const shards = new Map();
function shard(key) {
  if (!shards.has(key)) shards.set(key, getJSON(`search/${encodeURIComponent(key)}.json?v=${V}`).catch(() => { shards.delete(key); return []; }));
  return shards.get(key);
}
async function search(text) {
  const [first, ...rest] = text.split(',');
  const nq = norm(first), filters = rest.map(norm).filter(Boolean);
  if (nq.length < 3) return null;
  const rows = await shard(nq.slice(0, 3));
  const order = Object.fromEntries(LAYERS.map((l, i) => [l.id, i]));
  const out = [];
  for (const r of rows) {
    if (!BY[r.l]) continue;
    r._n ||= norm(r.n);
    if (!r._n.startsWith(nq)) continue;
    if (filters.length) { r._p ||= norm(r.p); if (!filters.every(f => r._p.includes(f))) continue; }
    out.push(r);
  }
  out.sort((a, b) => (b._n === nq) - (a._n === nq) || order[a.l] - order[b.l] || a.n.length - b.n.length || a.n.localeCompare(b.n));
  return out.slice(0, 40);
}
function setupSearch() {
  const input = $('#q'), ul = $('#results');
  let list = [], cur = -1, timer, seq = 0;
  const cancel = () => { clearTimeout(timer); seq++; };
  const render = () => {
    if (!list.length) { ul.innerHTML = '<li class="empty">No matches. Try another spelling, or add a district after a comma: “Hosur, Krishnagiri”.</li>'; ul.hidden = false; return; }
    ul.innerHTML = list.map((r, i) => {
      const L = BY[r.l];
      return `<li role="option" data-i="${i}" aria-selected="${i === cur}">${esc(r.d ? `${r.n} (${r.d})` : r.n)}<span class="tag" style="background:${L.color}">${esc(L.label)}</span><small>${esc(r.p)}</small></li>`;
    }).join('');
    ul.hidden = false;
  };
  const pick = r => {
    cancel();
    ul.hidden = true; input.blur();
    input.value = r.d || r.n;
    $('#clearQ').hidden = false;
    if (!visible.has(r.l)) setVisible(r.l, true);
    openFeature(r.l, r.f, r);
  };
  input.addEventListener('input', () => {
    $('#clearQ').hidden = !input.value;
    cancel();
    const my = seq;
    timer = setTimeout(async () => {
      const res = await search(input.value);
      if (my !== seq) return;
      if (res === null) { list = []; ul.hidden = true; return; }
      list = res; cur = -1; render();
    }, 160);
  });
  input.addEventListener('keydown', e => {
    if (ul.hidden || !list.length) return;
    if (e.key === 'ArrowDown') { cur = Math.min(cur + 1, list.length - 1); render(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { cur = Math.max(cur - 1, 0); render(); e.preventDefault(); }
    else if (e.key === 'Escape') ul.hidden = true;
  });
  $('#searchbox').addEventListener('submit', async e => {
    e.preventDefault();
    if (!ul.hidden && cur >= 0 && list[cur]) return pick(list[cur]);
    cancel();
    const my = seq, res = await search(input.value);
    if (my !== seq) return;
    if (res && res.length) pick(res[0]);
    else if (res) { list = []; render(); }
  });
  ul.addEventListener('click', e => { const li = e.target.closest('li[data-i]'); if (li) pick(list[+li.dataset.i]); });
  $('#clearQ').onclick = () => { cancel(); list = []; input.value = ''; $('#clearQ').hidden = true; ul.hidden = true; input.focus(); };
}

/* ------------------------------------------------------------------ measure */
const R = 6371008.8, rad = d => d * Math.PI / 180;
function dist(a, b) {
  const dφ = rad(b[1] - a[1]), dλ = rad(b[0] - a[0]);
  const h = Math.sin(dφ / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dλ / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function area(pts) {   // spherical polygon area (m²)
  let s = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += rad(b[0] - a[0]) * (2 + Math.sin(rad(a[1])) + Math.sin(rad(b[1]))); }
  return Math.abs(s * R * R / 2);
}
const fmtDist = m => (m < 1000 ? `${m.toFixed(0)} m` : `${(m / 1000).toFixed(m < 10000 ? 2 : 1)} km`);
function fmtArea(m2) {
  const acres = m2 / 4046.8564224;
  const big = m2 >= 1e6 ? `${(m2 / 1e6).toFixed(2)} km²` : `${(m2 / 1e4).toFixed(2)} ha`;
  const g = Math.round(acres * 40);
  const guntas = acres < 100 ? ` (${Math.floor(g / 40)} acres ${g % 40} guntas)` : '';
  return `${big} · ${acres.toFixed(2)} acres${guntas}`;
}
function addPoint(ll) { mPts.push([ll.lng, ll.lat]); drawMeasure(); }
function drawMeasure() {
  if (!map || !map.getSource('measure')) return;
  const f = mPts.map(c => ({ type: 'Feature', geometry: { type: 'Point', coordinates: c } }));
  if (mPts.length > 1) f.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: mPts } });
  if (mPts.length > 2) f.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[...mPts, mPts[0]]] } });
  map.getSource('measure').setData({ type: 'FeatureCollection', features: f });
  let d = 0; for (let i = 1; i < mPts.length; i++) d += dist(mPts[i - 1], mPts[i]);
  $('#mDist').textContent = fmtDist(d);
  $('#mArea').textContent = mPts.length > 2 ? `Area ${fmtArea(area(mPts))}` : '';
}
function setMeasure(on) {
  measuring = on;
  $('#measureBtn').classList.toggle('on', on);
  $('#measureBar').hidden = !on;
  if (on) { closeSheet(); closePanel(); toast('Tap the map to measure'); }
  else { mPts = []; drawMeasure(); }
  if (map) map.getCanvas().style.cursor = on ? 'crosshair' : '';
}

/* ------------------------------------------------------------------ panels */
function openPanel(html) { $('#panelBody').innerHTML = html; $('#panel').hidden = false; }
function closePanel() { $('#panel').hidden = true; }
function openSheet(html) { $('#sheetBody').innerHTML = html; $('#sheet').hidden = false; }
function closeSheet() { $('#sheet').hidden = true; }

function setVisible(id, on) {
  on ? visible.add(id) : visible.delete(id);
  store.set('visible', [...visible]);
  if (map) for (const k of BY[id].keys) for (const p of ['f_', 'l_', 'h_', 'n_']) if (map.getLayer(p + k)) map.setLayoutProperty(p + k, 'visibility', on ? 'visible' : 'none');
  hint();
}
function layersPanel() {
  const item = L => `<label><input type="checkbox" data-layer="${L.id}" ${visible.has(L.id) ? 'checked' : ''}>
    <span class="sw ${L.dash ? 'dash' : ''}" style="border-color:${L.color}"></span>${esc(L.label)}<span class="mz">from zoom ${Math.ceil(L.minzoom)}</span></label>`;
  const radio = (v, t) => `<label><input type="radio" name="base" value="${v}" ${base === v ? 'checked' : ''}>${t}</label>`;
  openPanel(`<h2>Layers</h2>
    <h3>Borders</h3>${LAYERS.filter(l => l.kind === 'level').map(item).join('')}
    <h3>Overlays</h3>${LAYERS.filter(l => l.kind === 'overlay').map(item).join('') || '<p>None built yet.</p>'}
    <h3>Base map</h3>${radio('streets', 'Streets (OpenStreetMap)')}${radio('satellite', 'Satellite (Sentinel-2, 2016)')}${radio('none', 'Borders only')}`);
}
function aboutPanel() {
  const src = [...new Set(LAYERS.map(l => l.attribution))].map(a => `<li>${esc(a)}</li>`).join('');
  const counts = BUILD.counts || {};
  const n = id => (counts[id] ? Number(counts[id]).toLocaleString('en-IN') : null);
  openPanel(`<h2>Boundary Maps</h2>
    <p>Borders that change as you zoom: country, state, district, taluk and village. Overlays add assembly and Lok Sabha constituencies, PIN code areas, police station limits and Bengaluru wards. Tap anywhere to see every jurisdiction for that spot.</p>
    <p>${[['village', 'villages'], ['taluk', 'taluks / tehsils'], ['district', 'districts'], ['ac', 'assembly constituencies'], ['pin', 'PIN code areas']].filter(([id]) => n(id)).map(([id, t]) => `<b>${n(id)}</b> ${t}`).join(' · ')}</p>
    <h3>Data sources</h3><ul>${src}<li>Base map © OpenStreetMap contributors, OpenFreeMap</li></ul>
    <p>India's outline follows the Survey of India. Borders are indicative and must not be used for legal purposes. Data updated ${esc((BUILD.built || '').slice(0, 10) || '—')}.</p>
    <h3>Help improve it</h3>
    <p><a href="https://github.com/${REPO}" target="_blank" rel="noopener">Source code and data pipeline on GitHub</a> · <a href="https://github.com/${REPO}/issues/new" target="_blank" rel="noopener">Report a problem</a></p>`);
}
function savedPanel() {
  const list = store.get('saved', []);
  openPanel(`<h2>Saved places</h2>${list.length ? list.map((s, i) => `<label style="justify-content:space-between"><a href="#" data-go="${i}">${esc(s.name)}<br><small style="color:var(--muted)">${esc(s.sub || '')}</small></a><button class="icon" data-del="${i}" aria-label="Remove ${esc(s.name)}"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></label>`).join('')
    : '<p>Nothing saved yet. Tap a spot on the map, then <b>Save</b>.</p>'}<p class="note">Saved on this device only.</p>`);
}
const isSaved = ll => store.get('saved', []).some(s => Math.abs(s.lat - ll.lat) < 1e-5 && Math.abs(s.lng - ll.lng) < 1e-5);
function toggleSave() {
  const list = store.get('saved', []), { ll, hits } = here;
  const i = list.findIndex(s => Math.abs(s.lat - ll.lat) < 1e-5 && Math.abs(s.lng - ll.lng) < 1e-5);
  if (i >= 0) { list.splice(i, 1); toast('Removed from saved'); }
  else {
    const top = LEVELS.find(id => hits[id]);
    list.unshift({ name: here.title, sub: top ? chainText(top, hits[top].props) : '', lat: ll.lat, lng: ll.lng, t: Date.now() });
    toast('Saved on this device');
  }
  store.set('saved', list.slice(0, 200));
  renderHere();
}

/* ------------------------------------------------------------------ share, hash, report */
function hashParams() { return Object.fromEntries(new URLSearchParams(location.hash.slice(1))); }
function setHash(upd) {
  const p = new URLSearchParams(location.hash.slice(1));
  for (const [k, v] of Object.entries(upd)) (v == null ? p.delete(k) : p.set(k, v));
  history.replaceState(history.state, '', '#' + p.toString().replace(/%2F/gi, '/').replace(/%2C/gi, ',').replace(/%3A/gi, ':'));
}
async function share(title) {
  const url = location.href;
  try { if (navigator.share) { await navigator.share({ title, url }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { toast(url); }
}
function issueURL() {
  const { ll, hits } = here;
  const lines = ROWS.filter(id => hits[id]).map(id => `- ${BY[id].label}: ${hits[id].props.name}`).join('\n');
  const body = `**Where:** ${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}\n**Link:** ${location.href}\n\n**What the map shows here:**\n${lines}\n\n**What is wrong, and what should it be?**\n\n`;
  return `https://github.com/${REPO}/issues/new?title=${encodeURIComponent(`Wrong border near ${here.title}`)}&body=${encodeURIComponent(body)}`;
}

/* ------------------------------------------------------------------ misc UI */
let toastTimer;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2600); }
function notice(msg) { const n = $('#notice'); n.textContent = msg; n.hidden = false; n.title = 'Tap to dismiss'; n.onclick = () => { n.hidden = true; }; }

// a shared link opened in a tab that already shows the app only changes the hash: follow it
// (the app's own hash updates use history.replaceState, which doesn't fire hashchange)
function followHash() {
  const q = hashParams();
  if (q.at) {
    const [lat, lng] = q.at.split(',').map(Number);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      const mz = (q.map || '').split('/');
      if (map && mz.length === 3) map.jumpTo({ zoom: +mz[0], center: [+mz[2], +mz[1]] });
      showHere({ lng, lat }, { keepView: true });
    }
  } else if (q.sel) {
    const [key, fid] = q.sel.split(':'), id = key.split('--')[0];
    if (BY[id] && +fid) openFeature(id, +fid, q.n ? { n: q.n } : null, { key });
  }
}
addEventListener('hashchange', followHash);

function bindUI() {
  setupSearch();
  $('#menuBtn').onclick = () => ($('#panel').hidden || !$('#panel h2')?.textContent.includes('Boundary Maps') ? aboutPanel() : closePanel());
  $('#layersBtn').onclick = () => ($('#panel').hidden || !$('#panel h2')?.textContent.includes('Layers') ? layersPanel() : closePanel());
  $('#savedBtn').onclick = () => ($('#panel').hidden || !$('#panel h2')?.textContent.includes('Saved') ? savedPanel() : closePanel());
  $('#locateBtn').onclick = () => {
    if (measuring) setMeasure(false);
    if (geo) return geo.trigger();
    navigator.geolocation.getCurrentPosition(p => showHere({ lng: p.coords.longitude, lat: p.coords.latitude }),
      () => toast('Couldn’t get your location. Check that location access is allowed.'), { enableHighAccuracy: true, timeout: 15000 });
  };
  $('#measureBtn').onclick = () => setMeasure(!measuring);
  $('#mUndo').onclick = () => { mPts.pop(); drawMeasure(); };
  $('#mClear').onclick = () => { mPts = []; drawMeasure(); };
  $('#mDone').onclick = () => setMeasure(false);
  $('#sheetClose').onclick = () => { sheetSeq++; closeSheet(); select(null); setHash({ at: null, sel: null, n: null }); };
  $('#panel').addEventListener('click', e => {
    if (e.target.closest('[data-close]')) return closePanel();
    const go = e.target.closest('[data-go]'), del = e.target.closest('[data-del]');
    if (go) { e.preventDefault(); const s = store.get('saved', [])[+go.dataset.go]; closePanel(); map?.flyTo({ center: [s.lng, s.lat], zoom: Math.max(map.getZoom(), 13) }); showHere({ lng: s.lng, lat: s.lat }, { keepView: true }); }
    if (del) { const list = store.get('saved', []); list.splice(+del.dataset.del, 1); store.set('saved', list); savedPanel(); }
  });
  $('#panel').addEventListener('change', async e => {
    const t = e.target;
    if (t.dataset.layer) setVisible(t.dataset.layer, t.checked);
    if (t.name === 'base' && map) { base = t.value; store.set('base', base); map.setStyle(await buildStyle()); }
  });
  $('#sheet').addEventListener('click', e => {
    const show = e.target.closest('[data-show]'), dl = e.target.closest('[data-dl]'), act = e.target.closest('[data-act]');
    if (show) {
      const [key, fid] = show.dataset.show.split(':'), id = key.split('--')[0];
      select(key, +fid);
      if (!map) return;
      if (BY[id].export) getJSON(`shapes/${id}/${fid}.json?v=${V}`).then(f => { const b = bboxOf(f.geometry); map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: fitPad(), maxZoom: 13 }); }).catch(() => {});
      else if (here) map.easeTo({ center: here.ll, zoom: Math.max(map.getZoom(), Math.min(BY[id].minzoom + 2.5, 14)) });
      if (!visible.has(id)) setVisible(id, true);
    }
    if (dl) { const [id, fid, fmt] = dl.dataset.dl.split(':'); download(id, +fid, fmt); }
    if (act) {
      const a = act.dataset.act;
      if (a === 'share') share(here?.title || 'Boundary Maps');
      if (a === 'share-sel') share($('#sheet .sh-title')?.textContent || 'Boundary Maps');
      if (a === 'save') toggleSave();
    }
  });
  $('#sheet').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('[data-show]')) e.target.click(); });
  document.addEventListener('click', e => { if (e.target.closest('[data-about]')) { e.preventDefault(); aboutPanel(); } });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { closePanel(); if (measuring) setMeasure(false); } });
}

init().catch(e => { console.error(e); notice('Something went wrong while loading the map. Please reload.'); });
})();
