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
// OpenStreetMap vector tiles (OpenMapTiles schema) for the road, railway and water views, on any base map
const OMT = { type: 'vector', url: 'https://tiles.openfreemap.org/planet' };   // its TileJSON carries the OpenFreeMap / OpenMapTiles / OSM credit
// Heights: Mapterhorn terrain tiles (Copernicus GLO-30 DEM, finer national DEMs in places), terrarium encoding, free for websites
const DEM = { tiles: ['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'], tileSize: 512, maxzoom: 12, encoding: 'terrarium',
  attribution: '<a href="https://mapterhorn.com/attribution" target="_blank" rel="noopener">Terrain © Mapterhorn</a>' };
// Sea depth for a tapped spot at sea: Mapzen terrain tiles on AWS Open Data (ETOPO1 bathymetry offshore)
const BATHY = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
// OpenHistoricalMap (CC0): borders of the past, with their dates. Its lines and labels are drawn; its areas answer a tap.
const OHM = { type: 'vector', url: 'https://vtiles.openhistoricalmap.org/maps/ohm.json' };
const OHM_ADMIN = 'https://vtiles.openhistoricalmap.org/maps/ohm_admin.json';
const THIS_YEAR = new Date().getFullYear();
const CONTOURS_JS = 'https://unpkg.com/maplibre-contour@0.2.0/dist/index.min.js';   // contour lines made in the browser from the DEM
const VIEWS = [
  { id: 'roads', label: 'Roads and highway numbers' },
  { id: 'rail', label: 'Railways and stations' },
  { id: 'air', label: 'Airports' },
  { id: 'water', label: 'Rivers, lakes and tanks' },
  { id: 'nature', label: 'Parks, reserves and forests' },
  { id: 'detail', label: 'House numbers, shops and services' },
  { id: 'terrain', label: 'Terrain and contour lines' },
  { id: '3d', label: '3D: tilt and turn the map' },
  { id: 'history', label: 'Borders in the past (OpenHistoricalMap)' },
];
const LEVELS = ['village', 'panchayat', 'taluk', 'district', 'state', 'country'];          // most detailed first
const ROWS = ['hood', ...LEVELS, 'ac', 'pc', 'pin', 'zip', 'postal', 'police', 'ward', 'sea'];
const POI_LAYERS = ['v_station', 'v_station_all', 'v_airport'];   // tappable symbols: a tap on one opens its details
const ICON = {
  share: '<svg viewBox="0 0 24 24"><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 10.9l7.6-3.8M8.2 13.1l7.6 3.8"/></svg>',
  star: '<svg viewBox="0 0 24 24"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M12 21s-7-6.1-7-11.5A7 7 0 0 1 19 9.5C19 14.9 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  doc: '<svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/></svg>',
  flag: '<svg viewBox="0 0 24 24"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  phone: '<svg viewBox="0 0 24 24"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>',
  go: '<svg viewBox="0 0 24 24"><path d="M12 2.8l9.2 9.2-9.2 9.2L2.8 12z"/><path d="M9 14.5V12a1 1 0 0 1 1-1h4.5M12.5 8.8l2.2 2.2-2.2 2.2"/></svg>',
  msg: '<svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>',
};

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');
const store = {
  get(k, d) { try { const v = localStorage.getItem('bm.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('bm.' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
async function getJSON(url) { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} ${url}`); return readJSON(r); }
// the site stores its search and shape files gzipped (pipeline/pack.py) to stay under GitHub Pages' size limit; a local build has plain JSON
async function gunzip(b) { return b[0] === 0x1f && b[1] === 0x8b ? new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) : b; }
async function readJSON(r) { return JSON.parse(new TextDecoder().decode(await gunzip(new Uint8Array(await r.arrayBuffer())))); }

let CFG, BUILD, LAYERS = [], PLACES = [], map, geo, V = '', SV = '';   // data version; search files' version (+ search index)
const BY = {}, PM = {}, HEAD = {};
let base = store.get('base', 'streets');
let visible = new Set();
let views = new Set(store.get('views', []).filter(v => v !== 'history' && VIEWS.some(x => x.id === v)));
let nav = null;                // compass, shown in 3D
let selected = null;           // {id, fid}
let here = null;               // {ll, hits, title}
let measuring = false, mPts = [];
let year = Math.max(1, Math.min(THIS_YEAR, Math.round(+store.get('year', 1950)) || 1950));   // borders in the past: the year shown
let sheetSeq = 0;              // newest sheet request wins; older async results are dropped
let tapTimer = null;           // a single tap waits briefly so a double-tap can zoom instead

/* ------------------------------------------------------------------ start */
async function init() {
  bindEarly();   // SOS and the sheet work even while (or if) the rest of the app can't load
  try {
    CFG = await getJSON('layers.json');
    BUILD = await getJSON('build.json');
  } catch {
    notice('The map data hasn’t been built yet. It appears here after the first GitHub Actions build finishes.');
    CFG ||= { levels: [], overlays: [] }; BUILD = { layers: [] };
  }
  V = encodeURIComponent(BUILD.built || '');
  SV = encodeURIComponent(`${BUILD.built || ''}-${BUILD.search || ''}`);   // pipeline/search_index.py changes search files after the build
  const present = new Set(BUILD.layers);
  LAYERS = [...CFG.levels.map(l => ({ ...l, kind: 'level' })), ...CFG.overlays.map(l => ({ ...l, kind: 'overlay' }))]
    .filter(l => present.has(l.id));
  PLACES = (CFG.places || []).map(l => ({ ...l, kind: 'place' })).filter(l => present.has(l.id));   // stations, airports: drawn by map views
  [...LAYERS, ...PLACES].forEach(L => { BY[L.id] = L; L.keys = (BUILD.parts?.[L.id] || []).map(p => `${L.id}--${p}`); if (!L.keys.length) L.keys = [L.id]; });
  visible = new Set(store.get('visible', LAYERS.filter(l => l.kind === 'level' || l.on).map(l => l.id)).filter(id => BY[id]));
  // a layer added since this browser last opened the app is shown if it is on by default
  const known = new Set(store.get('known', ['country', 'state', 'district', 'taluk', 'village', 'ac', 'pc', 'pin', 'police', 'ward']));
  LAYERS.forEach(L => { if (!known.has(L.id) && (L.kind === 'level' || L.on)) visible.add(L.id); });
  store.set('known', [...new Set([...known, ...LAYERS.map(l => l.id)])]);

  try { maplibregl.setRTLTextPlugin('https://unpkg.com/@mapbox/mapbox-gl-rtl-text@0.3.0/dist/mapbox-gl-rtl-text.js', true); } catch { /* already set */ }
  const proto = new pmtiles.Protocol();
  maplibregl.addProtocol('pmtiles', proto.tile);
  for (const L of [...LAYERS, ...PLACES]) for (const key of L.keys) {
    const p = new pmtiles.PMTiles(new URL(`tiles/${key}.pmtiles?v=${V}`, location.href).href);
    proto.add(p); PM[key] = p;
  }

  const hy = Math.round(+hashParams().y);   // a link to the borders of a past year
  if (hy >= 1 && hy <= THIS_YEAR) { year = hy; views.add('history'); }
  if (!webglOK()) {   // no map, but search, "what's here" and exports still work
    notice('This browser has WebGL turned off, so the map can’t be drawn. Search and “What’s at my location” still work.');
    $('#layersBtn').hidden = $('#measureBtn').hidden = $('.zooms').hidden = true;
    bindUI();
    if (views.has('history')) yearBar(true);
    openFromHash(hashParams());
    return;
  }
  map = new maplibregl.Map({
    container: 'map', style: await buildStyle(false), center: [79.5, 22.5], zoom: innerWidth < 600 ? 3.7 : 4.2, hash: 'map',
    attributionControl: false, maxPitch: views.has('3d') ? 75 : 0, dragRotate: false, pitchWithRotate: true,
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: '<a href="#" data-about>Boundary data sources</a>' }), 'bottom-right');
  map.addControl(new maplibregl.ScaleControl({ maxWidth: 90 }), 'bottom-left');
  geo = new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: false, fitBoundsOptions: { maxZoom: 14 } });
  map.addControl(geo, 'bottom-right');
  geo.on('geolocate', p => dir.on || measuring || showHere({ lng: p.coords.longitude, lat: p.coords.latitude }, { mine: true }));
  geo.on('error', () => toast('Couldn’t get your location. Check that location access is allowed.'));
  map.on('idle', hint);
  map.on('click', e => {
    if (measuring) return addPoint(e.lngLat);
    clearTimeout(tapTimer);
    if (dir.on) { tapTimer = setTimeout(() => dirTap(e), 280); return; }
    const poi = poiAt(e.point);
    tapTimer = setTimeout(() => (poi ? showHere(poi.ll, { poi }) : showHere(e.lngLat)), 280);
  });
  map.on('styleimagemissing', e => { if (ICON_DRAW[e.id]) map.addImage(e.id, drawIcon(e.id), { pixelRatio: 2 }); });
  map.on('dblclick', () => clearTimeout(tapTimer));
  map.on('zoomstart', () => clearTimeout(tapTimer));
  map.on('style.load', () => { drawMeasure(); drawDir(); if (selected) paintSel(selected, true); apply3D(); });
  cleanAreas().catch(() => {});
  bindUI();
  if (views.has('history')) yearBar(true);

  const q = hashParams();
  let opened = false;   // open the linked spot when the map is ready, or after 8 s if some map file never loads (offline)
  const open = () => { if (!opened) { opened = true; openFromHash(q); } };
  map.once('load', open);
  setTimeout(open, 8000);
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || new URLSearchParams(location.search).has('sw'))) navigator.serviceWorker.register('sw.js').catch(() => {});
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

async function buildStyle(waitForContours = true) {
  const s = await baseStyle();
  s.glyphs ||= GLYPHS;
  const sat = base === 'satellite';
  if (sat) {
    s.sources.sat = { type: 'raster', tiles: SATELLITE.tiles, tileSize: 256, maxzoom: 15, attribution: SATELLITE.attribution };
    s.layers.push({ id: 'sat', type: 'raster', source: 'sat' });
  }
  s.sources.openmaptiles ||= OMT;
  let contours = null;
  if (views.has('terrain')) {
    if (waitForContours || contourReady) contours = await contourSource();
    else contourSource().then(c => { if (c && map && views.has('terrain')) restyle(); });   // don't hold up the first map for it
  }
  if (views.has('terrain') || views.has('3d')) {
    s.sources.dem = { type: 'raster-dem', ...DEM, ...(contours ? { tiles: [contours.dem] } : {}) };   // shares the contour tool's tile cache
    s.sources.dem3d = { type: 'raster-dem', ...DEM };   // 3D gets its own source: MapLibre renders that better than one shared with hill shading
  }
  if (contours) s.sources.contours = { type: 'vector', tiles: [contours.url], maxzoom: 15 };
  // map views: hills and water under the roads, highlighted roads and railways above the base map's own, their labels above our borders
  const vl = viewLayers(sat, !!contours);
  const firstRoad = s.layers.findIndex(l => ['transportation', 'building', 'aeroway'].includes(l['source-layer']) || l.type === 'symbol');
  s.layers.splice(firstRoad < 0 ? s.layers.length : firstRoad, 0, ...vl.low);
  const lastRoad = s.layers.map(l => l['source-layer']).lastIndexOf('transportation');
  s.layers.splice(lastRoad < 0 ? s.layers.length : lastRoad + 1, 0, ...vl.lines);

  const sel = ['boolean', ['feature-state', 'sel'], false];
  const halo = sat ? 'rgba(0,0,0,.8)' : 'rgba(255,255,255,.95)';
  const vis = L => ({ visibility: visible.has(L.id) && !views.has('history') ? 'visible' : 'none' });   // the past replaces today's borders
  const each = (list, fn) => list.forEach(L => L.keys.forEach(k => fn(L, k)));
  const add = (k, layer) => s.layers.push({ ...layer, metadata: { 'bm:key': k } });   // setVisible finds a layer's parts by this key
  each([...LAYERS, ...PLACES], (L, k) => { s.sources['s_' + k] = { type: 'vector', url: 'pmtiles://' + PM[k].source.getKey() }; });
  const small = [...LAYERS].reverse();       // most detailed first, so bigger borders draw on top
  const areas = LAYERS.filter(L => L.geom !== 'point'), dots = LAYERS.filter(L => L.geom === 'point');
  each(small.filter(L => L.geom !== 'point'), (L, k) => {
    const sea = L.draw === 'sea';             // sea zones also tint the 12 and 24 nautical mile bands
    add(k, { id: 'f_' + k, type: 'fill', source: 's_' + k, 'source-layer': L.id, minzoom: sea ? 3 : L.tiles[0], layout: vis(L),
      paint: { 'fill-color': sea ? (sat ? '#7dd3fc' : '#0284c7') : '#2563eb',
        'fill-opacity': sea ? ['case', sel, 0.22, ['match', ['get', 'rank'], 0, 0.18, 1, 0.13, 2, 0.06, 0]] : ['case', sel, 0.14, 0] } });
  });
  each(small.filter(L => L.geom !== 'point'), (L, k) => {
    if (L.draw === 'sea') return seaLines(L, k, sat).forEach(l => add(k, { ...l, layout: { ...l.layout, ...vis(L) } }));
    const w = L.width, stops = [];
    for (let i = 0; i < w.length; i += 2) stops.push(w[i], w[i + 1]);
    add(k, { id: 'l_' + k, type: 'line', source: 's_' + k, 'source-layer': L.id, minzoom: L.minzoom,
      layout: { ...vis(L), 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': sat ? lighten(L.color) : L.color, 'line-width': ['interpolate', ['linear'], ['zoom'], ...stops], 'line-opacity': 0.9,
        ...(L.dash ? { 'line-dasharray': L.dash } : {}) } });
  });
  each(areas, (L, k) => {
    add(k, { id: 'h_' + k, type: 'line', source: 's_' + k, 'source-layer': L.id, layout: { visibility: visible.has(L.id) ? 'visible' : 'none', 'line-join': 'round' },   // the outline of a picked border, also in the past
      paint: { 'line-color': '#2563eb', 'line-width': ['case', sel, 4, 0], 'line-opacity': ['case', sel, 1, 0] } });
  });
  each(dots, (L, k) => {   // point overlays (postal codes): a dot and the code, from their own zoom
    add(k, { id: 'l_' + k, type: 'circle', source: 's_' + k, 'source-layer': L.id, minzoom: L.minzoom, layout: vis(L),
      paint: { 'circle-radius': 3, 'circle-color': L.color, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1 } });
  });
  each(dots, (L, k) => {
    add(k, { id: 'n_' + k, type: 'symbol', source: 's_' + k, 'source-layer': L.id, minzoom: L.labels[0],
      layout: { ...vis(L), 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 11, 'text-anchor': 'top', 'text-offset': [0, 0.5] },
      paint: { 'text-color': sat ? '#fff' : L.color, 'text-halo-color': halo, 'text-halo-width': 1.5 } });
  });
  each(areas, (L, k) => {
    add(k, { id: 'n_' + k, type: 'symbol', source: 's_' + k, 'source-layer': L.id + '_label',
      minzoom: L.labels[0], maxzoom: L.labels[1],
      layout: { ...vis(L), 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': L.kind === 'level' ? 12.5 : 11,
        'text-max-width': 8, 'text-padding': 6, 'symbol-sort-key': ['id'] },
      paint: { 'text-color': sat ? '#fff' : (L.kind === 'level' ? '#1f2937' : L.color), 'text-halo-color': halo, 'text-halo-width': 1.5 } });
    if (L.draw === 'sea') {   // names of maritime boundaries along the lines, with the treaty year
      add(k, { id: `n_${k}:lines`, type: 'symbol', source: 's_' + k, 'source-layer': 'sea_lines', minzoom: 5, filter: ['has', 'name'],
        layout: { ...vis(L), 'symbol-placement': 'line', 'symbol-spacing': 420, 'text-max-angle': 30, 'text-font': FONT, 'text-size': 10.5,
          'text-field': ['case', ['has', 'year'], ['concat', ['get', 'name'], ' (', ['get', 'year'], ')'], ['get', 'name']] },
        paint: { 'text-color': sat ? '#e0f2fe' : '#075985', 'text-halo-color': halo, 'text-halo-width': 1.4 } });
    }
  });
  if (views.has('history')) { s.sources.ohm = OHM; s.layers.push(...historyLayers(sat)); }
  s.layers.push(...vl.labels);   // stations, airports, road numbers: above the border labels, so they win label collisions
  s.sources.measure = { type: 'geojson', data: { type: 'FeatureCollection', features: [] } };
  s.layers.push({ id: 'm_fill', type: 'fill', source: 'measure', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#f59e0b', 'fill-opacity': 0.18 } });
  s.layers.push({ id: 'm_line', type: 'line', source: 'measure', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': '#d97706', 'line-width': 2.5, 'line-dasharray': [2, 1] } });
  s.layers.push({ id: 'm_pt', type: 'circle', source: 'measure', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-color': '#d97706', 'circle-stroke-width': 2.5 } });
  s.sources.dir = { type: 'geojson', data: { type: 'FeatureCollection', features: [] } };
  const road = (id, on, color, width) => s.layers.push({ id, type: 'line', source: 'dir', filter: ['==', ['get', 'on'], on], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': color, 'line-width': width } });
  road('dir_alt_edge', false, '#fff', 8); road('dir_alt', false, '#94a3b8', 5);
  road('dir_edge', true, '#fff', 10); road('dir_line', true, '#1d4ed8', 6);
  s.sources['route-at'] = { type: 'geojson', data: { type: 'FeatureCollection', features: [] } };
  s.layers.push({ id: 'route_at', type: 'circle', source: 'route-at', paint: { 'circle-radius': 7, 'circle-color': '#92400e', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5 } });
  return s;
}

// Maritime boundaries come from their own tile layer (sea_lines): the zones' own outlines would also run along every coast.
function seaLines(L, k, sat) {
  const c = sat ? '#7dd3fc' : L.color;
  const w = (a, b, d) => ['interpolate', ['linear'], ['zoom'], 2, a, 6, b, 10, d];
  const line = (style, paint, minzoom = L.minzoom) => ({ id: `l_${k}:${style}`, type: 'line', source: 's_' + k, 'source-layer': 'sea_lines', minzoom,
    filter: ['==', ['get', 'style'], style], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': c, ...paint } });
  return [
    line('baseline', { 'line-color': sat ? '#cbd5e1' : '#64748b', 'line-width': 0.8, 'line-dasharray': [2, 2], 'line-opacity': 0.8 }, 5),
    line('limit', { 'line-width': w(0.8, 1.3, 2), 'line-dasharray': [0, 2] }),     // 200 nautical mile limit: dots (round caps)
    line('median', { 'line-width': w(0.7, 1.3, 2), 'line-dasharray': [3, 2] }),    // median lines and claims not settled by treaty
    line('unsettled', { 'line-color': sat ? '#fda4af' : '#be123c', 'line-width': w(0.7, 1.3, 2), 'line-dasharray': [1.5, 1.5] }),
    line('joint', { 'line-width': w(0.7, 1.3, 2), 'line-dasharray': [4, 2, 1, 2] }),
    line('agreed', { 'line-width': w(0.8, 1.6, 2.4) }),                            // treaties and court rulings
  ];
}

/* ------------------------------------------------------------------ map views (OpenStreetMap roads, railways, water; terrain) */
function viewLayers(sat, hasContours) {
  const out = { low: [], lines: [], labels: [] };
  const lay = (group, view, l) => out[group].push({ source: 'openmaptiles', ...l, id: 'v_' + l.id, metadata: { 'bm:view': view },
    layout: { ...l.layout, visibility: views.has(view) ? 'visible' : 'none' } });
  const halo = sat ? 'rgba(0,0,0,.8)' : 'rgba(255,255,255,.95)';
  const z = (...stops) => ['interpolate', ['linear'], ['zoom'], ...stops];
  const cls = (...c) => ['match', ['get', 'class'], c, true, false];
  const notTunnel = ['!=', ['get', 'brunnel'], 'tunnel'];

  if (views.has('terrain')) {   // the elevation sources exist only while this view is on
    lay('low', 'terrain', { id: 'hillshade', type: 'hillshade', source: 'dem',
      paint: { 'hillshade-exaggeration': 0.5, 'hillshade-shadow-color': '#3f3424', 'hillshade-accent-color': '#3f3424', 'hillshade-highlight-color': '#ffffff' } });
    if (hasContours) {
      lay('low', 'terrain', { id: 'contour', type: 'line', source: 'contours', 'source-layer': 'contours', minzoom: 10,
        paint: { 'line-color': sat ? 'rgba(255,255,255,.5)' : 'rgba(133,77,14,.5)', 'line-width': ['match', ['get', 'level'], 1, 1.1, 0.55] } });
      lay('low', 'terrain', { id: 'contour_label', type: 'symbol', source: 'contours', 'source-layer': 'contours', minzoom: 11, filter: ['>', ['get', 'level'], 0],
        layout: { 'symbol-placement': 'line', 'symbol-spacing': 300, 'text-field': ['concat', ['number-format', ['get', 'ele'], {}], ' m'], 'text-font': FONT, 'text-size': 10 },
        paint: { 'text-color': sat ? '#fff' : '#854d0e', 'text-halo-color': halo, 'text-halo-width': 1.2 } });
    }
    lay('labels', 'terrain', { id: 'peak', type: 'circle', 'source-layer': 'mountain_peak', minzoom: 9, filter: cls('peak', 'volcano'),
      paint: { 'circle-radius': 3, 'circle-color': '#854d0e', 'circle-stroke-color': '#fff', 'circle-stroke-width': 1 } });
    lay('labels', 'terrain', { id: 'peak_name', type: 'symbol', 'source-layer': 'mountain_peak', minzoom: 9, filter: cls('peak', 'volcano'),
      layout: { 'text-field': ['case', ['has', 'ele'], ['concat', ['coalesce', ['get', 'name'], 'Peak'], '\n', ['number-format', ['get', 'ele'], {}], ' m'], ['coalesce', ['get', 'name'], '']],
        'text-font': FONT, 'text-size': 11, 'text-anchor': 'top', 'text-offset': [0, 0.5], 'text-max-width': 8 },
      paint: { 'text-color': sat ? '#fff' : '#713f12', 'text-halo-color': halo, 'text-halo-width': 1.4 } });
  }

  // water: lakes, reservoirs and tanks (seasonal ones lighter), rivers, canals and streams
  lay('low', 'water', { id: 'water', type: 'fill', 'source-layer': 'water', filter: ['all', ['!=', ['get', 'class'], 'ocean'], notTunnel],
    paint: { 'fill-color': '#2563eb', 'fill-opacity': ['case', ['==', ['get', 'intermittent'], 1], 0.22, 0.42] } });
  lay('low', 'water', { id: 'water_edge', type: 'line', 'source-layer': 'water', minzoom: 11, filter: ['!=', ['get', 'class'], 'ocean'],
    paint: { 'line-color': '#1d4ed8', 'line-width': 0.7, 'line-opacity': 0.7 } });
  lay('low', 'water', { id: 'river', type: 'line', 'source-layer': 'waterway', filter: cls('river', 'canal'), layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['match', ['get', 'class'], 'canal', '#0e7490', '#1d4ed8'], 'line-width': z(4, 0.6, 8, 1.4, 12, 3, 16, 7) } });
  lay('low', 'water', { id: 'stream', type: 'line', 'source-layer': 'waterway', minzoom: 11, filter: ['!', cls('river', 'canal')], layout: { 'line-cap': 'round' },
    paint: { 'line-color': '#3b82f6', 'line-width': z(11, 0.6, 16, 2.2), 'line-opacity': ['case', ['==', ['get', 'intermittent'], 1], 0.55, 0.9] } });
  lay('labels', 'water', { id: 'river_name', type: 'symbol', 'source-layer': 'waterway', minzoom: 8, filter: ['all', ['has', 'name'], cls('river', 'canal')],
    layout: { 'symbol-placement': 'line', 'symbol-spacing': 320, 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 11.5, 'text-letter-spacing': 0.06 },
    paint: { 'text-color': sat ? '#bfdbfe' : '#1e40af', 'text-halo-color': halo, 'text-halo-width': 1.4 } });
  lay('labels', 'water', { id: 'lake_name', type: 'symbol', 'source-layer': 'water_name', minzoom: 7,
    filter: ['all', ['==', ['geometry-type'], 'Point'], ['!', cls('ocean')]],
    layout: { 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 11.5, 'text-max-width': 7 },
    paint: { 'text-color': sat ? '#bfdbfe' : '#1e3a8a', 'text-halo-color': halo, 'text-halo-width': 1.4 } });

  // parks and protected areas: national parks, nature reserves, wildlife sanctuaries, reserve forests (OpenStreetMap)
  const poly = ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false];
  lay('low', 'nature', { id: 'park', type: 'fill', 'source-layer': 'park', filter: poly,
    paint: { 'fill-color': '#16a34a', 'fill-opacity': sat ? 0.2 : 0.14 } });
  lay('low', 'nature', { id: 'park_edge', type: 'line', 'source-layer': 'park', filter: poly,
    paint: { 'line-color': sat ? '#86efac' : '#15803d', 'line-width': z(4, 0.6, 10, 1.5, 14, 2.6), 'line-dasharray': [3, 1.5] } });
  lay('labels', 'nature', { id: 'park_name', type: 'symbol', 'source-layer': 'park', minzoom: 6,
    filter: ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false],
    layout: { 'text-field': ['coalesce', ['get', 'name_en'], ['get', 'name']], 'text-font': FONT, 'text-size': 11.5, 'text-max-width': 8,
      'symbol-sort-key': ['coalesce', ['get', 'rank'], 99] },
    paint: { 'text-color': sat ? '#dcfce7' : '#166534', 'text-halo-color': halo, 'text-halo-width': 1.5 } });

  // house numbers, shops and services (OpenStreetMap)
  const poiName = ['coalesce', ['get', 'name_en'], ['get', 'name'], ''];
  lay('labels', 'detail', { id: 'poi_dot', type: 'circle', 'source-layer': 'poi', minzoom: 15,
    paint: { 'circle-radius': z(15, 2, 18, 4), 'circle-stroke-color': '#fff', 'circle-stroke-width': 1,
      'circle-color': ['match', ['get', 'class'], ['hospital', 'pharmacy', 'doctors', 'clinic', 'dentist'], '#dc2626', ['school', 'college', 'library'], '#7c3aed',
        ['bus', 'railway', 'fuel', 'parking'], '#1d4ed8', ['police', 'fire_station', 'town_hall', 'post', 'bank', 'atm'], '#0f766e', '#c2410c'] } });
  lay('labels', 'detail', { id: 'poi_name', type: 'symbol', 'source-layer': 'poi', minzoom: 15.5, filter: ['!=', poiName, ''],
    layout: { 'text-field': poiName, 'text-font': FONT, 'text-size': 11, 'text-anchor': 'top', 'text-offset': [0, 0.5], 'text-max-width': 8, 'symbol-sort-key': ['coalesce', ['get', 'rank'], 99] },
    paint: { 'text-color': sat ? '#fff' : '#374151', 'text-halo-color': halo, 'text-halo-width': 1.4 } });
  lay('labels', 'detail', { id: 'housenumber', type: 'symbol', 'source-layer': 'housenumber', minzoom: 17,
    layout: { 'text-field': ['get', 'housenumber'], 'text-font': FONT, 'text-size': 11 },
    paint: { 'text-color': sat ? '#fff' : '#6b7280', 'text-halo-color': halo, 'text-halo-width': 1.2 } });

  // roads: expressways and national / state highways with their numbers (OpenStreetMap ref, e.g. NH48, SH17)
  const major = cls('motorway', 'trunk', 'primary', 'secondary');
  const color = ['match', ['get', 'class'], 'motorway', '#b91c1c', 'trunk', '#ea580c', 'primary', '#f59e0b', 'secondary', '#facc15', '#fde68a'];
  const wid = (m, t, p, o) => ['match', ['get', 'class'], 'motorway', m, 'trunk', t, 'primary', p, o];
  // every other road OpenStreetMap has (the tiles carry them from zoom 12-14): drawn first, so the big roads sit on top
  const local = cls('tertiary', 'minor', 'service', 'busway');
  lay('lines', 'roads', { id: 'road_local_case', type: 'line', 'source-layer': 'transportation', minzoom: 9, filter: ['all', local, notTunnel],
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': sat ? 'rgba(15,23,42,.6)' : '#9ca3af', 'line-width': z(9, ['match', ['get', 'class'], 'tertiary', 1.6, 0.8], 13, ['match', ['get', 'class'], 'tertiary', 5, 'service', 2.4, 3.6], 16, ['match', ['get', 'class'], 'tertiary', 13, 'service', 6, 10]) } });
  lay('lines', 'roads', { id: 'road_local', type: 'line', 'source-layer': 'transportation', minzoom: 9, filter: ['all', local, notTunnel],
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': ['match', ['get', 'class'], 'tertiary', '#fde68a', '#ffffff'], 'line-width': z(9, ['match', ['get', 'class'], 'tertiary', 0.9, 0.4], 13, ['match', ['get', 'class'], 'tertiary', 3.6, 'service', 1.4, 2.6], 16, ['match', ['get', 'class'], 'tertiary', 11, 'service', 4.5, 8]) } });
  lay('lines', 'roads', { id: 'road_track', type: 'line', 'source-layer': 'transportation', minzoom: 12, filter: ['==', ['get', 'class'], 'track'],
    paint: { 'line-color': sat ? '#fde68a' : '#a16207', 'line-width': z(12, 0.8, 16, 2.4), 'line-dasharray': [3, 1.5] } });
  lay('lines', 'roads', { id: 'road_path', type: 'line', 'source-layer': 'transportation', minzoom: 14, filter: ['==', ['get', 'class'], 'path'],
    layout: { 'line-cap': 'round' }, paint: { 'line-color': sat ? '#f1f5f9' : '#64748b', 'line-width': z(14, 0.8, 17, 2), 'line-dasharray': [0, 2] } });
  lay('lines', 'roads', { id: 'road_case', type: 'line', 'source-layer': 'transportation', minzoom: 5, filter: ['all', major, notTunnel],
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': sat ? 'rgba(15,23,42,.7)' : '#fff', 'line-width': z(5, wid(2.4, 2.2, 1.4, 1), 10, wid(6, 5.4, 4.2, 3.2), 15, wid(15, 13, 11, 9)) } });
  lay('lines', 'roads', { id: 'road', type: 'line', 'source-layer': 'transportation', minzoom: 5, filter: ['all', major, notTunnel],
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': color, 'line-width': z(5, wid(1.4, 1.2, 0.8, 0.5), 10, wid(4, 3.4, 2.6, 2), 15, wid(11, 9.5, 8, 6.5)) } });
  // warnings, worldwide from OpenStreetMap: roads and bridges under construction, fords, roads closed to the public
  const building = ['in', '_construction', ['to-string', ['get', 'class']]], ford = ['==', ['get', 'brunnel'], 'ford'];
  lay('lines', 'roads', { id: 'road_build_case', type: 'line', 'source-layer': 'transportation', minzoom: 9, filter: building,
    paint: { 'line-color': sat ? 'rgba(15,23,42,.7)' : '#fff', 'line-width': z(9, 3.5, 14, 8, 17, 16) } });
  lay('lines', 'roads', { id: 'road_build', type: 'line', 'source-layer': 'transportation', minzoom: 9, filter: building,
    paint: { 'line-color': '#dc2626', 'line-width': z(9, 2, 14, 5, 17, 11), 'line-dasharray': [1.2, 0.8] } });
  lay('lines', 'roads', { id: 'ford', type: 'line', 'source-layer': 'transportation', minzoom: 11, filter: ford,
    paint: { 'line-color': '#0284c7', 'line-width': z(11, 3, 16, 10), 'line-dasharray': [0.7, 0.5] } });
  lay('lines', 'roads', { id: 'road_closed', type: 'line', 'source-layer': 'transportation', minzoom: 13,
    filter: ['all', ['any', ['==', ['get', 'access'], 'no'], ['==', ['get', 'access'], false]], cls('motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor')],
    layout: { 'line-cap': 'round' },
    paint: { 'line-color': '#b91c1c', 'line-width': z(13, 1.4, 17, 3.2), 'line-dasharray': [0, 2.4] } });
  lay('labels', 'roads', { id: 'hazard_label', type: 'symbol', 'source-layer': 'transportation', minzoom: 13, filter: ['any', building, ford],
    layout: { 'symbol-placement': 'line-center', 'text-font': FONT, 'text-size': 11, 'text-max-angle': 40,
      'text-field': ['case', ford, 'Ford', ['==', ['get', 'brunnel'], 'bridge'], 'Bridge under construction', 'Under construction'] },
    paint: { 'text-color': ['case', ford, '#075985', '#991b1b'], 'text-halo-color': halo, 'text-halo-width': 1.6 } });
  lay('labels', 'roads', { id: 'road_ref', type: 'symbol', 'source-layer': 'transportation_name', minzoom: 6,
    filter: ['all', ['has', 'ref'], ['<=', ['length', ['to-string', ['get', 'ref']]], 9], major],
    layout: { 'symbol-placement': 'line', 'symbol-spacing': 380, 'text-field': ['get', 'ref'], 'text-font': FONT, 'text-size': 10.5,
      'text-rotation-alignment': 'viewport', 'text-pitch-alignment': 'viewport', 'text-padding': 6 },
    paint: { 'text-color': ['match', ['get', 'class'], 'secondary', '#422006', '#fff'], 'text-halo-color': color, 'text-halo-width': 2.4 } });
  if (base !== 'streets') {   // the street map labels its own roads
    lay('labels', 'roads', { id: 'road_name', type: 'symbol', 'source-layer': 'transportation_name', minzoom: 13, filter: ['has', 'name'],
      layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 11 },
      paint: { 'text-color': sat ? '#fff' : '#334155', 'text-halo-color': halo, 'text-halo-width': 1.3 } });
  }

  // railways (track pattern), metro lines; overview lines and stations worldwide from our own rail tiles
  const rail = ['all', ['==', ['get', 'class'], 'rail'], notTunnel];
  if (BY.rail) {   // Natural Earth overview lines until OpenStreetMap's railways are in the tiles (main lines from 8, all from 10)
    lay('lines', 'rail', { id: 'rail_overview', type: 'line', source: 's_' + BY.rail.keys[0], 'source-layer': 'rail_lines', maxzoom: 10,
      filter: ['==', ['get', 'kind'], 'rail'], layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': sat ? '#f8fafc' : '#374151', 'line-width': z(3, 0.5, 6, 1, 9, 1.8), 'line-opacity': z(9.2, 0.9, 10, 0) } });
  }
  lay('lines', 'rail', { id: 'rail', type: 'line', 'source-layer': 'transportation', minzoom: 4, filter: rail,
    paint: { 'line-color': sat ? '#f8fafc' : '#1f2937', 'line-width': z(4, 0.6, 8, 1.4, 12, 3, 16, 5) } });
  lay('lines', 'rail', { id: 'rail_ties', type: 'line', 'source-layer': 'transportation', minzoom: 8, filter: rail,
    paint: { 'line-color': sat ? '#1f2937' : '#fff', 'line-width': z(8, 0.6, 12, 1.6, 16, 3), 'line-dasharray': [3, 3] } });
  lay('lines', 'rail', { id: 'metro', type: 'line', 'source-layer': 'transportation', minzoom: 9, filter: ['==', ['get', 'class'], 'transit'],
    layout: { 'line-cap': 'round' }, paint: { 'line-color': '#7c3aed', 'line-width': z(9, 1, 12, 2.5, 16, 5) } });
  if (BY.rail && BUILD.counts?.rail !== 0) {   // stations: big junctions from zoom 7, other stations from 8-9, halts and metro from 11; the code in brackets
    const station = (id, extra) => lay('labels', 'rail', { id, type: 'symbol', source: 's_' + BY.rail.keys[0], 'source-layer': 'rail', ...extra,
      layout: { 'icon-image': ['match', ['get', 'kind'], 'metro', 'bm-metro', 'halt', 'bm-halt', 'bm-train'],
        'icon-size': z(6, 0.75, 12, 1), 'symbol-sort-key': ['get', 'z'], 'text-optional': true,
        'text-field': ['case', ['has', 'ref'], ['concat', ['get', 'name'], ' (', ['get', 'ref'], ')'], ['get', 'name']],
        'text-font': FONT, 'text-size': ['case', ['<=', ['get', 'z'], 7], 12, 11], 'text-max-width': 9,
        'text-variable-anchor': ['top', 'bottom', 'right', 'left'], 'text-radial-offset': 0.95, 'text-justify': 'auto', ...extra.layout },
      paint: { 'text-color': sat ? '#fff' : '#111827', 'text-halo-color': halo, 'text-halo-width': 1.5 } });
    station('station', { maxzoom: 11, layout: {} });                                    // zoomed out: stations take turns, so the map stays readable
    station('station_all', { minzoom: 11, layout: { 'icon-allow-overlap': true } });   // zoomed in: every station's icon, names where they fit
  } else {   // no stations in this build (the rail layer may still have its overview lines): OpenFreeMap's stations, from zoom 12
    const omt = ['all', cls('railway', 'rail'), ['!', ['match', ['get', 'subclass'], ['subway_entrance', 'train_station_entrance', 'tram_stop', 'platform'], true, false]]];
    lay('labels', 'rail', { id: 'station_osm', type: 'symbol', 'source-layer': 'poi', minzoom: 12, filter: ['all', omt, ['has', 'name']],
      layout: { 'icon-image': 'bm-train', 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 11.5, 'text-optional': true,
        'text-variable-anchor': ['top', 'bottom', 'right', 'left'], 'text-radial-offset': 0.95, 'text-max-width': 8 },
      paint: { 'text-color': sat ? '#fff' : '#111827', 'text-halo-color': halo, 'text-halo-width': 1.5 } });
  }
  if (BY.airport) {   // airports: big international ones from zoom 3 (code only until zoom 8), others with flights from 5, airfields from 7
    const src = 's_' + BY.airport.keys[0];
    lay('lines', 'air', { id: 'runway', type: 'line', source: src, 'source-layer': 'runways', minzoom: 9,
      paint: { 'line-color': sat ? '#e2e8f0' : '#64748b', 'line-width': z(9, 1.5, 12, 5, 15, 22) } });
    lay('labels', 'air', { id: 'airport', type: 'symbol', source: src, 'source-layer': 'airport',
      layout: { 'icon-image': ['match', ['get', 'kind'], 'international', 'bm-air-intl', 'scheduled', 'bm-air-dom', 'bm-air-field'],
        'icon-size': z(3, 0.8, 8, 1), 'symbol-sort-key': ['match', ['get', 'kind'], 'international', 0, 'scheduled', 1, 2], 'text-optional': true,
        'text-field': ['step', ['zoom'], ['coalesce', ['get', 'iata'], ['get', 'name']], 8,
          ['case', ['has', 'iata'], ['concat', ['get', 'name'], ' (', ['get', 'iata'], ')'], ['get', 'name']]],
        'text-font': FONT, 'text-size': 11.5, 'text-max-width': 9,
        'text-variable-anchor': ['top', 'bottom', 'right', 'left'], 'text-radial-offset': 1, 'text-justify': 'auto' },
      paint: { 'text-color': sat ? '#e0f2fe' : '#0c4a6e', 'text-halo-color': halo, 'text-halo-width': 1.5 } });
  }
  return out;
}

let contourLib = null, contourReady = null;   // Promise<{dem, url} | null>, loaded the first time the terrain view is on
function contourSource() {
  return contourLib ||= new Promise(resolve => {
    const give = v => { clearTimeout(timer); if (!v) contourLib = null; contourReady = v; resolve(v); };   // a failed load is retried next time
    const timer = setTimeout(() => give(null), 10000);
    const sc = Object.assign(document.createElement('script'), { src: CONTOURS_JS, async: true, crossOrigin: 'anonymous' });
    sc.onload = () => {
      try {
        const dem = new mlcontour.DemSource({ url: DEM.tiles[0], encoding: 'terrarium', maxzoom: DEM.maxzoom, worker: true, cacheSize: 100, timeoutMs: 15000 });
        dem.setupMaplibre(maplibregl);
        give({ dem: dem.sharedDemProtocolUrl, url: dem.contourProtocolUrl({ multiplier: 1, elevationKey: 'ele', levelKey: 'level', contourLayer: 'contours',
          thresholds: { 9: [200, 1000], 10: [100, 500], 11: [50, 250], 12: [20, 100], 13: [10, 50] } }) });   // zoom: [minor, major] metres
      } catch (e) { console.warn('contours', e); give(null); }
    };
    sc.onerror = () => { console.warn('contour library unavailable'); give(null); };
    document.head.append(sc);
  });
}

// Rebuild the style. Terrain is switched off first: MapLibre 4.7's style diff can't change terrain (it falls back to
// reloading everything), and apply3D() switches it back on once the elevation source is in the new style.
async function restyle() {
  const s = await buildStyle();
  if (!map) return;
  try { map.setTerrain(null); } catch { /* none set */ }
  map.setStyle(s);
  apply3D();
}

// 3D needs the elevation source, which buildStyle adds while terrain or 3D is on
function apply3D() {
  if (!map) return;
  const on = views.has('3d');
  if (on && !map.getSource('dem3d')) return;   // the style is still loading: style.load calls this again
  try { map.setTerrain(on ? { source: 'dem3d', exaggeration: 1.4 } : null); } catch (e) { console.warn('terrain', e); }
  if (on) {
    map.setMaxPitch(75); map.dragRotate.enable(); map.touchZoomRotate.enableRotation();
    if (!nav) { nav = new maplibregl.NavigationControl({ showZoom: false, visualizePitch: true }); map.addControl(nav, 'bottom-right'); }
    if (map.getPitch() < 5) map.easeTo({ pitch: 55, duration: 900 });
  } else {
    if (nav) { map.removeControl(nav); nav = null; }
    map.dragRotate.disable(); map.touchZoomRotate.disableRotation();
    if (map.getPitch() || map.getBearing()) {
      map.easeTo({ pitch: 0, bearing: 0, duration: 600 });
      map.once('moveend', () => { if (!views.has('3d')) map.setMaxPitch(0); });
    } else map.setMaxPitch(0);
  }
}

async function setView(id, on) {
  on ? views.add(id) : views.delete(id);
  if (id === '3d' && on) views.add('terrain');    // tilting is most useful with the hills shaded
  store.set('views', [...views].filter(v => v !== 'history'));   // the past is not kept for the next visit: a link (y=) is
  if (id === 'history') {   // the year bar and the sheet follow, map or not
    if (on && measuring) setMeasure(false);
    if (on && dir.on) setDir(false);
    yearBar(on);
    if (!on) { const b = $('#histBox'); if (b) b.innerHTML = ''; } else if ($('#histBox')) refreshHist();
  }
  if (!map) return;
  if (id === 'history') {
    await restyle();   // a different set of borders
  } else if (id === 'terrain' || id === '3d') {
    await restyle();
    if (on && map.getZoom() < 9) toast(id === '3d' ? 'Zoom in on hills to see them in 3D' : 'Zoom in to see contour lines and heights');
  } else {
    for (const l of map.getStyle()?.layers || []) if (l.metadata?.['bm:view'] === id) map.setLayoutProperty(l.id, 'visibility', on ? 'visible' : 'none');
  }
}

/* ------------------------------------------------------------------ icons drawn in the page (no icon files to fetch) */
const ICON_DRAW = {
  'bm-train': g => { tile(g, '#1f2937'); train(g, '#fff'); },
  'bm-halt': g => { tile(g, '#4b5563', 4); train(g, '#fff'); },
  'bm-metro': g => { tile(g, '#7c3aed', 11); g.fillStyle = '#fff'; g.font = 'bold 12px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('M', 11, 11.5); },
  'bm-air-intl': g => { tile(g, '#0369a1', 11); plane(g); },
  'bm-air-dom': g => { tile(g, '#0ea5e9', 11); plane(g); },
  'bm-air-field': g => { tile(g, '#64748b', 11); plane(g); },
};
function rrect(g, x, y, w, h, r) {   // canvas roundRect is missing before iOS 16
  r = Math.min(r, w / 2, h / 2);
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function tile(g, color, r = 5) {   // 22 px rounded square (r 11: circle) with a white edge
  g.fillStyle = '#fff'; rrect(g, 0, 0, 22, 22, r + 1); g.fill();
  g.fillStyle = color; rrect(g, 1.5, 1.5, 19, 19, r); g.fill();
}
function train(g, c) {
  g.fillStyle = c; rrect(g, 6.5, 4, 9, 10.5, 2.5); g.fill();
  g.fillStyle = '#1f2937'; g.fillRect(8, 5.8, 6, 3.4);
  g.beginPath(); g.arc(8.8, 12, 0.9, 0, 7); g.arc(13.2, 12, 0.9, 0, 7); g.fill();
  g.strokeStyle = c; g.lineWidth = 1.4; g.beginPath(); g.moveTo(8.5, 15); g.lineTo(7, 18); g.moveTo(13.5, 15); g.lineTo(15, 18); g.stroke();
}
function plane(g) {
  g.fillStyle = '#fff'; g.beginPath();
  for (const [x, y] of [[11, 3.5], [12, 5], [12, 9], [17.5, 12.4], [17.5, 13.8], [12, 12.2], [12, 15.8], [13.8, 17.2], [13.8, 18.4], [11, 17.6],
    [8.2, 18.4], [8.2, 17.2], [10, 15.8], [10, 12.2], [4.5, 13.8], [4.5, 12.4], [10, 9], [10, 5]]) g.lineTo(x, y);
  g.closePath(); g.fill();
}
function drawIcon(id) {
  const c = Object.assign(document.createElement('canvas'), { width: 44, height: 44 }), g = c.getContext('2d');
  g.scale(2, 2); ICON_DRAW[id](g);
  return g.getImageData(0, 0, 44, 44);
}

/* ------------------------------------------------------------------ places: stations and airports */
function poiAt(pt) {
  const layers = POI_LAYERS.filter(id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
  const near = f => { const q = map.project(f.geometry.coordinates); return (q.x - pt.x) ** 2 + (q.y - pt.y) ** 2; };
  const f = (layers.length ? map.queryRenderedFeatures([[pt.x - 16, pt.y - 16], [pt.x + 16, pt.y + 16]], { layers }) : [])
    .filter(f => near(f) <= 16 ** 2).sort((a, b) => near(a) - near(b))[0];   // the icon under the finger, not its label
  if (!f) return null;
  const [lng, lat] = f.geometry.coordinates;
  return { layer: f.layer.id.startsWith('v_station') ? 'rail' : 'airport', fid: f.id ?? f.properties.fid, props: f.properties, ll: { lng, lat } };
}
// A place's details from its tile (for search results and shared links, where nothing is drawn yet)
async function placeAt(id, fid, lng, lat) {
  const L = BY[id], z = L.tiles[1], t = MVT.tileAt(lng, lat, z);
  const r = await PM[L.keys[0]].getZxy(z, t.x, t.y);
  const here0 = { lng, lat };
  const near = (r?.data ? MVT.points(r.data, id, t) : []).filter(p => distKm(p, here0) < 0.15)   // ids change between builds; the spot doesn't
    .sort((a, b) => (b.id === fid) - (a.id === fid) || distKm(a, here0) - distKm(b, here0));
  return near[0] || null;
}
async function openPlace(id, fid, ll, opts = {}) {
  const L = BY[id];
  if (L.view && !views.has(L.view) && map) { await setView(L.view, true); if (!$('#panel').hidden) layersPanel(); }
  if (!opts.keepView && map) {
    const pad = fitPad();
    map.flyTo({ center: ll, zoom: id === 'airport' ? 12 : 14, offset: [(pad.left - pad.right) / 2, (pad.top - pad.bottom) / 2], duration: 1200 });
  }
  const p = await placeAt(id, fid, ll.lng, ll.lat).catch(() => null);
  showHere(p ? { lng: p.lng, lat: p.lat } : ll, { keepView: true, poi: { layer: id, fid, props: p?.props || {} } });
}
function poiHTML(poi) {
  const p = poi.props, L = BY[poi.layer], kindWord = poiKind(poi), extra = [], links = [];
  if (poi.layer === 'rail') {
    if (p.ref) extra.push(`Station code ${p.ref}`);
    if (p.op) extra.push(p.op);
    if (p.wd) links.push(`<a href="https://www.wikidata.org/wiki/${encodeURIComponent(p.wd)}" target="_blank" rel="noopener">Wikidata</a>`);
  } else {
    if (p.iata) extra.push(`IATA ${p.iata}`);
    if (p.icao) extra.push(`ICAO ${p.icao}`);
    if (p.city) extra.push(p.city);
    if (/^https?:\/\//.test(p.web || '')) links.push(`<a href="${esc(p.web)}" target="_blank" rel="noopener">Website</a>`);
    if (/^https?:\/\//.test(p.wiki || '')) links.push(`<a href="${esc(p.wiki)}" target="_blank" rel="noopener">Wikipedia</a>`);
  }
  return `<div class="row"><span class="k"><i style="background:${L.color}"></i>${esc(kindWord)}</span>
    <span class="v plain">${esc(p.name || '')}${extra.some(Boolean) ? `<small>${esc(extra.filter(Boolean).join(' · '))}</small>` : ''}${links.length ? `<small class="links">${links.join(' · ')}</small>` : ''}</span></div>`;
}
function poiKind(poi) {
  const k = poi.props.kind;
  return poi.layer === 'rail' ? ({ halt: 'Railway halt', metro: 'Metro station' }[k] || 'Railway station')
    : ({ international: 'International airport', scheduled: 'Airport (scheduled flights)' }[k] || 'Airfield (no scheduled flights)');
}

/* ------------------------------------------------------------------ nearest postal code (outside India) */
function distKm(a, b) {
  const R = 6371, rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
// GeoNames lists some territories under their own code where Natural Earth keeps them inside the country
const POSTAL_ALSO = { FR: ['RE', 'GF', 'GP', 'MQ', 'YT', 'PM', 'BL', 'MF'], NO: ['SJ'], FI: ['AX'] };
const pointTiles = new Map();   // 'key/z/x/y' -> Promise<points>, the last few decoded
function tilePoints(L, z, x, y) {
  const id = `${L.keys[0]}/${z}/${x}/${y}`;
  if (!pointTiles.has(id)) {
    pointTiles.set(id, PM[L.keys[0]].getZxy(z, x, y).then(r => (r?.data ? MVT.points(r.data, L.id, { z, x, y }) : [])).catch(() => []));
    if (pointTiles.size > 12) pointTiles.delete(pointTiles.keys().next().value);
  }
  return pointTiles.get(id);
}
async function nearestPostal(ll, iso2) {
  const L = LAYERS.find(l => l.lookup === 'nearest');
  if (!L || !iso2 || iso2 === 'IN') return null;   // India has PIN code areas
  const codes = new Set([iso2, ...(POSTAL_ALSO[iso2] || [])]), MAX = 30;
  const z = L.tiles[1], t = MVT.tileAt(ll.lng, ll.lat, z), w = 40075 * Math.cos(ll.lat * Math.PI / 180) / 2 ** z;   // tile width, km
  // q (set by the build): 2 = a regular code; 1 = position estimated by GeoNames; 0 = a code for one organisation
  // (a court, a company) or a PO box. Take the nearest regular code; the others only if no regular code is near.
  let best = null, any = null;
  const scan = async (dx, dy) => {
    for (const p of await tilePoints(L, z, t.x + dx, t.y + dy)) {
      if (!codes.has(p.props.cc)) continue;
      const d = distKm(ll, p), h = { ...p, d, key: L.keys[0] };
      if (!any || d < any.d) any = h;
      if ((p.props.q ?? 2) >= 2 && (!best || d < best.d)) best = h;
    }
  };
  await scan(0, 0);
  // a neighbouring tile is read only if its edge is nearer than the best code so far
  const ex = [t.fx * w, (1 - t.fx) * w], ey = [t.fy * w, (1 - t.fy) * w];
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const edge = Math.hypot(dx ? ex[dx > 0 ? 1 : 0] : 0, dy ? ey[dy > 0 ? 1 : 0] : 0);
    if (edge < (best?.d ?? MAX)) await scan(dx, dy);
  }
  const pick = best && best.d < MAX ? best : any;
  return pick && pick.d < MAX ? pick : null;
}

/* ------------------------------------------------------------------ road warnings and protected areas at a point */
// Read from the OpenStreetMap tile under the spot (OpenFreeMap, zoom 14), so they work with any map view and without WebGL.
let omtTiles = null;   // Promise<tile URL template>
function omtURL(z, x, y) {
  omtTiles ||= getJSON(OMT.url).then(j => j.tiles[0]).catch(e => { omtTiles = null; throw e; });
  return omtTiles.then(t => t.replace('{z}', z).replace('{x}', x).replace('{y}', y));
}
async function omtTile(z, x, y) {
  const r = await fetch(await omtURL(z, x, y));
  if (!r.ok) return null;
  return gunzip(new Uint8Array(await r.arrayBuffer()));
}
const HAZARDS = {   // most serious first
  bridge: ['Bridge under construction', 'OpenStreetMap marks a bridge here as unfinished. It may end suddenly: don’t cross it, even if a route tells you to.'],
  build: ['Road under construction', 'OpenStreetMap marks a road here as unfinished. It may be closed or end suddenly: follow the signs on the ground.'],
  ford: ['Ford: the road crosses water', 'Don’t drive or walk through flowing or flood water. It can be deeper and faster than it looks.'],
  closed: ['Road closed to the public', 'OpenStreetMap marks a public road here as closed or private.'],
};
const PUBLIC_ROADS = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor'];
function hazardOf(p) {
  if (String(p.class || '').endsWith('_construction')) return p.brunnel === 'bridge' ? 'bridge' : 'build';
  if (p.brunnel === 'ford') return 'ford';
  // OpenMapTiles also gives private driveways and gated estates access=no: only public roads count
  return (p.access === 'no' || p.access === false) && PUBLIC_ROADS.includes(p.class) ? 'closed' : null;
}
const PARK_WORDS = { national_park: 'National park', nature_reserve: 'Nature reserve', protected_area: 'Protected area' };
const parkKind = c => PARK_WORDS[c] || (c ? c.charAt(0).toUpperCase() + c.slice(1).replace(/_/g, ' ') : 'Protected area');
async function surroundings(ll, zoom = 16) {
  const t = MVT.tileAt(ll.lng, ll.lat, 14), home = await omtTile(14, t.x, t.y);
  if (!home || !home.length) return { hazards: [], parks: [] };
  const tileM = 40075016.686 * Math.cos(ll.lat * Math.PI / 180) / 2 ** 14;   // tile width, metres
  // "here" is about a fingertip at the zoom the map was tapped at: 30 to 300 m
  const reach = Math.min(300, Math.max(30, 18 * tileM / 512 * 2 ** (14 - zoom)));
  const near = {};
  const scan = (buf, dx, dy) => {
    for (const f of MVT.lines(buf, 'transportation', { ...t, fx: t.fx - dx, fy: t.fy - dy }, p => hazardOf(p))) {
      const k = hazardOf(f.props), m = f.d / f.extent * tileM;
      if (m <= reach && !(near[k] <= m)) near[k] = m;
    }
  };
  scan(home, 0, 0);
  const r = reach / tileM;   // a road just across the tile edge: read that tile too
  const sx = t.fx < r ? -1 : t.fx > 1 - r ? 1 : 0, sy = t.fy < r ? -1 : t.fy > 1 - r ? 1 : 0;
  const nb = [...new Set([[sx, 0], [0, sy], [sx, sy]].filter(([dx, dy]) => dx || dy).map(d => d.join()))].map(k => k.split(',').map(Number));
  const bufs = await Promise.all(nb.map(([dx, dy]) => omtTile(14, t.x + dx, t.y + dy).catch(() => null)));
  bufs.forEach((buf, i) => { if (buf && buf.length) scan(buf, ...nb[i]); });
  const seen = new Set(), parks = [];
  for (const h of MVT.hits(home, 'park', t)) {
    const name = h.props.name_en || h.props.name || h.props['name:latin'] || '', cls = String(h.props.class || '');
    if (!seen.has(name + '|' + cls)) { seen.add(name + '|' + cls); parks.push({ name, cls }); }
  }
  return { hazards: Object.keys(HAZARDS).filter(k => k in near).map(k => ({ kind: k, m: near[k] })), parks };
}
function warnHTML() {
  return (here?.env?.hazards || []).map(({ kind, m }) => `<div class="warn" role="note"><b>⚠ ${esc(HAZARDS[kind][0])}</b>
    <span class="dist">${m < 15 ? 'here' : `about ${Math.round(m / 5) * 5} m away`}</span><small>${esc(HAZARDS[kind][1])}</small></div>`).join('');
}
function parkHTML() {
  const inKA = /karnataka/i.test(here?.hits.state?.props.name || '');
  return (here?.env?.parks || []).map(p => `<div class="row"><span class="k"><i style="background:#16a34a"></i>Protected area</span>
    <span class="v plain">${esc(p.name || parkKind(p.cls))}<small>${esc(parkKind(p.cls))} · entry may need a permit: check with the park or forest authority before you go</small>
    ${inKA ? '<small class="links"><a href="https://aranyavihaara.karnataka.gov.in/" target="_blank" rel="noopener">Trek bookings: Aranya Vihaara (Karnataka Forest Department)</a></small>' : ''}</span></div>`).join('');
}

/* ------------------------------------------------------------------ location codes */
function codesHTML(ll, india) {
  if (!window.GEO) return `<div class="coords">${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}</div>`;
  const c = GEO.codes(ll.lat, ll.lng);
  if (!india) c.digipin = null;   // India Post's grid also covers neighbouring countries: show it only in India
  const b = (label, v) => (v ? `<button class="code" data-copy="${esc(v)}" aria-label="Copy ${esc(label)} ${esc(v)}"><span>${esc(label)}</span>${esc(v)}</button>` : '');
  return `<div class="codes">${b('Lat, long', c.dec)}${b('Plus Code', c.plus)}${b('DIGIPIN', c.digipin)}
    <details><summary>More formats: degrees, UTM, MGRS</summary><div class="codes">${b('Degrees', c.dms)}${b('UTM', c.utm)}${b('MGRS', c.mgrs)}</div></details>
    <small class="note">Tap a code to copy it. They work offline, and the Plus Code works anywhere in the world.</small></div>`;
}
async function copyText(text, what = 'Copied') {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = Object.assign(document.createElement('textarea'), { value: text });
    document.body.append(ta); ta.select();
    try { document.execCommand('copy'); } finally { ta.remove(); }
  }
  toast(`${what}: ${text.length > 40 ? text.slice(0, 40) + '…' : text}`);
}

/* ------------------------------------------------------------------ height and sea depth at a point */
// Safari's private browsing (and some privacy settings) add noise to pixels read back from a canvas; one unit of
// noise in the red channel would be 256 m. Test once with known colours; if they come back changed, read the
// image through VideoFrame instead (as MapLibre does), or give no height at all.
let noisyCanvas;
function canvasNoisy() {
  if (noisyCanvas === undefined) {
    try {
      const c = Object.assign(document.createElement('canvas'), { width: 5, height: 5 });
      const g = c.getContext('2d', { willReadFrequently: true });
      for (let i = 0; i < 25; i++) { const v = i * 4; g.fillStyle = `rgb(${v},${v + 1},${v + 2})`; g.fillRect(i % 5, Math.floor(i / 5), 1, 1); }
      const d = g.getImageData(0, 0, 5, 5).data;
      noisyCanvas = d.some((v, i) => i % 4 !== 3 && v !== i);
    } catch { noisyCanvas = true; }
  }
  return noisyCanvas;
}
async function readFrame(img, x, y, w, h) {
  const frame = new VideoFrame(img, { timestamp: 0 });
  try {
    const fmt = frame.format || '';
    if (!/^(RGB|BGR)/.test(fmt)) throw new Error(`pixel format ${fmt}`);
    const out = new Uint8ClampedArray(w * h * 4);
    await frame.copyTo(out, { rect: { x, y, width: w, height: h }, layout: [{ offset: 0, stride: w * 4 }] });
    if (fmt.startsWith('BGR')) for (let i = 0; i < out.length; i += 4) [out[i], out[i + 2]] = [out[i + 2], out[i]];
    return out;
  } finally { frame.close(); }
}
const demTiles = new Map();   // url -> Promise<{w, h, read(x, y, w, h)}>, the last few tiles
function demTile(url) {
  if (!demTiles.has(url)) {
    const p = (async () => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      const img = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      const W = img.width, H = img.height;
      if (canvasNoisy()) {
        if (typeof VideoFrame === 'undefined') throw new Error('no exact pixel reads in this browser');
        return { w: W, h: H, read: (x, y, w, h) => readFrame(img, x, y, w, h) };
      }
      const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      const px = g.getImageData(0, 0, W, H).data;
      return { w: W, h: H, read: async (x, y, w, h) => {
        const out = new Uint8ClampedArray(w * h * 4);
        for (let j = 0; j < h; j++) out.set(px.subarray(((y + j) * W + x) * 4, ((y + j) * W + x + w) * 4), j * w * 4);
        return out;
      } };
    })();
    p.catch(() => demTiles.delete(url));
    demTiles.set(url, p);
    if (demTiles.size > 6) demTiles.delete(demTiles.keys().next().value);
  }
  return demTiles.get(url);
}
async function heightAt(lng, lat, land) {   // metres; terrarium encoding: (R * 256 + G + B / 256) - 32768
  if (Math.abs(lat) > 85) return null;
  const z = land ? DEM.maxzoom : 7, n = 2 ** z, s = Math.sin(lat * Math.PI / 180);
  const xf = (lng + 180) / 360 * n, yf = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  const x = Math.floor(xf), y = Math.floor(yf);
  const t = await demTile((land ? DEM.tiles[0] : BATHY).replace('{z}', z).replace('{x}', x).replace('{y}', y));
  const x0 = Math.max(0, Math.min(t.w - 3, Math.floor((xf - x) * t.w) - 1)), y0 = Math.max(0, Math.min(t.h - 3, Math.floor((yf - y) * t.h) - 1));
  const px = await t.read(x0, y0, 3, 3), vals = [];
  for (let i = 0; i < 36; i += 4) vals.push(px[i] * 256 + px[i + 1] + px[i + 2] / 256 - 32768);
  const m = vals.sort((a, b) => a - b)[4];      // median of the 3x3 pixels around the spot
  return m > -11000 && m < 9000 ? m : null;     // outside that, the data or the read is wrong
}
function plainRow(color, k, v, sub = '') {
  return `<div class="row"><span class="k"><i style="background:${color}"></i>${esc(k)}</span><span class="v plain">${esc(v)}${sub ? `<small>${esc(sub)}</small>` : ''}</span></div>`;
}
function elevHTML() {
  const e = here?.elev;
  if (e == null || !Number.isFinite(e)) return '';
  const m = Math.round(e), fmt = x => Math.abs(x).toLocaleString('en-IN');
  if (!here.land) return m < -5 ? plainRow('#0c4a6e', 'Sea depth', `About ${fmt(m)} m`, 'Approximate, from a 1.8 km ocean depth grid (ETOPO1)') : '';
  return plainRow('#92400e', 'Height', `${fmt(m)} m ${m >= 0 ? 'above' : 'below'} sea level`, `About ${fmt(Math.round(m * 3.28084))} ft · from 30 m elevation data`);
}

// The chip under the search box: the place in the middle of the map, from the border tiles already on screen (nothing is
// downloaded for it), and which borders appear on zooming in. It keeps saying where you are when no name label is in view.
function hint() {
  if (!map) return;
  const z = map.getZoom(), lv = LAYERS.filter(l => l.kind === 'level' && visible.has(l.id)), names = {};
  const ids = lv.filter(l => z >= l.minzoom).flatMap(L => L.keys.map(k => 'f_' + k)).filter(id => map.getLayer(id));
  if (z >= 4) for (const f of map.queryRenderedFeatures(map.project(map.getCenter()), { layers: ids })) names[f.sourceLayer] ||= f.properties.name;
  const chain = lv.map(l => names[l.id]).filter((n, i, all) => n && n !== all[i - 1]).slice(z >= 6 ? -3 : -2);
  const next = lv.find(l => z < l.minzoom), more = next && z < 9 ? `zoom in for ${next.label.toLowerCase()} borders` : '';
  const h = $('#hint');
  h.textContent = [chain.join(' › '), more].filter(Boolean).join(' · ');
  h.hidden = !h.textContent;
  h.setAttribute('aria-label', `Middle of the map: ${h.textContent}. Press for details.`);
}
// a pin on the tapped spot, and the map nudged when a card would cover it
let pin = null;
function setPin(ll) {
  if (pin) { pin.remove(); pin = null; }
  if (map && ll) pin = new maplibregl.Marker({ color: '#dc2626' }).setLngLat(ll).addTo(map);
}
function freeArea() {   // the part of the map no bar or card covers, in pixels
  const box = q => { const e = $(q); return e && !e.hidden ? e.getBoundingClientRect() : null; };
  const wide = isWide(), sheet = box('#sheet') || box('#panel'), bar = box('#dirBar') || box('#measureBar') || box('#yearBar') || box('#top');
  const a = { left: 16, top: (bar?.bottom || 60) + 14, right: innerWidth - 66, bottom: innerHeight - 20 };
  if (wide) { a.left = Math.max(sheet?.right || 0, box('#tabs')?.right || 0) + 20; a.top = sheet ? 20 : a.top; } else a.bottom = (sheet?.top ?? box('#tabs').top) - 14;
  return a;
}
const isWide = () => getComputedStyle($('#tabs')).flexDirection === 'column';   // tabs down the side (style.css decides), not along the bottom
function revealSpot(ll) {
  if (!map) return;
  const a = freeArea(), p = map.project(ll);
  if (a.right - a.left < 80 || a.bottom - a.top < 60) return;   // hardly any map in view: leave it
  const dx = p.x < a.left ? p.x - a.left - 30 : p.x > a.right ? p.x - a.right + 30 : 0;
  const dy = p.y - 40 < a.top ? p.y - 60 - a.top : p.y > a.bottom ? p.y - (a.top + a.bottom) / 2 - 15 : 0;
  if (dx || dy) map.panBy([dx, dy], { duration: 350 });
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
  await Promise.all(LAYERS.filter(L => L.lookup !== 'nearest').flatMap(L => L.keys.map(async key => {   // points (postal) are matched by distance
    try {
      const p = PM[key];
      const h = HEAD[key] || (HEAD[key] = await p.getHeader());
      if (lng < h.minLon || lng > h.maxLon || lat < h.minLat || lat > h.maxLat) return;
      const t = MVT.tileAt(lng, lat, h.maxZoom);
      const r = await p.getZxy(t.z, t.x, t.y);
      if (!r || !r.data) return;
      const found = MVT.hits(r.data, L.id, t).sort((a, b) => (a.props.rank ?? 0) - (b.props.rank ?? 0));   // sea zones overlap: most specific first
      if (found.length && !hits[L.id]) hits[L.id] = { ...found[0], key, more: L.id === 'hood' ? found.slice(1).map(f => f.props.name) : undefined };   // a neighbourhood may lie in a bigger one
    } catch (e) { console.warn('lookup', key, e); }
  })));
  return hits;
}

async function showHere(ll, opts = {}) {
  if (dir.on) setDir(false);
  const my = ++sheetSeq;
  ll = { lng: ((ll.lng + 540) % 360) - 180, lat: ll.lat };
  $('#results').hidden = true; closePanel();
  openSheet('<div class="loading">Looking up this spot…</div>');
  setPin(ll);
  // road warnings and protected areas (OpenStreetMap tile under the spot), read alongside the borders
  const envP = surroundings(ll, map ? map.getZoom() : 16).catch(e => { console.warn('surroundings', e); return null; });
  const hits = await lookup(ll.lng, ll.lat);
  const post = hits.zip ? null : await nearestPostal(ll, hits.country?.props.iso2).catch(() => null);   // the USA has ZIP code areas
  if (post) hits.postal = { id: post.id, key: post.key, lng: post.lng, lat: post.lat, props: { ...post.props, km: post.d } };
  if (opts.mine && hits.country) store.set('country', { iso2: hits.country.props.iso2, name: hits.country.props.name });   // for SOS
  if (my !== sheetSeq) return;
  const top = LEVELS.find(id => hits[id]);
  const early = await within(envP, 300);   // usually ready by now: then a warning can lead the sheet without moving anything later
  if (my !== sheetSeq) return;
  here = { ll, hits, land: !!top, elev: undefined, poi: opts.poi || null, env: early || undefined, warnTop: !!early,
    title: opts.poi?.props.name || (top ? hits[top].props.name : hits.sea ? hits.sea.props.name : 'Unmapped area') };
  const z = map ? map.getZoom() : 99;
  const pick = LEVELS.find(id => hits[id] && visible.has(id) && z >= BY[id].minzoom - 0.5) || top || (hits.sea ? 'sea' : null);
  select(pick ? hits[pick].key : null, pick ? hits[pick].id : 0);
  if (!opts.keepView && map && map.getZoom() < 4) map.easeTo({ center: ll, zoom: 6 });
  renderHere();
  if (!(map && !opts.keepView && map.getZoom() < 4)) revealSpot(ll);
  if (views.has('history')) refreshHist();
  setHash({ at: `${ll.lat.toFixed(5)},${ll.lng.toFixed(5)}`, sel: null, n: null, poi: opts.poi ? `${opts.poi.layer}:${opts.poi.fid}` : null });
  if (!early) envP.then(v => {   // arrived late: added below the rows, so nothing the user may be tapping moves
    if (my !== sheetSeq || !v) return;
    here.env = v;
    const w = $('#warnBox'), pr = $('#parkRow');
    if (w) w.innerHTML = warnHTML();
    if (pr) pr.innerHTML = parkHTML();
  });
  const e = await heightAt(ll.lng, ll.lat, !!top).catch(() => null);   // land: Mapterhorn; sea: ocean depth grid
  if (my !== sheetSeq) return;
  here.elev = e;
  const row = $('#elevRow');
  if (row) row.innerHTML = elevHTML();
}

// rows shown for a spot: sea zones only when the spot is not on land (the zones' coastal edges are approximate)
const shownRows = h => ROWS.filter(id => h.hits[id] && !(id === 'sea' && h.land));

function chainText(id, p) {
  const parts = { village: [p.taluk, p.district, p.state], panchayat: [p.taluk, p.district, p.state], taluk: [p.district, p.state], district: [p.state, p.country], state: [p.country] }[id] || [];
  const words = { village: 'Village', panchayat: 'Gram panchayat', taluk: 'Taluk / tehsil', district: p.country ? 'District or county' : 'District', state: 'State', country: 'Country' };
  return [words[id] || BY[id]?.label, parts.filter(Boolean).join(', ')].filter(Boolean).join(' in ');
}

function rowHTML(id, h) {
  const L = BY[id], p = h.props, extra = [];
  if (id === 'village') {
    if (p.gp && !here?.hits.panchayat) extra.push(`Gram panchayat: ${p.gp}`);
    if (p.block) extra.push(`Block: ${p.block}`);
    if (p.alt) extra.push(`Survey of India name: ${p.alt}`);
  }
  if (id === 'ac' && p.pc) extra.push(`Lok Sabha: ${p.pc}`);
  if (id === 'pin' && p.office) extra.push(p.office);
  if (id === 'zip') extra.push('Area as drawn for the 2010 census; ZIP codes have changed in places since');
  if (id === 'postal') {
    extra.push([p.place, p.region].filter(Boolean).join(', '));
    extra.push(`Nearest postal code, about ${Math.max(1, Math.round(p.km))} km away`);
    if (['CA', 'NL', 'GB', 'IE', 'MT', 'CL', 'AR', 'BR', 'CN'].includes(p.cc)) extra.push('only the first part of the code');
  }
  if (id === 'ward' && p.city) extra.push(p.city);
  if (id === 'hood') extra.push([p.alt, [...new Set([...(h.more || []), p.city])].filter(x => x && x !== p.name).join(', ')].filter(Boolean).join(' · '));
  if (p.note) extra.push(p.note);
  return `<div class="row"><span class="k"><i style="background:${L.color}"></i>${esc({ sea: 'Sea zone', postal: 'Postal code', zip: 'ZIP code area', ward: 'City ward', hood: 'Neighbourhood', district: p.country ? 'District / county' : 'District' }[id] || L.label)}</span>
    <span class="v" data-show="${h.key}:${h.id}" role="button" tabindex="0">${esc(p.name)}${p.local ? ` <span class="loc">${esc(p.local)}</span>` : ''}${extra.some(Boolean) ? `<small>${esc(extra.filter(Boolean).join(' · '))}</small>` : ''}</span>
    ${L.export && !(id === 'district' && p.country) ? `<button class="dl" data-dl="${id}:${h.id}:kml" aria-label="Download ${esc(L.label)} boundary as KML">KML</button>` : ''}</div>`;
}

// official land-record (Record of Rights) portals: link out only. Arunachal Pradesh, Meghalaya, Mizoram and Nagaland have none.
const LAND = { andhrapradesh: ['Meebhoomi', 'meebhoomi.ap.gov.in'], assam: ['Dharitree', 'ilrms.assam.gov.in'], bihar: ['Bihar Bhumi', 'biharbhumi.bihar.gov.in'],
  chhattisgarh: ['Bhuiyan', 'bhuiyan.cg.nic.in'], goa: ['DSLR Goa', 'dslr.goa.gov.in'], gujarat: ['AnyRoR', 'anyror.gujarat.gov.in'], haryana: ['Jamabandi', 'jamabandi.nic.in'],
  himachalpradesh: ['HimBhoomi', 'himbhoomilmk.nic.in'], jharkhand: ['Jharbhoomi', 'jharbhoomi.jharkhand.gov.in'], karnataka: ['Bhoomi', 'landrecords.karnataka.gov.in'],
  kerala: ['ReLIS', 'revenue.kerala.gov.in'], madhyapradesh: ['MP Bhulekh', 'webgis2.mpbhulekh.gov.in'], maharashtra: ['Mahabhulekh', 'bhulekh.mahabhumi.gov.in'],
  manipur: ['Loucha Pathap', 'louchapathap.nic.in'], odisha: ['Bhulekh Odisha', 'bhulekh.ori.nic.in'], punjab: ['Jamabandi', 'jamabandi.punjab.gov.in'],
  rajasthan: ['Apna Khata', 'apnakhata.rajasthan.gov.in'], sikkim: ['ILRMS', 'ilrms.sikkim.gov.in'], tamilnadu: ['e-Services', 'eservices.tn.gov.in'],
  telangana: ['Bhu Bharati', 'bhubharati.telangana.gov.in'], tripura: ['e-Jami', 'jami.tripura.gov.in'], uttarpradesh: ['UP Bhulekh', 'upbhulekh.gov.in'],
  uttarakhand: ['Bhulekh', 'bhulekh.uk.gov.in'], westbengal: ['Banglarbhumi', 'banglarbhumi.gov.in'], andaman: ['Dweep Bhoomi', 'dweepbhoomi.andamannicobar.gov.in'],
  chandigarh: ['Jamabandi', 'revenue.chd.gov.in'], dadra: ['SUGAM', 'sugam.dddgov.in'], delhi: ['Bhu-lekh', 'dlrc.delhi.gov.in'],
  jammu: ['Revenue Department', 'jkrevenue.nic.in'], ladakh: ['Ladakh Land Records', 'landrecords.ladakh.gov.in'], puducherry: ['Nilamagal', 'nilamagal.py.gov.in'] };
function landRecords(state) {
  const n = norm(state);
  return LAND[n] || LAND[Object.keys(LAND).find(k => ['andaman', 'dadra', 'delhi', 'jammu'].includes(k) && n.includes(k))] || null;
}
function renderHere() {
  const { ll, hits } = here;
  const top = LEVELS.find(id => hits[id]);
  const inKA = /karnataka/i.test(hits.state?.props.name || '');
  const saved = isSaved(ll), land = isIndia(hits) ? landRecords(hits.state?.props.name) : null;
  const where = top ? chainText(top, hits[top].props)
    : hits.sea ? (hits.sea.props.country ? `Sea · ${hits.sea.props.country}` : 'International waters')
    : 'No boundary data for this spot';
  const sub = here.poi ? [poiKind(here.poi), [hits.district?.props.name, hits.state?.props.name || hits.country?.props.name].filter(Boolean).join(', ')].filter(Boolean).join(' · ') : where;
  openSheet(`
    <h2 class="sh-title">${esc(here.title)}${!here.poi && top && hits[top].props.local ? ` <span class="loc">${esc(hits[top].props.local)}</span>` : ''}</h2>
    <div class="sh-sub">${esc(sub)}</div>
    <div id="histBox">${histHTML()}</div>
    <div class="actions main"><button class="primary" data-act="dir">${ICON.go}Directions</button>
      <button data-act="save" aria-pressed="${saved}">${ICON.star}${saved ? 'Saved' : 'Save'}</button>
      <button data-act="share">${ICON.share}Share</button></div>
    ${here.warnTop ? warnHTML() : ''}
    <div class="rows">${here.poi ? poiHTML(here.poi) : ''}${shownRows(here).map(id => rowHTML(id, hits[id])).join('')}<div id="elevRow">${elevHTML()}</div><div id="parkRow">${parkHTML()}</div></div>
    <div id="warnBox">${here.warnTop ? '' : warnHTML()}</div>
    ${codesHTML(ll, isIndia(hits))}
    <h3 class="sh-h">More</h3>
    <div class="links">
      <a href="https://www.google.com/maps/search/?api=1&query=${ll.lat.toFixed(6)},${ll.lng.toFixed(6)}" target="_blank" rel="noopener">${ICON.pin}Google Maps</a>
      ${land ? `<a href="https://${land[1]}/" target="_blank" rel="noopener">${ICON.doc}Land records (${esc(land[0])})</a>` : ''}
      <a href="https://www.mapillary.com/app/?lat=${ll.lat.toFixed(6)}&lng=${ll.lng.toFixed(6)}&z=17" target="_blank" rel="noopener">${ICON.pin}Street photos (Mapillary)</a>
      <a href="${esc(issueURL())}" target="_blank" rel="noopener">${ICON.flag}Report a wrong border</a>
      <a href="https://www.openstreetmap.org/note/new#map=18/${ll.lat.toFixed(5)}/${ll.lng.toFixed(5)}" target="_blank" rel="noopener">${ICON.pin}Add a missing road or place</a>
    </div>
    ${inKA ? '<div class="note">Survey numbers and plot borders: use the Dishaank app (KSRSAC, Government of Karnataka).</div>' : ''}
    <div class="note">Tap a name to outline it. Borders are indicative, not for legal use.</div>`);
}

let lastRow = null;   // the search result in the sheet, for its Directions button
/* a single boundary, opened from search, a shared link or a row tap */
async function openFeature(id, fid, row, opts = {}) {
  if (dir.on) setDir(false);
  const my = ++sheetSeq;
  const L = BY[id], asked = row?.v ? `${id}--${row.v}` : opts.key, key = L.keys.includes(asked) ? asked : L.keys[0];   // older links don't name the part
  select(key, fid); setPin(null);
  lastRow = row ? { ...row, l: id } : null;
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
  if (!lastRow?.b && !lastRow?.c && bbox) lastRow = { n: name, l: id, p: parents, b: bbox };
  setHash({ sel: `${key}:${fid}`, n: name || null, at: null });
  openSheet(`
    <h2 class="sh-title">${esc(name)}</h2>
    <div class="sh-sub">${esc(L.label)}${parents ? ' in ' + esc(parents) : ''}</div>
    <div class="actions main">
      ${lastRow?.b || lastRow?.c || bbox ? `<button class="primary" data-act="dir-sel">${ICON.go}Directions</button>` : ''}
      <button data-act="share-sel">${ICON.share}Share</button>
      ${f ? `<button data-dl="${id}:${fid}:kml">${ICON.down}KML (Google Earth)</button><button data-dl="${id}:${fid}:geojson">${ICON.down}GeoJSON</button>` : ''}
    </div>
    <div class="note">Tap anywhere inside to see the village, taluk, constituency and more for that spot.</div>`);
}

function fitPad() {   // room for the bars, tabs and card around a place the map flies to
  const wide = isWide(), w = innerWidth, h = innerHeight;
  const p = wide ? { top: 76, left: Math.min($('#tabs').offsetWidth + 420, w * 0.62), right: 66, bottom: 30 }
    : { top: 76, left: 24, right: 64, bottom: Math.min(h * 0.5, 420) + 60 };
  if (p.top + p.bottom > h - 90) { p.bottom = Math.max(10, h - 90 - p.top); }
  if (p.left + p.right > w - 90) { p.left = Math.max(10, w - 90 - p.right); }
  return p;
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
const fileSafe = s => String(s).replace(/[^\p{L}\p{N} _-]+/gu, '').trim().replace(/\s+/g, '_') || 'map';
function saveBlob(blob, name) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast(`Downloaded ${name}`);
}
async function download(id, fid, fmt) {
  try {
    const f = await getJSON(`shapes/${id}/${fid}.json?v=${V}`);
    const blob = fmt === 'kml'
      ? new Blob([toKML(f, id)], { type: 'application/vnd.google-earth.kml+xml' })
      : new Blob([JSON.stringify({ type: 'FeatureCollection', features: [f] })], { type: 'application/geo+json' });
    saveBlob(blob, `${fileSafe(`${f.properties.name} ${BY[id].label}`)}.${fmt}`);
  } catch (e) { console.warn(e); toast('Download failed — try again'); }
}

/* ------------------------------------------------------------------ search */
const shards = new Map();
function shard(key) {
  if (!shards.has(key)) shards.set(key, fetch(`search/${encodeURIComponent(key)}.json?v=${SV}`)
    .then(r => (r.ok ? readJSON(r) : r.status === 404 ? [] : Promise.reject(new Error(r.status)))).catch(() => { shards.delete(key); return []; }));
  return shards.get(key);
}
// coordinates, Plus Codes (short ones near the map, or followed by a place: "XH9C+7R Bengaluru"), MGRS and DIGIPIN
async function codeSearch(text) {
  if (!window.GEO) return null;
  const t = (text || '').trim(), g = GEO.parse(t, viewCenter());
  if (g) return g;
  const m = t.match(/^([23456789CFGHJMPQRVWX]{4,6}\+[23456789CFGHJMPQRVWX]{2,7})[\s,]+(\S.{2,})$/i);
  if (!m) return null;
  const r = (await search(m[2]))?.find(x => !x.spot);
  const c = r && (r.c || (r.b && [(r.b[0] + r.b[2]) / 2, (r.b[1] + r.b[3]) / 2]));
  const p = c && GEO.parse(m[1], { lng: c[0], lat: c[1] });
  return p ? { ...p, code: `${m[1].toUpperCase()} ${m[2].trim()}` } : null;
}
const SPOT = { color: '#334155', label: 'Location' };
// Spelling-tolerant search: names that sound alike share a consonant skeleton. pipeline/search_index.py writes the index
// (web/search/~<first 3 letters of the skeleton>.json) and must make the same skeletons: Bangalore and Bengaluru are "bnglr".
function skeleton(s) {
  s = norm(s).replace(/ph/g, 'f').replace(/w/g, 'v').replace(/q/g, 'k').replace(/z/g, 'j')
    .replace(/([bcdfgjklmnpqrstvx])h+/g, '$1').replace(/(.)\1+/gu, '$1');
  const first = s ? String.fromCodePoint(s.codePointAt(0)) : '';
  return first + s.slice(first.length).replace(/[aeiouy]/g, '');
}
const LATIN = /^[\p{Script=Latin}\p{Nd}]/u;
const shardKey = n => [...n].slice(0, LATIN.test(n) ? 3 : 2).join('');   // n: a norm()ed name. Other scripts: 2 letters (as shard_key() in pipeline/*.py)
const head3 = s => [...s].slice(0, 3).join('');   // a shard key: the first 3 characters (as pipeline/*.py slice them)
const sounds = new Map();
function soundShard(key) {   // a missing file (no names with that start) is remembered as empty; a failed fetch is tried again
  if (!sounds.has(key)) sounds.set(key, fetch(`search/${encodeURIComponent('~' + key)}.json?v=${SV}`)
    .then(r => (r.ok ? readJSON(r) : r.status === 404 ? {} : Promise.reject(new Error(r.status)))).catch(() => { sounds.delete(key); return {}; }));
  return sounds.get(key);
}
async function soundAlike(q, filters, seen) {   // rows whose names sound like q: _sound 1 = the whole name, 2 = its start
  const sk = skeleton(q), n = [...sk].length;
  if (n < 3 || !LATIN.test(norm(q)) || [...norm(q)].length < 4 || /\d/.test(q)) return [];   // like the index: no short names, no codes
  const want = [];
  for (const [key, list] of Object.entries(await soundShard(head3(sk)))) {   // a whole name that sounds the same counts only
    for (const [s, i] of list) if (s.startsWith(sk)) want.push({ key, i, how: s === sk && n >= 4 ? 1 : 2, len: s.length });   // for 4+ letters: Hebbal ≠ Hubli
  }
  want.sort((a, b) => a.how - b.how || a.len - b.len);
  const top = want.slice(0, 80);
  const got = Object.fromEntries(await Promise.all([...new Set(top.map(w => w.key))].slice(0, 8).map(async k => [k, await shard(k)])));
  const out = [];
  for (const w of top) {
    const r = got[w.key]?.[w.i], id = r && `${r.l}:${r.f}:${r.v ?? ''}`;
    if (!r || !BY[r.l] || seen.has(id)) continue;
    if (filters.length) { r._p ||= norm(r.p); if (!filters.every(f => r._p.includes(f))) continue; }
    seen.add(id);
    out.push({ ...r, _sound: w.how });
  }
  return out;
}
async function search(text) {
  const spot = await codeSearch(text);
  if (spot) return [{ spot, l: '_spot', n: spot.code, p: `${spot.kind} · ${spot.lat.toFixed(5)}, ${spot.lng.toFixed(5)}` }];
  const [first, ...rest] = text.split(',');
  const nq = norm(first), filters = rest.map(norm).filter(Boolean);
  if ([...nq].length < (LATIN.test(nq) ? 3 : 2)) return null;
  const sk = skeleton(first);
  if ([...sk].length >= 3 && LATIN.test(nq) && !/\d/.test(first)) soundShard(head3(sk));   // start loading the sound-alike index alongside
  const rows = await shard(shardKey(nq));
  const order = Object.fromEntries([...LAYERS.map((l, i) => [l.id, i]), ...PLACES.map(l => [l.id, LAYERS.length])]);   // places: one group
  const ctr = viewCenter(), k = Math.cos(ctr.lat * Math.PI / 180);
  const far = r => {   // squared distance (degrees) from the middle of the map
    const c = r.c || (r.b && [(r.b[0] + r.b[2]) / 2, (r.b[1] + r.b[3]) / 2]);
    return c ? ((((c[0] - ctr.lng + 540) % 360) - 180) * k) ** 2 + (c[1] - ctr.lat) ** 2 : 1e9;
  };
  const out = [], seen = new Set();
  for (const r of rows) {
    if (!BY[r.l]) continue;
    r._n ||= norm(r.n);
    if (!r._n.startsWith(nq)) continue;
    if (filters.length) { r._p ||= norm(r.p); if (!filters.every(f => r._p.includes(f))) continue; }
    out.push(r); seen.add(`${r.l}:${r.f}:${r.v ?? ''}`);
  }
  // Ranking: how well the name matches plus how big the place is, so a district that sounds like the query (Tumkur:
  // Tumakuru) comes before a village that matches it exactly, and a code typed exactly (BLR, SBC) comes first.
  //   match: exact 0; starts with the query, or the whole name sounds the same 1.5; starts the way the query sounds 3
  //   level: district or bigger 0, taluk 1, other areas (constituencies, PIN areas, police limits, wards) 2, village, neighbourhood or place 3.5
  // For a station or airport, an exact alternate name counts as exact only if it is a code: an old name or a keyword such
  // as the city it serves ("Bengaluru" for HAL Airport) must not push the districts down.
  for (const r of await soundAlike(first, filters, seen).catch(() => [])) out.push(r);
  const place = r => BY[r.l]?.kind === 'place', code = r => r.d && place(r) && /^[A-Z0-9]{2,5}$/.test(r.n);
  const LEVEL = { country: 0, state: 0, district: 0, taluk: 1, panchayat: 3.5, village: 3.5, hood: 3.5 };
  const level = r => (place(r) ? 3.5 : r.l === 'district' && r.i ? 2.5 : LEVEL[r.l] ?? 2);   // districts outside India (i: 1): 48,000 of them must not bury India's places
  // other scripts: norm() drops vowel signs, so मूल and माली look the same; the name spelt as typed comes first
  const typed = first.trim().normalize('NFC'), vowels = r => (LATIN.test(nq) || r.n.normalize('NFC').startsWith(typed) ? 0 : 1);
  const match = r => (r._sound ? (r._sound === 1 ? 1.5 : 3) : r._n === nq && !(r.d && place(r) && !code(r)) ? 0 : 1.5);
  const score = r => (!r._sound && r._n === nq && code(r) ? -1 : match(r) + level(r) + 4 * vowels(r));
  out.sort((a, b) => score(a) - score(b) || !!a._sound - !!b._sound || order[a.l] - order[b.l] || (a.i ?? 0) - (b.i ?? 0)
    || a.n.length - b.n.length || far(a) - far(b) || a.n.localeCompare(b.n));
  return out.slice(0, 40);
}
function setupSearch() {
  const input = $('#q'), ul = $('#results');
  let list = [], cur = -1, timer, seq = 0;
  const cancel = () => { clearTimeout(timer); seq++; };
  const render = () => {
    if (!list.length) { ul.innerHTML = '<li class="empty">No matches. Try another spelling, or add a district after a comma: “Hosur, Krishnagiri”.</li>'; ul.hidden = false; return; }
    ul.innerHTML = list.map((r, i) => {
      const L = BY[r.l] || SPOT;
      return `<li role="option" data-i="${i}" aria-selected="${i === cur}">${esc(r.d ? `${r.n} (${r.d})` : r.n)}<span class="tag" style="background:${L.color}">${esc(L.label)}</span><small>${esc(r.p)}</small></li>`;
    }).join('');
    ul.hidden = false;
  };
  const pick = r => {
    cancel();
    ul.hidden = true; input.blur();
    input.value = r.d || r.n;
    $('#clearQ').hidden = false;
    if (r.spot) {   // a typed location: go there and show what's there
      const ll = { lng: r.spot.lng, lat: r.spot.lat };
      if (map) { const pad = fitPad(); map.flyTo({ center: ll, zoom: Math.max(map.getZoom(), 15), offset: [(pad.left - pad.right) / 2, (pad.top - pad.bottom) / 2], duration: 1200 }); }
      return showHere(ll, { keepView: true });
    }
    if (!visible.has(r.l)) setVisible(r.l, true);
    if (BY[r.l]?.kind === 'place') openPlace(r.l, r.f, { lng: r.c[0], lat: r.c[1] });
    else openFeature(r.l, r.f, r);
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

/* ------------------------------------------------------------------ get help: where am I, and whom to call */
// SOS must work while the app is still loading, offline (the service worker keeps this file and the numbers) and on a
// slow network: the call buttons show at once, and the location fills in as the GPS fix and the lookups arrive.
let emergency = null;   // Promise<{numbers, labels}>: Google libphonenumber's emergency numbers, made at deploy time
function emergencyNumbers() {
  return emergency ||= getJSON('emergency.json').then(j => ({ numbers: j.numbers || {}, labels: j.labels || {} }))
    .catch(() => { emergency = null; return { numbers: {}, labels: {} }; });
}
const within = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);   // null if it takes longer
const isIndia = hits => hits?.country?.props.iso2 === 'IN' || (!hits?.country && hits?.sea?.props.country === 'India');
function helpMessage(ll, acc, hits, env) {   // plain characters only, so an SMS stays in the cheap 160-character encoding
  const c = window.GEO ? GEO.codes(ll.lat, ll.lng) : { dec: `${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}` };
  const place = LEVELS.map(id => hits[id]?.props.name).filter(Boolean).join(', ');
  const at = `${ll.lat.toFixed(5)},${ll.lng.toFixed(5)}`;
  return ['I need help. I am here:', `${c.dec} (accuracy about ${Math.round(acc)} m)`, c.plus && `Plus Code: ${c.plus}`,
    isIndia(hits) && c.digipin && `DIGIPIN: ${c.digipin}`, place && `Place: ${place}`,
    hits.police && `Police station limits: ${hits.police.props.name}`,
    env?.parks?.length && `Inside: ${env.parks.map(p => p.name || parkKind(p.cls)).join(', ')}`,
    `Map: ${location.origin}${location.pathname}#map=16/${at.replace(',', '/')}&at=${at}`].filter(Boolean).join('\n');
}
let help = null, helpWatch = null, helpText = '';   // the open SOS sheet's state
function stopWatch() {
  if (helpWatch != null) navigator.geolocation.clearWatch(helpWatch);
  helpWatch = null;
}
function stopHelp() { stopWatch(); help = null; }
function setPart(id, html) {   // replace a part of the SOS sheet only when it changed, so a button never moves under a finger
  const el = $('#' + id);
  if (el && el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
}
function renderHelp() {
  if (!help || help.my !== sheetSeq) return;
  const { fix, err, hits, env, em } = help;
  const country = hits ? (hits.country ? { iso2: hits.country.props.iso2, name: hits.country.props.name } : null) : help.last;
  const list = (country && em?.numbers[country.iso2]) || [], labels = (country && em?.labels[country.iso2]) || {};
  setPart('sosWhere', list.length ? `Emergency numbers in ${esc(country.name)}${hits ? '' : ' (your last known location)'}`
    : em ? 'Emergency number: 112 works on mobile networks in many countries' : 'Loading the local emergency numbers…');
  setPart('sosCalls', (list.length ? list.slice(0, 5) : ['112']).map((n, i) => `<a class="call${i ? '' : ' main'}" href="tel:${esc(n)}">
    ${i ? '' : ICON.phone}<span>${i ? esc(n) : `Call ${esc(n)}`}${labels[n] ? `<small>${esc(labels[n])}</small>` : ''}</span></a>`).join(''));
  if (!fix) {
    setPart('sosLoc', err === 'denied'
      ? '<div class="warn"><b>Location access is off</b><small>Allow location for this site in your browser settings, then tap SOS again. You can still call.</small></div>'
      : err ? '<div class="warn"><b>No GPS fix yet</b><small>Move into the open if you can. This keeps trying while it is open.</small></div>'
      : '<div class="loading">Finding your location… allow location access if your phone asks.</div>');
    return;
  }
  const ll = { lng: fix.coords.longitude, lat: fix.coords.latitude };
  helpText = helpMessage(ll, fix.coords.accuracy, hits || {}, env);
  const placeNote = hits ? '' : help.slow ? ' · place not found yet (slow connection)' : ' · looking up the place…';
  setPart('sosLoc', `<h3 class="sh-h">Your location <span>accuracy about ${Math.round(fix.coords.accuracy)} m${placeNote}</span></h3>
    <pre class="msg">${esc(helpText)}</pre>
    <div class="actions">
      <a class="primary" href="sms:?&body=${encodeURIComponent(helpText)}">${ICON.msg}Send by SMS</a>
      <a href="https://wa.me/?text=${encodeURIComponent(helpText)}" target="_blank" rel="noopener">${ICON.msg}WhatsApp</a>
      <button data-act="help-share">${ICON.share}Share</button>
      <button data-act="help-copy">${ICON.copy}Copy</button>
    </div>`);
}
function helpSheet() {
  if (measuring) setMeasure(false);
  if (dir.on) setDir(false);
  setPin(null);
  closePanel(); $('#results').hidden = true; select(null); stopHelp();
  const my = ++sheetSeq;
  help = { my, fix: null, err: null, hits: null, env: null, em: null, last: store.get('country', null) };
  openSheet(`<h2 class="sh-title">Get help</h2><div class="sh-sub" id="sosWhere"></div><div class="sos-calls" id="sosCalls"></div><div id="sosLoc"></div>
    <div class="note">If you are lost, stay where you are and save battery: someone who stays put is found faster. A text message often gets through when a call can’t.</div>
    <div class="note">Numbers from Google’s libphonenumber data; check the local numbers when you travel.</div>`);
  renderHelp();
  emergencyNumbers().then(em => { if (help?.my === my) { help.em = em; renderHelp(); } });
  if (!navigator.geolocation) { help.err = 'unsupported'; return renderHelp(); }
  let looked = null, settle = null, lookups = 0;
  // no deadline before the first fix (the permission prompt may take a while); after it, 15 s to improve the accuracy
  setTimeout(() => { if (help?.my === my && !help.fix && !help.err) { help.err = 'slow'; renderHelp(); } }, 30000);
  const wid = helpWatch = navigator.geolocation.watchPosition(async p => {
    if (help?.my !== my) return navigator.geolocation.clearWatch(wid);   // a newer SOS sheet has its own watch
    if (sheetSeq !== my) return stopHelp();                              // this sheet was closed
    if (help.fix && p.coords.accuracy >= help.fix.coords.accuracy) return;
    help.fix = p; help.err = null;
    renderHelp();
    if (p.coords.accuracy <= 15) stopWatch();
    else settle ||= setTimeout(() => { if (help?.my === my) stopWatch(); }, 15000);
    if (map && !looked) map.flyTo({ center: [p.coords.longitude, p.coords.latitude], zoom: Math.max(map.getZoom(), 15), duration: 1000 });
    const ll = { lng: p.coords.longitude, lat: p.coords.latitude };
    if (looked && distKm(looked, ll) < 0.1) return;   // look the place up again only if the fix moved 100 m
    looked = ll;
    const n = ++lookups, current = () => help?.my === my && n === lookups;   // a slower, older lookup never overwrites a newer one
    setTimeout(() => { if (current() && !help.hits) { help.slow = true; renderHelp(); } }, 6000);
    lookup(ll.lng, ll.lat).then(hits => {
      if (!current()) return;
      help.hits = hits; help.slow = false;
      if (hits.country) store.set('country', { iso2: hits.country.props.iso2, name: hits.country.props.name });
      renderHelp();
    }).catch(() => {});
    surroundings(ll).then(env => { if (current() && env) { help.env = env; renderHelp(); } }).catch(() => {});
  }, e => {
    if (help?.my !== my) return navigator.geolocation.clearWatch(wid);
    if (sheetSeq !== my) return stopHelp();   // the sheet was closed: don't keep the GPS on
    if (e.code === 1) { stopWatch(); help.err = 'denied'; }
    else if (!help.fix) help.err = 'slow';   // timeouts: keep watching
    renderHelp();
  }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
}
async function shareText(text) {
  try { if (navigator.share) { await navigator.share({ text }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  copyText(text, 'Copied your location');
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
  const dots = mRoute && mPts.length > 1 ? [mPts[0], mPts[mPts.length - 1]] : mPts;   // a route from a file: its two ends
  const f = dots.map(c => ({ type: 'Feature', geometry: { type: 'Point', coordinates: c } }));
  if (mPts.length > 1) f.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: mPts } });
  if (mPts.length > 2 && !mRoute) f.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[...mPts, mPts[0]]] } });
  map.getSource('measure').setData({ type: 'FeatureCollection', features: f });
  let d = 0; for (let i = 1; i < mPts.length; i++) d += dist(mPts[i - 1], mPts[i]);
  $('#mDist').textContent = fmtDist(d);
  $('#mArea').textContent = mPts.length > 2 && !mRoute ? `Area ${fmtArea(area(mPts))}` : '';
}
function setMeasure(on) {
  if (on && dir.on) setDir(false);
  measuring = on;
  $('#measureBar').hidden = !on;
  if (on) { closeSheet(); closePanel(); if (views.has('history')) setView('history', false); toast('Tap the map to measure, or open a GPX or KML route'); }
  else { mPts = []; mRoute = false; mName = null; drawMeasure(); }
  if (map) map.getCanvas().style.cursor = on ? 'crosshair' : '';
  syncUI();
}

/* ------------------------------------------------------------------ trek planner */
// A route is the measure tool's points (tapped on the map) or a GPX / KML / GeoJSON file. The sheet gives its length,
// climb, elevation profile and walking time, the borders it crosses, the protected areas it enters and road warnings near it.
let route = null;   // the route in the sheet: {my, pts, name, samples, total, hs, x, y, at, ptHs}
function sampleRoute(pts, max, minStep) {   // points every `step` metres along the route (at most ~max), with the distance to each
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += dist(pts[i - 1], pts[i]);
  const step = Math.max(total / max, minStep), out = [{ c: pts[0], d: 0 }];
  let carried = 0, along = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], seg = dist(a, b);
    let t = step - carried;
    while (t <= seg) {
      const k = t / seg;
      out.push({ c: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], d: along + t });
      t += step;
    }
    carried = seg - (t - step);
    along += seg;
  }
  if (out[out.length - 1].d < total - 1) out.push({ c: pts[pts.length - 1], d: total });
  return { samples: out, total };
}
function climbOf(hs) {   // climb and descent, ignoring wobbles under 5 m (elevation data noise)
  let up = 0, down = 0, ref = hs.find(Number.isFinite);
  for (const h of hs) {
    if (!Number.isFinite(h)) continue;
    if (h - ref >= 5) { up += h - ref; ref = h; } else if (ref - h >= 5) { down += ref - h; ref = h; }
  }
  return { up, down };
}
// Naismith's rule: 5 km an hour, plus an hour for every 600 m climbed
function walkTime(m, up) {
  const h = m / 5000 + up / 600, hh = Math.floor(h), mm = Math.round((h - hh) * 60 / 5) * 5;
  return mm === 60 ? `${hh + 1} h` : hh ? `${hh} h${mm ? ` ${mm} min` : ''}` : `${Math.max(mm, 5)} min`;
}
async function pool(items, n, fn) {   // fn over items, n at a time (OpenFreeMap asks apps for at most 4 parallel requests)
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (next < items.length) await fn(items[next++]); }));
}
async function lookupMany(pts) {   // lookup() on the levels (country … village) for many points, reading each tile once
  const out = pts.map(() => ({})), cache = new Map();
  await Promise.all(LAYERS.filter(L => LEVELS.includes(L.id)).flatMap(L => L.keys.map(async key => {
    try {
      const p = PM[key], h = HEAD[key] || (HEAD[key] = await p.getHeader());
      for (let i = 0; i < pts.length; i++) {
        const [lng, lat] = pts[i];
        if (out[i][L.id] || lng < h.minLon || lng > h.maxLon || lat < h.minLat || lat > h.maxLat) continue;
        const t = MVT.tileAt(lng, lat, h.maxZoom), k = `${key}/${t.z}/${t.x}/${t.y}`;
        if (!cache.has(k)) cache.set(k, p.getZxy(t.z, t.x, t.y).then(r => (r?.data ? MVT.decode(r.data, L.id, 3) : null), () => null));
        const D = await cache.get(k), f = D && MVT.hitsIn(D, t)[0];
        if (f) out[i][L.id] = f;
      }
    } catch (e) { console.warn('lookupMany', key, e); }
  })));
  return out;
}
async function alongRoute(samples) {   // protected areas the route enters and road warnings near it (OpenFreeMap zoom 14)
  const tiles = new Map();
  for (const s of samples) {
    const t = MVT.tileAt(s.c[0], s.c[1], 14), k = `${t.x}/${t.y}`;
    if (!tiles.has(k)) tiles.set(k, []);
    tiles.get(k).push({ s, t });
  }
  let keys = [...tiles.keys()];
  const partial = keys.length > 40;   // a long route: an even spread of 40 tiles (each one is a download)
  if (partial) keys = Array.from({ length: 40 }, (_, j) => keys[Math.floor(j * keys.length / 40)]);
  const reach = Math.min(150, (samples[1]?.d ?? 40) / 2 + 30), parks = new Map(), warns = [];
  await pool(keys, 4, async k => {
    const list = tiles.get(k), buf = await omtTile(14, list[0].t.x, list[0].t.y).catch(() => null);
    if (!buf || !buf.length) return;
    const tileM = 40075016.686 * Math.cos(list[0].s.c[1] * Math.PI / 180) / 2 ** 14;
    const P = MVT.decode(buf, 'park', 3), W = MVT.decode(buf, 'transportation', 2, p => hazardOf(p)), near = reach / tileM * W.extent;
    for (const { s, t } of list) {
      for (const h of MVT.hitsIn(P, t)) {
        const name = h.props.name_en || h.props.name || h.props['name:latin'] || '', cls = String(h.props.class || ''), id = name || cls;
        if (!parks.has(id) || parks.get(id).d > s.d) parks.set(id, { name, cls, d: s.d });
      }
      for (const f of MVT.linesNear(W, t, near)) warns.push({ kind: hazardOf(f.props), d: s.d });
    }
  });
  const last = {}, hazards = warns.sort((a, b) => a.d - b.d).filter(w => {   // one warning per kind within 300 m of route
    if (w.d - (last[w.kind] ?? -1e9) < 300) return false;
    last[w.kind] = w.d; return true;
  });
  return { parks: [...parks.values()].sort((a, b) => a.d - b.d), hazards, partial };
}
const PW = 360, PH = 132, PP = { l: 44, r: 10, t: 10, b: 22 };   // profile drawing size and margins
function profileSVG(samples, hs) {
  const ok = hs.map((h, i) => [samples[i].d, h]).filter(([, h]) => Number.isFinite(h));
  if (ok.length < 2) return null;
  const lo = Math.min(...ok.map(p => p[1])), hi = Math.max(...ok.map(p => p[1]));
  const span = Math.max(hi - lo, 20), base = lo - (span - (hi - lo)) / 2, total = samples[samples.length - 1].d || 1;
  const x = d => PP.l + (PW - PP.l - PP.r) * d / total, y = h => PP.t + (PH - PP.t - PP.b) * (1 - (h - base) / span);
  const every = Math.ceil(ok.length / 400), top = ok.findIndex(p => p[1] === hi), low = ok.findIndex(p => p[1] === lo);   // ~400 points drawn
  const drawn = ok.filter((_, i) => i % every === 0 || i === ok.length - 1 || i === top || i === low);
  const line = drawn.map(([d, h], i) => `${i ? 'L' : 'M'}${x(d).toFixed(1)},${y(h).toFixed(1)}`).join('');
  const fill = `${line}L${x(ok[ok.length - 1][0]).toFixed(1)},${PH - PP.b}L${x(ok[0][0]).toFixed(1)},${PH - PP.b}Z`;
  const fmt = m => Math.round(m).toLocaleString('en-IN');
  return { x, y, svg: `<svg class="profile" viewBox="0 0 ${PW} ${PH}" tabindex="0" role="img"
    aria-label="Elevation profile, ${fmt(lo)} to ${fmt(hi)} metres over ${fmtDist(total)}. Use the arrow keys to move along it.">
    <path d="${fill}" fill="rgba(146,64,14,.16)"/><path d="${line}" fill="none" stroke="#92400e" stroke-width="2" stroke-linejoin="round"/>
    <line class="axis" x1="${PP.l}" x2="${PW - PP.r}" y1="${PH - PP.b}" y2="${PH - PP.b}"/>
    <text x="${PP.l - 5}" y="${y(hi) + 4}" text-anchor="end">${fmt(hi)} m</text><text x="${PP.l - 5}" y="${y(lo) + 1}" text-anchor="end">${fmt(lo)} m</text>
    <text x="${PP.l}" y="${PH - 6}">0</text><text x="${PW - PP.r}" y="${PH - 6}" text-anchor="end">${fmtDist(total)}</text>
    <g class="cur" style="display:none"><line y1="${PP.t}" y2="${PH - PP.b}"/><circle r="4.5"/></g></svg>` };
}
function setRouteAt(c) {   // the point on the map that matches the place on the profile
  const s = map?.getSource('route-at');
  if (s) s.setData({ type: 'FeatureCollection', features: c ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: c } }] : [] });
}
function routeCursor(i) {
  const s = route?.samples?.[i], svg = $('#sheet svg.profile');
  if (!s || !svg || !route.x) return;
  route.at = i;
  const h = route.hs[i], X = route.x(s.d).toFixed(1), g = svg.querySelector('.cur'), l = g.querySelector('line'), c = g.querySelector('circle');
  g.style.display = '';
  l.setAttribute('x1', X); l.setAttribute('x2', X);
  if (Number.isFinite(h)) { c.setAttribute('cx', X); c.setAttribute('cy', route.y(h).toFixed(1)); c.style.display = ''; } else c.style.display = 'none';
  const at = $('#profAt');
  if (at) at.textContent = `At ${fmtDist(s.d)}: ${Number.isFinite(h) ? `${Math.round(h).toLocaleString('en-IN')} m above sea level` : 'height not available'}`;
  setRouteAt(s.c);
}
function scrubProfile(e) {   // tap or drag on the profile (or hover with a mouse)
  const svg = e.target.closest?.('svg.profile');
  if (!svg || !route?.x) return;
  const r = svg.getBoundingClientRect(), S = route.samples;
  const d = Math.max(0, Math.min(1, ((e.clientX - r.left) / r.width * PW - PP.l) / (PW - PP.l - PP.r))) * route.total;
  let i = 0;
  while (i < S.length - 1 && S[i + 1].d <= d) i++;
  if (i < S.length - 1 && S[i + 1].d - d < d - S[i].d) i++;
  routeCursor(i);
}

// GPX (tracks, then routes, then waypoints), KML (the longest line; Google Earth's gx:Track too) or GeoJSON (the longest line)
function parseTrack(text) {
  const ok = (lng, lat) => (Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lng, lat] : null);
  const longest = lines => lines.filter(l => l.length > 1).sort((a, b) => b.length - a.length)[0] || [];
  if (/^\s*[{[]/.test(text)) {
    let j; try { j = JSON.parse(text); } catch { return []; }
    const lines = [], walk = g => {
      if (!g || typeof g !== 'object') return;
      if (g.type === 'FeatureCollection') (g.features || []).forEach(walk);
      else if (g.type === 'Feature') walk(g.geometry);
      else if (g.type === 'GeometryCollection') (g.geometries || []).forEach(walk);
      else if (g.type === 'LineString') lines.push(g.coordinates);
      else if (g.type === 'MultiLineString') lines.push(...g.coordinates);
    };
    walk(j);
    return longest(lines.map(l => (l || []).map(c => ok(+c[0], +c[1])).filter(Boolean)));
  }
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) return [];
  for (const tag of ['trkpt', 'rtept', 'wpt']) {
    const pts = [...doc.getElementsByTagNameNS('*', tag)].map(e => ok(+e.getAttribute('lon'), +e.getAttribute('lat'))).filter(Boolean);
    if (pts.length > 1) return pts;
  }
  const lines = [...doc.getElementsByTagNameNS('*', 'coordinates')].map(n => n.textContent.trim().split(/\s+/)
    .map(t => { const [a, b] = t.split(',').map(Number); return ok(a, b); }).filter(Boolean));
  lines.push([...doc.getElementsByTagNameNS('*', 'coord')].map(n => { const [a, b] = n.textContent.trim().split(/\s+/).map(Number); return ok(a, b); }).filter(Boolean));
  return longest(lines);
}
function simplify(pts, tolM = 2) {   // drop points within ~2 m of the line through their neighbours (Douglas-Peucker)
  if (pts.length <= 2) return pts;
  const keep = new Uint8Array(pts.length), stack = [[0, pts.length - 1]];
  keep[0] = keep[pts.length - 1] = 1;
  const off = (p, a, b) => {   // metres from p to segment ab (flat approximation, fine at this scale)
    const k = Math.cos(rad(p[1])) * 111320, m = 110540;
    const ax = (a[0] - p[0]) * k, ay = (a[1] - p[1]) * m, bx = (b[0] - p[0]) * k, by = (b[1] - p[1]) * m;
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
    return Math.hypot(ax + t * dx, ay + t * dy);
  };
  while (stack.length) {
    const [i, j] = stack.pop();
    let best = -1, at = -1;
    for (let k = i + 1; k < j; k++) { const d = off(pts[k], pts[i], pts[j]); if (d > best) { best = d; at = k; } }
    if (best > tolM) { keep[at] = 1; stack.push([i, at], [at, j]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function gpxOf(pts, hs, name) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Boundary Maps" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${esc(name)}</name><trkseg>
${pts.map((c, i) => `<trkpt lat="${c[1].toFixed(6)}" lon="${c[0].toFixed(6)}">${Number.isFinite(hs?.[i]) ? `<ele>${hs[i].toFixed(1)}</ele>` : ''}</trkpt>`).join('\n')}
</trkseg></trk></gpx>`;
}
function kmlLine(pts, name) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(name)}</name>
<Style id="r"><LineStyle><color>ff0e4092</color><width>4</width></LineStyle></Style>
<Placemark><name>${esc(name)}</name><styleUrl>#r</styleUrl><LineString><tessellate>1</tessellate><coordinates>${pts.map(c => `${c[0]},${c[1]}`).join(' ')}</coordinates></LineString></Placemark>
</Document></kml>`;
}
function exportRoute(fmt) {
  if (!route) return;
  if (fmt === 'kml') return saveBlob(new Blob([kmlLine(route.pts, route.name)], { type: 'application/vnd.google-earth.kml+xml' }), `${fileSafe(route.name)}.kml`);
  saveBlob(new Blob([gpxOf(route.pts, route.ptHs, route.name)], { type: 'application/gpx+xml' }), `${fileSafe(route.name)}.gpx`);
}
const ALONG = { country: 'Countries', state: 'States / provinces', district: 'Districts', taluk: 'Taluks / tehsils', panchayat: 'Gram panchayats', village: 'Villages' };
async function routeSheet(pts, name = 'Your route') {
  if (pts.length < 2) return toast('Add at least two points, or open a GPX or KML file');
  const my = ++sheetSeq, fmt = m => Math.round(m).toLocaleString('en-IN');
  closePanel(); select(null);
  const { samples, total } = sampleRoute(pts, 2000, 25);   // every 25 to 50 m (more on longer routes): climb and heights
  route = { my, pts: pts.slice(), name, samples, total, hs: [], x: null, y: null, at: null, ptHs: null };
  openSheet(`<h2 class="sh-title">${esc(name)}</h2><div class="sh-sub">${fmtDist(total)}</div><div class="loading" id="routeStatus">Working out heights along the route…</div>`);
  const hs = route.hs;
  for (let i = 0; i < samples.length; i++) {   // in order along the route, so each elevation tile is read once
    hs.push(await heightAt(samples[i].c[0], samples[i].c[1], true).catch(() => null));
    if (my !== sheetSeq) return;
    if (i % 100 === 99) { const st = $('#routeStatus'); if (st) st.textContent = `Working out heights along the route… ${Math.round(100 * i / samples.length)}%`; }
  }
  const known = hs.filter(Number.isFinite), { up, down } = climbOf(hs), prof = profileSVG(samples, hs);
  if (prof) { route.x = prof.x; route.y = prof.y; }
  openSheet(`${dir.on ? '<button class="back" data-act="dir-back">‹ Back to directions</button>' : ''}<h2 class="sh-title">${esc(name)}</h2>
    <div class="sh-sub">${fmtDist(total)}${known.length ? ` · ↑ ${fmt(up)} m climb · ↓ ${fmt(down)} m descent` : ''}</div>
    ${prof ? `${prof.svg}<div class="prof-at" id="profAt" aria-live="polite">Tap or drag on the profile to see that point on the map.</div>` : ''}
    <div class="rows">${known.length ? plainRow('#92400e', 'Highest point', `${fmt(Math.max(...known))} m`) + plainRow('#92400e', 'Lowest point', `${fmt(Math.min(...known))} m`) : ''}
      ${dir.on && dir.by !== 'foot' ? '' : plainRow('#0f766e', 'Walking time', `About ${walkTime(total, up)}`, 'Naismith’s rule: 5 km an hour, plus an hour for every 600 m climbed. Allow for breaks, terrain and weather.')}</div>
    ${known.length ? '' : '<div class="note">Heights are not available for this route.</div>'}
    <h3 class="sh-h">Along the way</h3><div class="rows" id="alongRows"><div class="loading">Finding the places this route passes through…</div></div>
    <div class="actions"><button data-act="route-gpx">${ICON.down}GPX</button><button data-act="route-kml">${ICON.down}KML (Google Earth)</button></div>
    <div class="note">Heights from 30 m elevation data. Check trail conditions, permits and the weather with local authorities before you go.</div>`);
  // heights at the route's own points, for the GPX file (in the background; a long track gets none)
  if (route.pts.length <= 3000) (async () => {
    const out = [];
    for (const c of route.pts) { out.push(await heightAt(c[0], c[1], true).catch(() => null)); if (route?.my !== my || sheetSeq !== my) return; }
    route.ptHs = out;
  })();
  const borders = sampleRoute(pts, 600, 100);   // borders every 100 m (further apart on routes over 60 km)
  const [hits, env] = await Promise.all([lookupMany(borders.samples.map(s => s.c)).catch(() => null), alongRoute(samples).catch(() => null)]);
  if (my !== sheetSeq) return;
  const rows = [];
  if (hits) {
    for (const id of [...LEVELS].reverse()) {
      const names = [];
      for (const h of hits) { const n = h[id]?.props.name; if (n && names[names.length - 1] !== n) names.push(n); }
      const list = [...new Set(names)];
      if (list.length) rows.push(plainRow(BY[id]?.color || '#334155', ALONG[id], list.slice(0, 12).join(' → ') + (list.length > 12 ? ` → … (${list.length} in all)` : '')));
    }
  }
  if (env?.parks.length) rows.push(plainRow('#16a34a', 'Protected areas', env.parks.map(p => `${p.name || parkKind(p.cls)} (at ${fmtDist(p.d)})`).join(', '),
    'Entry may need a permit: check with the park or forest authority before you go'));
  if (env?.hazards.length) rows.push(plainRow('#dc2626', 'Road warnings near the route', env.hazards.slice(0, 8).map(w => `${HAZARDS[w.kind][0]} at ${fmtDist(w.d)}`).join(' · '),
    'From OpenStreetMap: check on the ground'));
  if (env?.partial) rows.push('<div class="note">This is a long route: protected areas and road warnings were checked at points spread along it.</div>');
  const gap = borders.samples[1]?.d || 0;
  if (hits && gap > 300) rows.push(`<div class="note">Borders were checked every ${fmtDist(gap)} along this long route, so very small villages may be missing.</div>`);
  const box = $('#alongRows');
  if (box) box.innerHTML = rows.join('') || '<div class="note">No mapped borders along this route.</div>';
}
let mRoute = false, mName = null;   // the measure points came from a file: draw them as a route (no area), keep its name
async function openTrackFile(file) {
  if (!file) return;
  if (file.size > 30e6) return toast('That file is too large (over 30 MB)');
  let pts = parseTrack(await file.text());
  if (pts.length < 2) return toast('No route found in that file. GPX tracks or routes, KML lines and GeoJSON lines work.');
  pts = simplify(pts);
  if (pts.length > 5000) { const k = (pts.length - 1) / 4999; pts = Array.from({ length: 5000 }, (_, i) => pts[Math.round(i * k)]); }
  if (!measuring) setMeasure(true);
  mPts = pts; mRoute = true; mName = file.name.replace(/\.(gpx|kml|geojson|json)$/i, '') || 'Route';
  drawMeasure();
  if (map) { const b = bboxOf({ coordinates: mPts }); map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: fitPad(), maxZoom: 15, duration: 900 }); }
  routeSheet(mPts, mName);
}

/* ------------------------------------------------------------------ offline areas */
// Save the map of the area on screen for use without a connection. sw.js answers from these caches ("bm-area-<id>"):
// OpenStreetMap tiles (OpenFreeMap: at most 3,000 tiles and 50 MB a download, 4 requests at a time, as its terms ask),
// the byte ranges of our border files that the map and "what's here" read for the area, elevation tiles (heights,
// terrain), the search shards for the area's place names, and the style, fonts, icons, libraries and app data.
// An area belongs to one data build (?v= in the border file URLs), so after a new build it needs updating.
const AREA_LIMIT = { tiles: 3000, mb: 50 };
const LIBS = ['https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js', 'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css',
  'https://unpkg.com/pmtiles@3.2.1/dist/pmtiles.js', CONTOURS_JS, 'https://unpkg.com/@mapbox/mapbox-gl-rtl-text@0.3.0/dist/mapbox-gl-rtl-text.js'];
// label fonts: Latin, Greek, Cyrillic, Arabic, the Indian scripts, Thai and punctuation (256 characters a file)
const GLYPH_RANGES = ['0-255', '256-511', '512-767', '768-1023', '1024-1279', '1536-1791', '2304-2559', '2560-2815', '2816-3071', '3072-3327', '3328-3583', '3584-3839', '8192-8447'];
const rangeKey = (url, a, b) => `${url}${url.includes('?') ? '&' : '?'}bm-range=${a}-${b}`;     // as in sw.js
const omtKey = (z, x, y) => `https://tiles.openfreemap.org/bm-offline/${z}/${x}/${y}.pbf`;     // any tile version; as in sw.js
const fmtMB = b => `${(b / 1e6).toFixed(b < 1e7 ? 1 : 0)} MB`;
function tileRange(b, z) {   // [x0, x1, y0, y1]: the tiles covering bbox b = [w, s, e, n] at zoom z
  const a = MVT.tileAt(b[0], b[3], z), c = MVT.tileAt(b[2], b[1], z), n = 2 ** z - 1;
  return [Math.max(0, a.x), Math.min(n, c.x), Math.max(0, a.y), Math.min(n, c.y)];
}
function countTiles(b, z0, z1) {
  let n = 0;
  for (let z = z0; z <= z1; z++) { const [x0, x1, y0, y1] = tileRange(b, z); n += (x1 - x0 + 1) * (y1 - y0 + 1); }
  return n;
}
function tilesIn(b, z0, z1) {
  const out = [];
  for (let z = z0; z <= z1; z++) { const [x0, x1, y0, y1] = tileRange(b, z); for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push([z, x, y]); }
  return out;
}
class KeepSource {   // a PMTiles source that keeps every byte range it reads: the map reads the same ranges later
  constructor(url, cache, count) { this.src = new pmtiles.FetchSource(url); this.url = url; this.cache = cache; this.count = count; }
  getKey() { return this.url; }
  async getBytes(offset, length, signal, etag) {
    const r = await this.src.getBytes(offset, length, signal, etag);
    this.count(r.data.byteLength);
    await this.cache.put(rangeKey(this.url, offset, offset + length - 1), new Response(r.data.slice(0), { headers: { 'Content-Type': 'application/octet-stream' } }));
    return r;
  }
}
async function areaPlan(b) {   // b = [w, s, e, n]: the saved box (Update) or the map on screen
  if (!b) {
    const g = map.getBounds();
    b = [Math.max(-180, g.getWest()), Math.max(-85, g.getSouth()), Math.min(180, g.getEast()), Math.min(85, g.getNorth())];
  }
  if (b[0] >= b[2]) return { err: 'Move the map away from the date line to save this area.' };
  const omt = countTiles(b, 0, 14), borders = [];
  for (const L of [...LAYERS, ...PLACES]) for (const key of L.keys) {
    const h = HEAD[key] || (HEAD[key] = await PM[key].getHeader().catch(() => null));
    if (h && b[2] >= h.minLon && b[0] <= h.maxLon && b[3] >= h.minLat && b[1] <= h.maxLat) borders.push({ key, id: L.id, z0: h.minZoom, z1: h.maxZoom });
  }
  const nb = borders.reduce((s, x) => s + countTiles(b, x.z0, x.z1), 0), dem = countTiles(b, 6, DEM.maxzoom);
  const omtMB = countTiles(b, 0, 12) * 0.03 + countTiles(b, 13, 14) * 0.06;   // typical tile sizes (a city's are bigger:
  const mb = omtMB + nb * 0.006 + dem * 0.15 + 8;                             // the download stops at 50 MB of map tiles)
  if (omt > AREA_LIMIT.tiles || omtMB > AREA_LIMIT.mb) return { err: `This area needs ${omt.toLocaleString('en-IN')} map tiles; one download can have at most ${AREA_LIMIT.tiles.toLocaleString('en-IN')} (OpenFreeMap’s limit). Zoom in and try again.` };
  return { b, omt, borders, nb, dem, mb };
}
let saving = null, areaPlanNow = null;   // the download in progress ({ctl, done, total, bytes, failed}); the plan waiting for a yes
async function saveArea(plan, old) {
  if (saving) return;
  const ctl = new AbortController(), sig = ctl.signal, id = Date.now().toString(36), cacheName = 'bm-area-' + id;
  saving = { ctl, name: old?.name || 'this area', done: 0, total: plan.omt + plan.nb + plan.dem + 60, bytes: 0, omtBytes: 0, failed: 0 };   // set before any await: one save at a time
  renderAreas();
  try {
    if (!old) saving.name = await areaName(plan.b);
    const cache = await caches.open(cacheName);
    const persisted = await navigator.storage?.persist?.().catch(() => false);
    const tick = (n = 1) => { saving.done += n; renderAreas(true); };
    // fetch url and keep it under key. Not there (404) is fine; a network error, 429 or 5xx is tried once more, then counted
    const keep = async (url, key = url, type, omt) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        const r = await fetch(url, { signal: sig }).catch(e => { if (sig.aborted) throw e; return null; });
        if (r && (r.ok || (r.status >= 400 && r.status < 500 && r.status !== 429))) {
          if (!r.ok || r.status === 204) return null;
          const buf = await r.arrayBuffer();
          saving.bytes += buf.byteLength;
          if (omt && (saving.omtBytes += buf.byteLength) > AREA_LIMIT.mb * 1e6) throw new Error('too big');
          await cache.put(key, new Response(buf, { headers: { 'Content-Type': type || r.headers.get('Content-Type') || 'application/octet-stream' } }));
          return buf;
        }
        if (attempt === 0) await new Promise(ok => setTimeout(ok, 1500));
      }
      saving.failed++;
      return null;
    };
    // the libraries (kept where sw.js keeps them), app data, the base map style, its icons and fonts
    caches.open('bm-lib-v1').then(c => Promise.all(LIBS.map(u => c.match(u).then(hit => hit || c.add(u)).catch(() => {}))));
    for (const u of ['build.json', 'layers.json', 'emergency.json', STREETS, OMT.url]) await keep(new URL(u, location.href).href);
    const st = await getJSON(STREETS).catch(() => null), fonts = new Set(['Noto Sans Regular']);
    for (const l of st?.layers || []) { const f = l.layout?.['text-font']; if (Array.isArray(f) && f.every(x => typeof x === 'string')) fonts.add(f.join(',')); }
    const extra = [];
    if (typeof st?.sprite === 'string') for (const x of ['.json', '.png', '@2x.json', '@2x.png']) extra.push(st.sprite + x);
    for (const tpl of new Set([st?.glyphs, GLYPHS].filter(Boolean))) for (const f of fonts) for (const r of GLYPH_RANGES) extra.push(tpl.replace('{fontstack}', f).replace('{range}', r));
    await pool(extra, 4, u => keep(new URL(u, location.href).href));
    tick(60);
    // OpenStreetMap tiles, zoom 0 to 14 (at most 50 MB: a city's tiles are big)
    await pool(tilesIn(plan.b, 0, 14), 4, async ([z, x, y]) => { if (!sig.aborted) { await keep(await omtURL(z, x, y), omtKey(z, x, y), 'application/x-protobuf', true); tick(); } });
    // every border file's header, also of those outside the area: without it the map can't finish starting offline
    const near = new Set(plan.borders.map(B => B.key));
    await pool([...LAYERS, ...PLACES].flatMap(L => L.keys).filter(k => !near.has(k)), 6, k =>
      new pmtiles.PMTiles(new KeepSource(PM[k].source.getKey(), cache, n => { saving.bytes += n; })).getHeader().catch(() => { saving.failed++; }));
    // borders: the byte ranges the map reads, and the place names in the area (for search)
    const names = new Set();
    for (const B of plan.borders) {
      const pm = new pmtiles.PMTiles(new KeepSource(PM[B.key].source.getKey(), cache, n => { saving.bytes += n; }));
      await pool(tilesIn(plan.b, B.z0, B.z1), 6, async ([z, x, y]) => {
        if (sig.aborted) return;
        let r = null;
        for (let attempt = 0; attempt < 2 && r === null; attempt++) r = await pm.getZxy(z, x, y, sig).then(t => t || undefined, () => null);
        if (r === null) saving.failed++;
        if (r?.data && z === B.z1 && BY[B.id]?.kind !== 'place') for (const f of MVT.decode(r.data, B.id, 3).feats) for (const n of [f.props.name, f.props.local, f.props.alt]) if (n) names.add(String(n));   // also as searched in the local script
        tick();
      });
    }
    // heights and terrain
    const demURL = ([z, x, y]) => DEM.tiles[0].replace('{z}', z).replace('{x}', x).replace('{y}', y);
    await pool(tilesIn(plan.b, 6, DEM.maxzoom), 4, async t => { if (!sig.aborted) { await keep(demURL(t), demURL(t), 'image/webp'); tick(); } });
    await pool(tilesIn(plan.b, 7, 7), 2, ([z, x, y]) => keep(BATHY.replace('{z}', z).replace('{x}', x).replace('{y}', y), undefined, 'image/png'));
    // search: the shards that hold the area's place names as typed, up to 10 MB (a shard holds every name in the
    // country that starts with the same three letters, so common ones are big)
    let spent = 0;
    await pool([...new Set([...names].map(n => shardKey(norm(n))).filter(k => [...k].length >= 2))], 6, async k => {
      if (spent < 10e6 && !sig.aborted) spent += (await keep(new URL(`search/${encodeURIComponent(k)}.json?v=${SV}`, location.href).href))?.byteLength || 0;
    });
    if (sig.aborted) throw new DOMException('stopped', 'AbortError');
    const list = store.get('areas', []).filter(a => a.id !== old?.id);
    list.push({ id, name: saving.name, bbox: plan.b, built: BUILD.built || '', saved: Date.now(), bytes: saving.bytes, missing: saving.failed });
    store.set('areas', list);
    if (old) await caches.delete('bm-area-' + old.id);
    toast(saving.failed ? `Saved ${saving.name}, but ${saving.failed} parts couldn’t be downloaded: try Update later`
      : `Saved ${saving.name} for offline use (${fmtMB(saving.bytes)})`);
    if (persisted === false && IOS && !STANDALONE) areaPlanNow = { err: 'On iPhone and iPad, add this app to your Home Screen (Share, then Add to Home Screen): Safari may otherwise remove saved areas after 7 days without use.' };
  } catch (e) {
    await caches.delete(cacheName);
    if (e?.message === 'too big') areaPlanNow = { err: 'This area has too much map detail for one download (over 50 MB of map tiles). Zoom in and save a smaller area.' };
    else if (e?.name !== 'AbortError') { console.warn(e); toast('Saving the area failed: check the connection and try again'); }
  } finally {
    saving = null;
    renderAreas();
  }
}
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const STANDALONE = navigator.standalone === true || matchMedia?.('(display-mode: standalone)').matches;
async function cleanAreas() {   // caches of saves that never finished (a closed tab), or of deleted areas; and areas the browser removed
  if (!('caches' in window)) return;
  const list = store.get('areas', []), keep = new Set(list.map(a => 'bm-area-' + a.id)), names = await caches.keys().catch(() => []);
  for (const n of names) if (n.startsWith('bm-area-') && !keep.has(n) && Date.now() - parseInt(n.slice(8), 36) > 6 * 3600e3) await caches.delete(n);   // a save may still run in another tab
  const have = new Set(names), gone = list.filter(a => !have.has('bm-area-' + a.id));
  if (gone.length) store.set('areas', list.map(a => (gone.includes(a) ? { ...a, gone: true } : a)));
}
async function areaName(b) {   // the taluk, district, state or country in the middle of the area
  const h = await lookup((b[0] + b[2]) / 2, (b[1] + b[3]) / 2).catch(() => ({}));
  const n = ['taluk', 'district', 'state', 'country'].map(id => h[id]?.props.name).find(Boolean);
  return n || `Area at ${((b[1] + b[3]) / 2).toFixed(3)}, ${((b[0] + b[2]) / 2).toFixed(3)}`;
}
function areasHTML() {
  if (!map || !('caches' in window)) return '';
  const list = store.get('areas', []);
  const why = a => (a.gone ? 'the browser removed it: save it again'
    : a.built !== (BUILD.built || '') ? 'the map data has been updated since: update it to use it offline'
      : a.missing ? `${a.missing} parts are missing: update it` : '');
  let status;
  if (saving) status = `<div class="area-progress"><progress max="${saving.total}" value="${saving.done}"></progress>
    <span>Saving ${esc(saving.name)}… ${Math.min(99, Math.round(100 * saving.done / saving.total))}% · ${fmtMB(saving.bytes)}</span><button data-area="stop">Stop</button></div>`;
  else if (areaPlanNow?.err) status = `<p class="hint">${esc(areaPlanNow.err)}</p><button data-area="plan">Save this area</button>`;
  else if (areaPlanNow) status = `<p class="hint">About ${fmtMB(areaPlanNow.mb * 1e6)}: ${areaPlanNow.omt.toLocaleString('en-IN')} map tiles, the borders, heights and search for the places in it.</p>
    <button class="primary" data-area="save">Save</button> <button data-area="cancel">Cancel</button>`;
  else status = '<button data-area="plan">Save this area</button>';
  return `<h3>Offline</h3><p class="hint">Save the area on screen to use without a connection: borders and “what’s here”, heights, roads, and search for its places.${IOS && !STANDALONE ? ' On iPhone and iPad, add the app to your Home Screen first, so Safari keeps saved areas.' : ''}</p>
    <div id="areaStatus">${status}</div>
    ${list.length ? `<ul class="areas">${list.map(a => `<li><b>${esc(a.name)}</b><small>${fmtMB(a.bytes)} · saved ${new Date(a.saved).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}${why(a) ? ` · ${why(a)}` : ''}</small>
      <span class="acts"><button data-area-show="${esc(a.id)}">Show</button>${why(a) ? `<button data-area-update="${esc(a.id)}">${a.gone ? 'Save again' : 'Update'}</button>` : ''}<button data-area-del="${esc(a.id)}">Delete</button></span></li>`).join('')}</ul>` : ''}`;
}
function renderAreas(progressOnly) {   // the Offline part of the Layers panel, if it is open
  const box = $('#areaBox');
  if (!box) return;
  const bar = progressOnly && box.querySelector('.area-progress');
  if (bar && saving) {
    bar.querySelector('progress').value = saving.done;
    bar.querySelector('span').textContent = `Saving ${saving.name}… ${Math.min(99, Math.round(100 * saving.done / saving.total))}% · ${fmtMB(saving.bytes)}`;
  } else box.innerHTML = areasHTML();
}
let areaBusy = false;   // a button's work is under way: a second tap waits
async function areaAction(el) {
  if (areaBusy) return;
  areaBusy = true;
  try {
    const list = store.get('areas', []), find = id => list.find(a => a.id === id);
    if (el.dataset.area === 'plan') { areaPlanNow = await areaPlan(); return renderAreas(); }
    if (el.dataset.area === 'cancel') { areaPlanNow = null; return renderAreas(); }
    if (el.dataset.area === 'stop') return saving?.ctl.abort();
    const save = el.dataset.area === 'save' && areaPlanNow && !areaPlanNow.err ? areaPlanNow : null;
    const upd = find(el.dataset.areaUpdate), show = find(el.dataset.areaShow), del = find(el.dataset.areaDel);
    if ((save || upd) && !saving) {
      const plan = save || await areaPlan(upd.bbox);
      areaPlanNow = null;
      if (plan.err) { areaPlanNow = plan; return renderAreas(); }
      const est = await navigator.storage?.estimate?.().catch(() => null);
      if (est && est.quota - est.usage < plan.mb * 1.3e6) { areaPlanNow = { err: 'There isn’t enough free storage for this area on this device. Zoom in to save a smaller area.' }; return renderAreas(); }
      saveArea(plan, upd);   // runs on; its progress shows here
    }
    if (show) { const b = show.bbox; map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 20, duration: 900 }); closePanel(); }
    if (del) { await caches.delete('bm-area-' + del.id); store.set('areas', list.filter(a => a !== del)); renderAreas(); }
  } finally { areaBusy = false; }
}

/* ------------------------------------------------------------------ borders in the past (OpenHistoricalMap) */
// OpenHistoricalMap gives each border a start and end as decimal years (start_decdate, end_decdate; missing = open).
// "Borders in 1956" shows those that existed on 31 December 1956.
function yearFilter(y) {
  const at = y + 0.999;
  return ['all', ['<=', ['to-number', ['coalesce', ['get', 'start_decdate'], -1e6]], at], ['>', ['to-number', ['coalesce', ['get', 'end_decdate'], 1e6]], at]];
}
const HIST_LEVEL = ['to-number', ['coalesce', ['get', 'admin_level'], 99]];
const HIST_NAMES = [[0, 0, 2], [4, 3, 4], [7, 5, 8]];   // label layers: [from zoom, admin levels from, to]
function histFilter(id) {
  if (id === 'v_hist_line') return ['all', yearFilter(year), ['<=', HIST_LEVEL, 8]];
  const [, a, b] = HIST_NAMES[+id.slice(-1)];
  return ['all', yearFilter(year), ['>=', HIST_LEVEL, a], ['<=', HIST_LEVEL, b]];
}
function historyLayers(sat) {
  const meta = { 'bm:view': 'history' }, lvl = HIST_LEVEL;
  return [
    { id: 'v_hist_line', type: 'line', source: 'ohm', 'source-layer': 'land_ohm_lines', metadata: meta, filter: histFilter('v_hist_line'),
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': sat ? '#e9d5ff' : '#7c3aed', 'line-opacity': 0.9,
        'line-width': ['interpolate', ['linear'], ['zoom'], 3, ['case', ['<=', lvl, 2], 1.6, ['<=', lvl, 4], 1, 0.5], 10, ['case', ['<=', lvl, 2], 3.2, ['<=', lvl, 4], 2.2, 1.2]] } },
    ...HIST_NAMES.map(([z], i) => ({ id: 'v_hist_name' + i, type: 'symbol', source: 'ohm', 'source-layer': 'land_ohm_centroids', minzoom: z, metadata: meta,
      filter: histFilter('v_hist_name' + i),
      layout: { 'text-field': ['coalesce', ['get', 'name_en'], ['get', 'name']], 'text-font': FONT, 'text-size': [14, 12.5, 11][i], 'text-max-width': 8, 'text-padding': 4 },
      paint: { 'text-color': sat ? '#f5f3ff' : '#5b21b6', 'text-halo-color': sat ? 'rgba(0,0,0,.8)' : 'rgba(255,255,255,.95)', 'text-halo-width': 1.6 } })),
  ];
}
function yearBar(on) {
  setTimeout(syncUI);   // after the view is switched
  $('#yearBar').hidden = !on;
  if (on) { syncYear(); setHash({ y: year }); } else setHash({ y: null });
}
function syncYear() { $('#yearIn').max = $('#yearRange').max = THIS_YEAR; $('#yearIn').value = year; $('#yearRange').value = year; }
let yearTimer = null;
function setYear(y) {
  y = Math.round(+y);
  if (!Number.isFinite(y) || y < 1) return syncYear();
  year = Math.min(THIS_YEAR, y);
  syncYear();
  if (map) for (const l of map.getStyle()?.layers || []) if (l.metadata?.['bm:view'] === 'history') map.setFilter(l.id, histFilter(l.id));
  if ($('#histBox')) refreshHist(250);   // the sheet follows (after a pause, while the slider moves)
  clearTimeout(yearTimer);   // the link and the stored year once the slider rests: Safari allows only so many history updates
  yearTimer = setTimeout(() => { store.set('year', year); if (views.has('history')) setHash({ y: year }); }, 400);
}
let ohmAdmin = null;   // Promise<tile URL template> of OpenHistoricalMap's boundary areas
async function histAt(ll, y) {   // the areas containing the spot on 31 December of year y, biggest first
  ohmAdmin ||= getJSON(OHM_ADMIN).then(j => j.tiles[0]).catch(e => { ohmAdmin = null; throw e; });
  const t = MVT.tileAt(ll.lng, ll.lat, 10), r = await fetch((await ohmAdmin).replace('{z}', 10).replace('{x}', t.x).replace('{y}', t.y));
  if (r.status === 404 || r.status === 204) return [];
  if (!r.ok) throw new Error(r.status);
  const b = await gunzip(new Uint8Array(await r.arrayBuffer()));
  const at = y + 0.999, seen = new Set();
  return MVT.hitsIn(MVT.decode(b, 'boundaries', 3), t).map(h => h.props)
    .filter(p => p.name && (p.start_decdate ?? -1e6) <= at && at < (p.end_decdate ?? 1e6))
    .sort((a, c) => (a.admin_level ?? 99) - (c.admin_level ?? 99))
    .filter(p => { const k = `${p.admin_level}|${p.name}`; if (seen.has(k)) return false; seen.add(k); return true; });
}
const LEVEL_WORDS = { 1: 'Empire or union', 2: 'Country', 3: 'Region', 4: 'State or province', 5: 'Division', 6: 'District', 7: 'Subdistrict', 8: 'Town or local area' };
function histHTML() {
  if (!views.has('history') || !here) return '';
  const h = here.hist, head = `<h3 class="sh-h">In ${year} <span>on 31 December · OpenHistoricalMap</span></h3>`;
  if (h === undefined) return `${head}<div class="loading">Looking up the borders of ${year}…</div>`;
  if (h === null) return `${head}<div class="note">OpenHistoricalMap couldn’t be reached. Try again later.</div>`;
  if (!h.length) return `${head}<div class="note">OpenHistoricalMap has no borders mapped here for ${year} yet.</div>`;
  const yr = d => (d == null ? '' : String(Math.floor(d)));
  return `${head}<div class="rows">${h.map(p => plainRow('#7c3aed', LEVEL_WORDS[p.admin_level] || 'Area',
    p.name_en && !String(p.name).toLowerCase().includes(String(p.name_en).toLowerCase()) ? `${p.name} (${p.name_en})` : p.name,   // "भारत / India" needs no "(India)"
    p.start_decdate != null || p.end_decdate != null ? `${yr(p.start_decdate) || 'before'} to ${yr(p.end_decdate) || 'now'}` : '')).join('')}</div>
    <div class="note">Borders of the past as mapped by OpenHistoricalMap volunteers: often incomplete. Today’s answer is below.</div>`;
}
let histSeq = 0, histTimer = null;
function refreshHist(delay = 0) {
  if (!here) return;
  const my = ++histSeq, ll = here.ll, y = year;
  here.hist = undefined;
  const box = $('#histBox');
  if (box) box.innerHTML = histHTML();
  clearTimeout(histTimer);
  histTimer = setTimeout(() => histAt(ll, y).catch(e => { console.warn('history', e); return null; }).then(h => {
    if (my !== histSeq || here?.ll !== ll) return;
    here.hist = h;
    const b = $('#histBox');
    if (b) b.innerHTML = histHTML();
  }), delay);
}

/* ------------------------------------------------------------------ panels */
function openPanel(html) { $('#results').hidden = true; $('#panelBody').innerHTML = html; $('#panel').hidden = false; syncUI(); }   // results sit above panels
function closePanel() { $('#panel').hidden = true; syncUI(); }
function openSheet(html) { setRouteAt(null); const s = $('#sheet'); if (s.hidden) sizeSheet(''); $('#sheetBody').innerHTML = html; s.hidden = false; }
function closeSheet() { setRouteAt(null); $('#sheet').hidden = true; setPin(null); }

/* the card on phones: drag its handle (or press it) for a small, half or full card; drag it down to close it */
function sizeSheet(size) { const s = $('#sheet'); s.style.height = ''; s.classList.toggle('tall', size === 'tall'); s.classList.toggle('peek', size === 'peek'); }
function setupSheet() {
  const s = $('#sheet'), g = $('#grip');
  let y0 = 0, h0 = 0, moved = false, on = false;
  g.addEventListener('pointerdown', e => { on = true; moved = false; y0 = e.clientY; h0 = s.offsetHeight; g.setPointerCapture(e.pointerId); });
  g.addEventListener('pointermove', e => {
    if (!on) return;
    if (Math.abs(e.clientY - y0) > 6) moved = true;
    if (moved) { s.classList.remove('peek'); s.classList.add('tall'); s.style.height = `${Math.max(60, h0 + y0 - e.clientY)}px`; }
  });
  const end = () => {
    if (!on) return;
    on = false;
    if (!moved) return;
    const h = s.offsetHeight, vh = innerHeight;
    if (h < 100 && !dir.on) $('#sheetClose').click(); else sizeSheet(h < vh * 0.28 ? 'peek' : h > vh * 0.6 ? 'tall' : '');
  };
  g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
  g.addEventListener('click', () => { if (!moved) sizeSheet(s.classList.contains('tall') ? '' : s.classList.contains('peek') ? '' : 'tall'); moved = false; });
}

/* tabs: always on screen. The current one follows what is open, however it was opened. */
function syncUI() {
  const title = $('#panel').hidden ? '' : $('#panel h2')?.textContent || '';
  const cur = title === 'Layers' ? 'layersBtn' : title === 'Saved places' ? 'savedBtn' : dir.on ? 'dirBtn' : measuring ? 'measureBtn' : 'exploreBtn';
  for (const t of document.querySelectorAll('.tab')) t.id === cur ? t.setAttribute('aria-current', 'page') : t.removeAttribute('aria-current');
  document.body.classList.toggle('dir', dir.on);
  document.body.classList.toggle('busy', dir.on || measuring || views.has('history'));   // a bar at the top replaces the place chip
}
// If the page itself is zoomed (pinched, or a browser that forces zoom on), the tabs and SOS stay at the edges of what is
// in view and keep their size. Pinching a card or bar doesn't zoom the page (touch-action in style.css): the map does that.
function pinTabs() {
  const v = window.visualViewport, tabs = $('#tabs'), fabs = $('#fabs');
  if (!v) return;
  if (v.scale < 1.02) { tabs.style.transform = fabs.style.transform = ''; return; }
  const k = 1 / v.scale, below = !isWide();
  tabs.style.transformOrigin = '0 0';
  tabs.style.transform = `translate(${v.offsetLeft}px,${below ? v.offsetTop + v.height - tabs.offsetHeight * k - tabs.offsetTop : v.offsetTop}px) scale(${k})`;
  fabs.style.transformOrigin = '100% 0';
  fabs.style.transform = `translate(${v.offsetLeft + v.width - 10 * k - (fabs.offsetLeft + fabs.offsetWidth)}px,${v.offsetTop + 10 * k - fabs.offsetTop}px) scale(${k})`;
}
function setupScreen() {
  // "Desktop site" on a phone lays the page out about 980 px wide and shrinks it: draw the controls bigger to make up for it
  const small = Math.min(screen.width, screen.height);
  const shrunk = () => document.documentElement.classList.toggle('shrunk', matchMedia('(pointer: coarse)').matches && small < 600 && innerWidth > (innerWidth < innerHeight ? small : Math.max(screen.width, screen.height)) * 1.5);
  shrunk(); addEventListener('resize', shrunk); addEventListener('orientationchange', shrunk);
  document.body.classList.toggle('big', !!store.get('big', false));
  if (window.visualViewport) { visualViewport.addEventListener('resize', pinTabs); visualViewport.addEventListener('scroll', pinTabs); }
  document.addEventListener('gesturestart', e => { if (!e.target.closest?.('#map')) e.preventDefault(); });   // Safari
  const tall = () => {   // cards stay below the bar at the top
    const bar = [...document.querySelectorAll('#dirBar,#measureBar,#yearBar')].find(b => !b.hidden);
    document.documentElement.style.setProperty('--bar', `${bar ? Math.round(bar.getBoundingClientRect().bottom) : 0}px`);
  };
  const ro = new ResizeObserver(tall);
  document.querySelectorAll('#dirBar,#measureBar,#yearBar').forEach(b => ro.observe(b));
}

/* ------------------------------------------------------------------ directions: from A to B by road */
// Routes come from FOSSGIS's public OSRM server (OpenStreetMap roads). Its rules: at most one request a second, no heavy
// use, credit with a "fix the map" link. So a route is asked for only when both ends are set, and answers are kept.
const ROUTER = 'https://routing.openstreetmap.de';
const BY_NAME = { car: 'Drive', bike: 'Cycle', foot: 'Walk' };
const dir = { on: false, by: 'car', from: null, to: null, routes: null, pick: 0, seq: 0, field: 'from', choose: null, marks: [], req: { from: 0, to: 0 } };   // an end: {name, ll, mine?, about?}
const dirCache = new Map();
let dirLast = 0;
const endInput = k => $(k === 'from' ? '#dFrom' : '#dTo');

function setDir(on, ends = {}) {
  if (on && measuring) setMeasure(false);
  if (on && views.has('history')) setView('history', false);
  const was = dir.on;
  dir.on = on; dir.choose = null; dir.req.from++; dir.req.to++;   // answers still on their way (GPS, searches) are for the old ends
  $('#dirBar').hidden = !on; $('#top').hidden = on; $('#dList').hidden = true;
  if (on) {
    closePanel(); $('#results').hidden = $('#notice').hidden = true;   // a notice would cover the To box
    if (!was) { sheetSeq++; closeSheet(); select(null); setHash({ at: null, sel: null, n: null, poi: null }); }
    Object.assign(dir, ends);
    dirChanged();
  } else {
    dir.seq++; Object.assign(dir, { from: null, to: null, routes: null });
    sheetSeq++; closeSheet(); drawDir();
    setHash({ from: null, to: null, fn: null, tn: null, by: null });
  }
  syncUI();
}
function showEnds() {   // names in the boxes, but never over what someone is typing
  for (const k of ['from', 'to']) if (document.activeElement !== endInput(k)) endInput(k).value = dir[k]?.name || '';
}
function dirHash() {
  const at = e => (e ? `${e.ll.lat.toFixed(5)},${e.ll.lng.toFixed(5)}` : null), nm = e => (e ? (e.mine ? 'Shared location' : e.name) : null);
  setHash({ from: at(dir.from), to: at(dir.to), fn: nm(dir.from), tn: nm(dir.to), by: dir.from || dir.to ? dir.by : null });
}
function dirChanged(move = true) {   // an end or the way of travel changed
  showEnds();
  for (const b of document.querySelectorAll('[data-by]')) b.setAttribute('aria-pressed', b.dataset.by === dir.by);
  dir.routes = null; dir.pick = 0;
  dirHash();
  drawDir();
  if (dir.from && dir.to) return findRoute();
  dir.seq++; sheetSeq++; closeSheet();
  const only = dir.from || dir.to;
  if (only && map && move) map.easeTo({ center: only.ll, zoom: Math.max(map.getZoom(), 9), duration: 600 });
}
function setEnd(k, end) {
  const other = k === 'from' ? 'to' : 'from', busy = document.activeElement === endInput(other);   // the other box is being filled in: leave it alone
  if (!end) return toast('That area is too large to travel to. Pick a town in it, or choose the spot on the map.');
  dir.req[k]++; dir[k] = end; dir.choose = null;
  endInput(k).blur();
  if (!busy) $('#dList').hidden = true;
  dirChanged(!busy);
  if (!dir[other] && !busy && matchMedia('(pointer: fine)').matches) endInput(other).focus();
}

// The point to travel to for a search result. A district or taluk is a large area: its main town (the place of the same
// name inside it) is meant, or, failing that, its middle, and then the sheet says so.
async function endFor(r) {
  if (r.spot) return { name: r.n, ll: { lng: r.spot.lng, lat: r.spot.lat } };
  const parent = String(r.p || '').split(',')[0].trim(), short = r.d || r.n;
  const name = parent && parent !== short ? `${short}, ${parent}` : short;
  const b = r.b, mid = r.c || [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  if (Math.abs(mid[0]) > 180 || Math.abs(mid[1]) > 90 || (b && b[2] - b[0] > 180)) return null;   // also a country on both sides of 180°: its "middle" is elsewhere
  if (r.c) return { name, ll: { lng: r.c[0], lat: r.c[1] } };
  if (['district', 'taluk'].includes(r.l) && !(r.l === 'district' && r.i)) {   // i: 1 = districts outside India
    const bare = n => norm(String(n).replace(/\(.*?\)|\*/g, '')), wants = [short, ...(r.o || [])].map(bare);   // o: older names (Mysore), which village lists still use
    const rows = (await Promise.all([...new Set(wants.map(shardKey))].map(k => shard(k).catch(() => [])))).flat();
    const inside = c => c && c[0] >= b[0] && c[0] <= b[2] && c[1] >= b[1] && c[1] <= b[3], off = c => (c[0] - mid[0]) ** 2 + (c[1] - mid[1]) ** 2;
    const rank = t => {   // a municipality of that name; one whose name starts with it (Gadag-Betigeri); else a plain village at its seat (Belagavi in Belagavi taluk, Belagavi district)
      const n = bare(t.n), same = wants.includes(n), town = /\((M Corp|M|MC|CMC|TMC|NPP|NP|TP|NN|NAC|CB|MB|CT)\b/i.test(t.n);
      return town && same ? 0 : town && wants.some(w => n.startsWith(w)) ? 1 : same && !/rural/i.test(t.n) && t.p.split(', ').slice(0, r.l === 'taluk' ? 1 : 2).every(x => wants.includes(bare(x))) ? 2 : 9;
    };
    const town = rows.filter(t => t.l === 'village' && inside(t.c) && rank(t) < 9).sort((x, y) => rank(x) - rank(y) || !!x.d - !!y.d || off(x.c) - off(y.c))[0]
      || rows.filter(t => t.l === 'rail' && inside(t.c) && wants.some(w => norm(t.n).startsWith(w))).sort((x, y) => (x.i ?? 9) - (y.i ?? 9) || off(x.c) - off(y.c))[0];
    if (town) return { name, ll: { lng: town.c[0], lat: town.c[1] } };
  }
  return { name, ll: { lng: mid[0], lat: mid[1] }, about: BY[r.l]?.label.toLowerCase().split(' / ')[0].replace(/ \(.*/, '') || 'area' };
}
function setupDir() {
  const ul = $('#dList');
  let list = [], cur = -1, timer, seq = 0;
  const other = () => (dir.field === 'from' ? 'to' : 'from');
  const start = () => [...(dir[other()]?.mine ? [] : [{ go: 'mine', n: 'My location', p: 'Uses GPS' }]), ...(map ? [{ go: 'map', n: 'Choose on the map', p: 'Tap the exact spot' }] : []),
    ...store.get('saved', []).slice(0, 4).map(s => ({ n: s.name, p: `Saved · ${s.sub || ''}`, end: { name: s.name, ll: { lng: s.lng, lat: s.lat } } }))];
  const render = () => {
    ul.innerHTML = list.length ? list.map((r, i) => `<li role="option" id="dOpt${i}" data-i="${i}" aria-selected="${i === cur}">${r.go ? ICON[r.go === 'mine' ? 'pin' : 'flag'] : ''}<span>${esc(r.d ? `${r.n} (${r.d})` : r.n)}${r.l ? `<span class="tag" style="background:${(BY[r.l] || SPOT).color}">${esc((BY[r.l] || SPOT).label)}</span>` : ''}<small>${esc(r.p || '')}</small></span></li>`).join('')
      : '<li class="empty">No matches. Try another spelling, or choose the spot on the map.</li>';
    ul.hidden = false;
    const box = endInput(dir.field);
    box.setAttribute('aria-expanded', 'true');
    cur < 0 ? box.removeAttribute('aria-activedescendant') : box.setAttribute('aria-activedescendant', `dOpt${cur}`);
    ul.children[cur]?.scrollIntoView({ block: 'nearest' });
  };
  const pick = async (r, k = dir.field) => {   // k: the box the result was searched for, which may no longer be the focused one
    const my = ++dir.req[k];
    clearTimeout(timer);
    if (r.go === 'mine') return dirMine(k);
    if (r.go === 'map') { dir.choose = k; ul.hidden = true; endInput(k).blur(); if (isPhone()) sizeSheet('peek'); return toast(`Tap the map where you want to ${k === 'from' ? 'start' : 'go'}`); }
    if (dir.field === k) { seq++; ul.hidden = true; }
    const end = r.end || await endFor(r);
    if (my === dir.req[k] && dir.on) setEnd(k, end);
  };
  const find = async (text, k, best) => {   // best: Enter was pressed, so take the first match even if the other box has the focus by now
    const my = ++seq, asked = dir.req[k], res = await search(text).catch(() => []);
    if (!dir.on || (best ? asked !== dir.req[k] : my !== seq)) return;
    if (best && my !== seq && !res?.length) return;
    if (res === null) { list = start(); cur = -1; return render(); }
    // things that can be a destination: not a constituency, police limit or sea zone; one row per place name and area
    const seen = new Set();
    const found = res.filter(r => !['sea', 'ac', 'pc', 'police', 'panchayat'].includes(r.l) && (r.spot || r.b || r.c) && !seen.has(`${r.n}|${r.p}|${r.l}`) && seen.add(`${r.n}|${r.p}|${r.l}`)).slice(0, 12);
    if (best && found.length) return pick(found[0], k);
    list = found; cur = -1;
    render();
  };
  for (const k of ['from', 'to']) {
    const input = endInput(k);
    input.addEventListener('focus', () => { clearTimeout(timer); seq++; dir.field = k; input.select(); list = start(); cur = -1; render(); });
    input.addEventListener('input', () => {
      dir.field = k; clearTimeout(timer); seq++; dir.req[k]++;
      if (!input.value) { dir[k] = null; dirChanged(false); list = start(); cur = -1; return render(); }
      timer = setTimeout(() => find(input.value, k), 180);
    });
    input.addEventListener('blur', () => setTimeout(() => {   // a pressed row is handled first
      if (document.activeElement === input) return;
      input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant');
      if (dir[k] && dir.on) input.value = dir[k].name;   // half-typed text never stands for a place it isn't
      if (document.activeElement !== $('#dFrom') && document.activeElement !== $('#dTo')) ul.hidden = true;
    }, 200));
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!ul.hidden && list.length) { cur = Math.max(0, Math.min(list.length - 1, cur + (e.key === 'ArrowDown' ? 1 : -1))); render(); } e.preventDefault(); }
      else if (e.key === 'Enter') { e.preventDefault(); clearTimeout(timer); if (!ul.hidden && cur >= 0 && list[cur]) pick(list[cur]); else if (input.value && input.value !== dir[k]?.name) find(input.value, k, true); }
      else if (e.key === 'Escape') { ul.hidden = true; e.stopPropagation(); }
    });
  }
  ul.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') e.preventDefault(); });   // keep the box focused until the press is handled
  ul.addEventListener('click', e => { const li = e.target.closest('li[data-i]'); if (li) pick(list[+li.dataset.i]); });
  $('#dSwap').onclick = () => { document.activeElement?.blur(); dir.req.from++; dir.req.to++; [dir.from, dir.to] = [dir.to, dir.from]; ul.hidden = true; dirChanged(); };
  $('#dClose').onclick = () => setDir(false);
  $('#dirBar').addEventListener('click', e => { const b = e.target.closest('[data-by]'); if (b && dir.by !== b.dataset.by) { dir.by = b.dataset.by; dirChanged(); } });
}
const isPhone = () => !isWide();
function dirMine(k) {
  $('#dList').hidden = true; endInput(k).blur();
  if (!navigator.geolocation) return toast('This browser can’t give your location');
  toast('Finding your location…');
  const my = ++dir.req[k];   // typing or picking something else meanwhile wins
  navigator.geolocation.getCurrentPosition(p => { if (dir.on && my === dir.req[k]) setEnd(k, { name: 'My location', mine: true, ll: { lng: p.coords.longitude, lat: p.coords.latitude } }); },
    () => toast('Couldn’t get your location. Type a place, or choose it on the map.'), { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
}
// a tapped or dragged-to point: used at once, and named after the village or area it is in when that is known
async function setSpot(k, ll) {
  ll = { lng: ((ll.lng + 540) % 360) - 180, lat: ll.lat };
  const end = { name: `${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}`, ll };
  setEnd(k, end);
  const hits = await lookup(ll.lng, ll.lat).catch(() => ({})), top = ['village', 'hood', 'taluk', 'district', 'state'].find(id => hits[id]);
  if (!top || !dir.on || (dir.from !== end && dir.to !== end)) return;
  end.name = `Point in ${hits[top].props.name}`;
  showEnds(); dirHash();
  if (dir.routes && $('.d-sum')) renderDir();
}
function dirTap(e) {
  if (!dir.on) return;
  const k = dir.choose || (!dir.from ? 'from' : !dir.to ? 'to' : null);
  if (k) return setSpot(k, e.lngLat);
  // both ends are set: a tap on a grey line picks that route
  const i = map.queryRenderedFeatures([[e.point.x - 8, e.point.y - 8], [e.point.x + 8, e.point.y + 8]], { layers: ['dir_alt'] })[0]?.properties.i;
  if (i != null) return pickRoute(i);
  toast('Drag A or B to move it, or close Directions to look up a spot');
}

function polyline(str) {   // Google's encoded polyline format, 5 decimals: [[lng, lat], …]
  const out = []; let i = 0, lat = 0, lng = 0;
  const next = () => { let b, shift = 0, v = 0; do { b = str.charCodeAt(i++) - 63; v |= (b & 31) << shift; shift += 5; } while (b >= 32); return v & 1 ? ~(v >> 1) : v >> 1; };
  while (i < str.length) { lat += next(); lng += next(); out.push([lng / 1e5, lat / 1e5]); }
  return out;
}
async function findRoute() {
  const my = ++dir.seq, { from, to, by } = dir;
  const straight = dist([from.ll.lng, from.ll.lat], [to.ll.lng, to.ll.lat]);
  const head = `<h2 class="sh-title">${esc(from.name)} → ${esc(to.name)}</h2>`;
  const say = (what, more) => openSheet(`${head}<div class="warn"><b>${what}</b><small>${more}</small></div><div class="sh-sub">${fmtDist(straight)} in a straight line</div>
    <div class="actions main"><button data-act="dir-again">Try again</button></div>`);
  sheetSeq++;
  openSheet(`${head}<div class="loading">Finding the way by road…</div>`);
  if (straight < 15) return say('Both ends are the same place', 'Choose another start or destination.');
  const long = straight > 400e3, at = e => `${e.ll.lng.toFixed(5)},${e.ll.lat.toFixed(5)}`;   // turn lists of very long routes are huge
  const url = `${ROUTER}/routed-${by}/route/v1/driving/${at(from)};${at(to)}?geometries=polyline&overview=${long ? 'simplified' : 'full'}&steps=${!long}&alternatives=${!long}`;
  let j = dirCache.get(url);
  try {
    if (!j) {
      const wait = dirLast + 1100 - Date.now();
      if (wait > 0) await new Promise(r => setTimeout(r, wait));
      if (my !== dir.seq) return;
      dirLast = Date.now();
      const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 25000);
      const r = await fetch(url, { signal: stop.signal }).finally(() => clearTimeout(timer));
      j = await r.json().catch(() => null);
      if (!j || (!r.ok && j.code !== 'NoRoute' && j.code !== 'NoSegment')) throw new Error(`route ${r.status}`);
      if (dirCache.size > 20) dirCache.delete(dirCache.keys().next().value);
      dirCache.set(url, j);
    }
  } catch (e) {
    console.warn('route', e);
    if (my === dir.seq) say('Couldn’t get the route', navigator.onLine === false ? 'You are offline. Directions need a connection.' : 'The free route service didn’t answer. Wait a moment, then try again.');
    return;
  }
  if (my !== dir.seq) return;
  if (j.code !== 'Ok' || !j.routes?.length) return say('No road route found', 'There may be water, a closed border or an unmapped road between these two places.');
  dir.routes = j.routes.map(r => ({ km: r.distance, sec: r.duration, line: polyline(r.geometry), via: r.legs.map(l => l.summary).filter(Boolean).join(', '), steps: r.legs.flatMap(l => l.steps || []) }));
  dir.snap = j.waypoints.map(w => w.distance); dir.pick = 0; dir.straight = straight;
  renderDir(); drawDir(); fitRoute();
}
function pickRoute(i) { if (!dir.routes?.[i]) return; dir.pick = i; renderDir(); drawDir(); }
function fitRoute() {
  if (!map) return;
  const b = bboxOf({ coordinates: dir.routes.flatMap(r => r.line) }), a = freeArea();
  const pad = { top: a.top + 30, left: a.left + 14, right: innerWidth - a.right + 10, bottom: innerHeight - a.bottom + 14 };
  if (pad.top + pad.bottom > innerHeight - 60 || pad.left + pad.right > innerWidth - 60) Object.assign(pad, { top: 20, left: 20, right: 20, bottom: 20 });
  map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: pad, maxZoom: 16, duration: 800 });
}
function drawDir() {   // the lines, and A and B, which can be dragged
  const src = map?.getSource('dir');
  if (src) src.setData({ type: 'FeatureCollection', features: (dir.routes || []).map((r, i) => ({ type: 'Feature', properties: { i, on: i === dir.pick }, geometry: { type: 'LineString', coordinates: r.line } })) });
  dir.marks.forEach(m => m.remove()); dir.marks = [];
  if (!map || !dir.on) return;
  for (const [k, t] of [['from', 'A'], ['to', 'B']]) if (dir[k]) {
    const el = Object.assign(document.createElement('div'), { className: `mark ${t.toLowerCase()}`, textContent: t, title: 'Drag to move' });
    const m = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(dir[k].ll).addTo(map);
    el.addEventListener('click', e => e.stopPropagation());
    m.on('dragend', () => setSpot(k, m.getLngLat()));
    dir.marks.push(m);
  }
}
function fmtTime(sec) {
  const m = Math.max(1, Math.round(sec / 60)), h = Math.floor(m / 60);
  return h ? `${h} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
}
const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const TURN = { left: 'Turn left', right: 'Turn right', 'slight left': 'Bear left', 'slight right': 'Bear right', 'sharp left': 'Turn sharp left', 'sharp right': 'Turn sharp right', straight: 'Go straight', uturn: 'Make a U-turn' };
const ARROW = { left: '↰', right: '↱', 'slight left': '↖', 'slight right': '↗', 'sharp left': '↙', 'sharp right': '↘', straight: '↑', uturn: '↶' };
function stepsOf(steps, to) {   // OSRM's manoeuvres in words; ones that need no action are joined to the step before
  const out = [];
  for (const s of steps) {
    const { type, modifier: mod, exit, bearing_after: brg, location } = s.maneuver;
    const name = s.name === s.ref ? '' : s.name, road = [name, s.ref && (name ? `(${s.ref})` : s.ref)].filter(Boolean).join(' '), onto = road ? ` onto ${road}` : '';
    const last = out[out.length - 1];
    const boat = s.mode === 'ferry' && last?.mode !== 'ferry';
    const quiet = last && !boat && last.mode === s.mode && (type === 'exit roundabout' || type === 'exit rotary' || type === 'notification' || (['new name', 'continue'].includes(type) && (!mod || mod === 'straight') && (!road || road === last.road)));
    if (quiet) { last.m += s.distance; if (/^exit/.test(type) && road && !last.text.includes(' onto ')) last.text += onto; continue; }
    let text, arrow = ARROW[mod] || '↑';
    if (type === 'depart') { text = `Head ${COMPASS[Math.round(brg / 45) % 8]}${road ? ` on ${road}` : ''}`; arrow = '●'; }
    else if (boat) { text = `Take the ferry${road ? `: ${road}` : ''}`; arrow = '⛴'; }
    else if (type === 'arrive') { text = `Arrive at ${to}${mod === 'left' || mod === 'right' ? `, on the ${mod}` : ''}`; arrow = '◉'; }
    else if (/roundabout|rotary/.test(type) && exit) { text = `At the roundabout, take exit ${exit}${onto}`; arrow = '⟳'; }
    else if (type === 'merge') text = `Merge${/left|right/.test(mod) ? ` ${mod.replace(/^(slight|sharp) /, '')}` : ''}${onto}`;
    else if (type === 'fork') text = `At the fork, keep ${/left/.test(mod) ? 'left' : /right/.test(mod) ? 'right' : 'straight'}${onto}`;
    else if (type === 'on ramp') text = `Take the ramp${/left|right/.test(mod) ? ` on the ${/left/.test(mod) ? 'left' : 'right'}` : ''}${onto}`;
    else if (type === 'off ramp') text = `Take the exit${/left|right/.test(mod) ? ` on the ${/left/.test(mod) ? 'left' : 'right'}` : ''}${onto}`;
    else if (type === 'end of road') text = `At the end of the road, ${(TURN[mod] || 'Go on').toLowerCase()}${onto}`;
    else if (type === 'new name' || (type === 'continue' && mod === 'straight')) text = `Go on${road ? ` along ${road}` : ''}`;
    else text = `${TURN[mod] || 'Go on'}${onto}`;
    out.push({ text, arrow, m: s.distance, at: location, road, mode: s.mode });
  }
  return out;
}
function renderDir() {
  if (!dir.routes || !dir.from || !dir.to) return;
  const r = dir.routes[dir.pick], { from, to, by } = dir, steps = stepsOf(r.steps, to.name);
  const notes = [];
  [from, to].forEach((e, i) => {
    if (e.about) notes.push(`${esc(e.name)} is a ${esc(e.about)}: the route ${i ? 'ends' : 'starts'} near its middle. Drag ${i ? 'B' : 'A'} to the exact place.`);
    else if (dir.snap[i] > 300) notes.push(`The nearest mapped road is ${fmtDist(dir.snap[i])} from ${esc(e.name)}. The route ${i ? 'ends' : 'starts'} there.`);
  });
  const g = e => `${e.ll.lat.toFixed(6)},${e.ll.lng.toFixed(6)}`;
  openSheet(`<div class="d-sum"><b>${fmtTime(r.sec)}</b><span>${fmtDist(r.km)}</span></div>
    <div class="sh-sub">${BY_NAME[by]} from ${esc(from.name)} to ${esc(to.name)}${r.via ? ` via ${esc(r.via)}` : ''} · ${fmtDist(dir.straight)} in a straight line</div>
    ${notes.map(n => `<div class="warn">${n}</div>`).join('')}
    ${dir.routes.length > 1 ? `<div class="d-alts" role="group" aria-label="Routes">${dir.routes.map((x, i) => `<button data-route="${i}" aria-pressed="${i === dir.pick}"><b>${fmtTime(x.sec)}</b> ${fmtDist(x.km)}<small>${esc(x.via ? `via ${x.via}` : `Route ${i + 1}`)}</small></button>`).join('')}</div>` : ''}
    <div class="actions main"><a class="primary" href="https://www.google.com/maps/dir/?api=1&origin=${g(from)}&destination=${g(to)}&travelmode=${{ car: 'driving', bike: 'bicycling', foot: 'walking' }[by]}" target="_blank" rel="noopener">${ICON.go}Navigate in Google Maps</a>
      <button data-act="dir-along">${ICON.doc}Places on the way</button><button data-act="share-dir">${ICON.share}Share</button></div>
    ${steps.length ? `<h3 class="sh-h">Turn by turn</h3><ol class="steps">${steps.map(s => `<li><button data-at="${s.at.join(',')}"><i aria-hidden="true">${s.arrow}</i><span>${esc(s.text)}</span>${s.m > 0 ? `<small>${fmtDist(s.m)}</small>` : ''}</button></li>`).join('')}</ol>`
      : '<div class="note">Turn-by-turn steps are shown for places up to 400 km apart.</div>'}
    <div class="note">${by === 'car' ? 'Time without traffic; Indian roads often take longer. ' : ''}Check for closed roads before you go. Routes: OSRM server by FOSSGIS, © OpenStreetMap contributors · <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">Fix the map</a></div>`);
}

function setVisible(id, on) {
  on ? visible.add(id) : visible.delete(id);
  store.set('visible', [...visible]);
  if (map) for (const l of map.getStyle()?.layers || []) {   // in the past, only the outline of a picked border shows
    if (BY[id].keys.includes(l.metadata?.['bm:key'])) map.setLayoutProperty(l.id, 'visibility', on && (l.id.startsWith('h_') || !views.has('history')) ? 'visible' : 'none');
  }
  hint();
}
function layersPanel() {
  const item = L => `<label><input type="checkbox" data-layer="${L.id}" ${visible.has(L.id) ? 'checked' : ''}>
    <span class="sw ${L.dash ? 'dash' : ''}" style="border-color:${L.color}"></span>${esc(L.label)}<span class="mz">from zoom ${Math.ceil(L.minzoom)}</span></label>`;
  const radio = (v, t) => `<label><input type="radio" name="base" value="${v}" ${base === v ? 'checked' : ''}>${t}</label>`;
  openPanel(`<h2>Layers</h2>
    <h3>Borders</h3>${LAYERS.filter(l => l.kind === 'level').map(item).join('')}
    <h3>Overlays</h3>${LAYERS.filter(l => l.kind === 'overlay').map(item).join('') || '<p>None built yet.</p>'}
    <h3>Map views</h3>${VIEWS.map(v => `<label><input type="checkbox" data-view="${v.id}" ${views.has(v.id) ? 'checked' : ''}>${esc(v.label)}</label>`).join('')}
    <h3>Base map</h3>${radio('streets', 'Streets (OpenStreetMap)')}${radio('satellite', 'Satellite (Sentinel-2, 2016)')}${radio('none', 'Borders only')}
    <div id="areaBox">${areasHTML()}</div>`);
  cleanAreas().then(() => renderAreas()).catch(() => {});
}
function aboutPanel() {
  const src = [...new Set([...LAYERS, ...PLACES].map(l => l.attribution))].map(a => `<li>${esc(a)}</li>`).join('');
  const counts = BUILD.counts || {};
  const n = id => (counts[id] ? Number(counts[id]).toLocaleString('en-IN') : null);
  openPanel(`<h2>Boundary Maps</h2>
    <label><input type="checkbox" data-big ${store.get('big', false) ? 'checked' : ''}>Larger text</label>
    <p>Borders that change as you zoom: country, state, district, taluk, gram panchayat and village. Overlays add assembly and Lok Sabha constituencies, PIN code areas, police station limits, wards of 23 Indian cities, US ZIP code areas and sea borders. Tap anywhere, on land or at sea, to see every jurisdiction for that spot and its height above sea level.</p>
    <p>Map views (Layers button) show every road with highway numbers, railways and stations worldwide, airports worldwide, rivers and lakes, and terrain with contour lines and 3D. Tap a station or airport for its details. Outside India, the sheet shows the nearest postal code.</p>
    <p>Anywhere in the world, the sheet warns about roads and bridges under construction, fords and closed roads nearby, says when a spot is inside a national park or other protected area, and gives the spot's Plus Code, UTM and MGRS grid references (and DIGIPIN in India). Search accepts any of these, or coordinates, and copes with other spellings and old names (Tumkur, Bangalore, Belgaum). <b>Trek planner</b>: with the measure tool, tap out a route or open a GPX, KML or GeoJSON file, then Profile shows its climb, an elevation profile, walking time, the villages, taluks and districts it passes through, protected areas and road warnings along it, and saves it as GPX or KML. <b>Borders in the past</b> (Layers): pick a year to see the borders of the time from OpenHistoricalMap, and tap to see what a spot belonged to then. <b>Offline</b> (Layers): save the area on screen to use its borders, roads, heights and search without a connection. <b>SOS</b> finds you by GPS and shows the local emergency numbers, with a message about where you are to send by SMS or WhatsApp.</p>
    <p><b>Directions</b>: type a start and a destination (or choose them on the map) for the distance by road, the time and each turn, by car, cycle or on foot.</p>
    <p>Roads, railways and places come from OpenStreetMap, which volunteers keep up to date. If a road is missing, use “Add a missing road or place” in the sheet: it leaves a note on OpenStreetMap at that spot for volunteer mappers. Once someone maps it, it appears here after the next map update.</p>
    <p>${[['village', 'villages'], ['taluk', 'taluks / tehsils'], ['district', 'districts'], ['ac', 'assembly constituencies'], ['pin', 'PIN code areas']].filter(([id]) => n(id)).map(([id, t]) => `<b>${n(id)}</b> ${t}`).join(' · ')}</p>
    <h3>Data sources</h3><ul>${src}<li>Base map, roads, railways and water © OpenStreetMap contributors, OpenFreeMap</li>
      <li>Heights and terrain: Mapterhorn (Copernicus GLO-30 DEM © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA); contour lines drawn with maplibre-contour</li>
      <li>Sea depth: Mapzen terrain tiles on AWS Open Data (ETOPO1, NOAA)</li>
      <li>Road warnings and protected areas: OpenStreetMap contributors, via OpenFreeMap</li>
      <li>Directions: OSRM route server run by FOSSGIS e.V., © OpenStreetMap contributors</li>
      <li>Emergency numbers: Google libphonenumber (Apache 2.0)</li>
      <li>Borders in the past: OpenHistoricalMap contributors (public domain, CC0)</li>
      <li>Location codes: Plus Codes (Open Location Code, Apache 2.0); DIGIPIN, India Post (Apache 2.0)</li></ul>
    <p>India's outline follows the Survey of India. Borders are indicative and must not be used for legal purposes. Data updated ${esc((BUILD.built || '').slice(0, 10) || '—')}.</p>
    <h3>Help improve it</h3>
    <p><a href="https://github.com/${REPO}" target="_blank" rel="noopener">Source code and data pipeline on GitHub</a> · <a href="https://github.com/${REPO}/issues/new" target="_blank" rel="noopener">Report a problem</a> · <a href="privacy.html">Privacy</a></p>`);
}
function savedPanel() {
  const list = store.get('saved', []);
  openPanel(`<h2>Saved places</h2>${list.length ? list.map((s, i) => `<label style="justify-content:space-between"><a href="#" data-go="${i}">${esc(s.name)}<br><small style="color:var(--muted)">${esc(s.sub || '')}</small></a><button class="icon" data-del="${i}" aria-label="Remove ${esc(s.name)}"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></label>`).join('')
    : '<p>Nothing saved yet. Tap a spot on the map, then <b>Save</b>.</p>'}<div class="actions">${list.length ? `<button data-saved="export">${ICON.down}Save to a file</button>` : ''}<button data-saved="import">${ICON.doc}Add from a file</button></div>
    <p class="note">Saved on this device only. To move them to another phone or computer, save them to a file here and add that file there.</p>`);
}
function exportSaved() {   // GeoJSON, so other map apps can read it too
  const features = store.get('saved', []).map(s => ({ type: 'Feature', properties: { name: s.name, sub: s.sub || '', t: s.t }, geometry: { type: 'Point', coordinates: [s.lng, s.lat] } }));
  saveBlob(new Blob([JSON.stringify({ type: 'FeatureCollection', features })], { type: 'application/geo+json' }), 'boundary-maps-saved-places.geojson');
}
async function importSaved(file) {
  if (!file) return;
  let fs = [];
  try { fs = JSON.parse(await file.text()).features || []; } catch { /* not JSON */ }
  const list = store.get('saved', []), before = list.length;
  for (const f of Array.isArray(fs) ? fs : []) {
    const [lng, lat] = f?.geometry?.type === 'Point' ? f.geometry.coordinates : [];
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    if (list.some(s => Math.abs(s.lat - lat) < 1e-5 && Math.abs(s.lng - lng) < 1e-5)) continue;
    list.push({ name: String(f.properties?.name || 'Saved place').slice(0, 120), sub: String(f.properties?.sub || '').slice(0, 200), lat, lng, t: +f.properties?.t || Date.now() });
  }
  store.set('saved', list.slice(0, 200));
  const n = Math.min(list.length, 200) - before;
  toast(n > 0 ? `Added ${n} place${n === 1 ? '' : 's'}` : fs.length ? 'Those places are saved already' : 'No places found in that file');
  savedPanel();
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
function viewCenter() {   // the middle of the map, also without WebGL (from the link), else India
  if (map) { const c = map.getCenter().wrap(); return { lng: c.lng, lat: c.lat }; }
  const [, lat, lng] = (hashParams().map || '').split('/').map(Number);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lng, lat } : { lng: 78.9, lat: 21.1 };
}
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
  const lines = shownRows(here).map(id => `- ${BY[id].label}: ${hits[id].props.name}`).join('\n');
  const body = `**Where:** ${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}\n**Link:** ${location.href}\n\n**What the map shows here:**\n${lines}\n\n**What is wrong, and what should it be?**\n\n`;
  return `https://github.com/${REPO}/issues/new?title=${encodeURIComponent(`Wrong border near ${here.title}`)}&body=${encodeURIComponent(body)}`;
}

/* ------------------------------------------------------------------ misc UI */
let toastTimer;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2600); }
function notice(msg) { const n = $('#notice'); n.textContent = msg; n.hidden = false; n.title = 'Tap to dismiss'; n.onclick = () => { n.hidden = true; }; }

// a shared link opened in a tab that already shows the app only changes the hash: follow it
// (the app's own hash updates use history.replaceState, which doesn't fire hashchange)
function openFromHash(q, jump = false) {
  if (q.from || q.to) {   // a shared route
    const end = (v, n) => { const [lat, lng] = (v || '').split(',').map(Number); return v && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { name: n || `${lat.toFixed(5)}, ${lng.toFixed(5)}`, ll: { lng, lat } } : null; };
    dir.by = BY_NAME[q.by] ? q.by : 'car';
    return setDir(true, { from: end(q.from, q.fn), to: end(q.to, q.tn) });
  }
  if (dir.on) setDir(false);
  if (q.at) {
    const [lat, lng] = q.at.split(',').map(Number);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const mz = (q.map || '').split('/');
    if (jump && map && mz.length >= 3) map.jumpTo({ zoom: +mz[0], center: [+mz[2], +mz[1]] });
    const [pl, pf] = (q.poi || '').split(':');
    if (BY[pl]?.kind === 'place' && +pf) openPlace(pl, +pf, { lng, lat }, { keepView: true });
    else showHere({ lng, lat }, { keepView: true });
  } else if (q.sel) {
    const [key, fid] = q.sel.split(':'), id = key.split('--')[0];
    if (BY[id] && +fid) openFeature(id, +fid, q.n ? { n: q.n } : null, { keepView: !jump, key });
  }
}
function followHash() {
  const q = hashParams(), y = Math.round(+q.y);
  if (y >= 1 && y <= THIS_YEAR) { if (!views.has('history')) setView('history', true); if (y !== year) setYear(y); }
  else if (views.has('history')) setView('history', false);
  openFromHash(q, true);
}
addEventListener('hashchange', followHash);

function bindEarly() {
  $('#helpBtn').onclick = () => helpSheet();
  $('#sheetClose').onclick = () => { if (dir.on) return setDir(false); sheetSeq++; stopHelp(); closeSheet(); select(null); setHash({ at: null, sel: null, n: null }); };
  setupScreen(); setupSheet();
  $('#sheet').addEventListener('click', e => {
    const show = e.target.closest('[data-show]'), dl = e.target.closest('[data-dl]'), act = e.target.closest('[data-act]'), cp = e.target.closest('[data-copy]');
    if (cp) return copyText(cp.dataset.copy);
    const rt = e.target.closest('[data-route]'), at = e.target.closest('[data-at]');
    if (rt) return pickRoute(+rt.dataset.route);
    if (at && map) { const c = at.dataset.at.split(',').map(Number); if (isPhone()) sizeSheet(''); setRouteAt(c); map.easeTo({ center: c, zoom: Math.max(map.getZoom(), 15), duration: 600 }); setTimeout(() => revealSpot({ lng: c[0], lat: c[1] }), 650); return; }
    if (show) {
      const [key, fid] = show.dataset.show.split(':'), id = key.split('--')[0];
      select(key, +fid);
      if (!map) return;
      const go = () => { if (here) map.easeTo({ center: here.ll, zoom: Math.max(map.getZoom(), Math.min(BY[id].minzoom + 2.5, 14)) }); };
      if (BY[id].export && key !== 'district--world') getJSON(`shapes/${id}/${fid}.json?v=${V}`).then(f => { const b = bboxOf(f.geometry); map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: fitPad(), maxZoom: 13 }); }).catch(go);
      else if (id === 'postal' && here?.hits.postal) map.easeTo({ center: [here.hits.postal.lng ?? here.ll.lng, here.hits.postal.lat ?? here.ll.lat], zoom: Math.max(map.getZoom(), 13) });
      else go();
      if (!visible.has(id)) setVisible(id, true);
    }
    if (dl) { const [id, fid, fmt] = dl.dataset.dl.split(':'); download(id, +fid, fmt); }
    if (act) {
      const a = act.dataset.act;
      if (a === 'share') share(here?.title || 'Boundary Maps');
      if (a === 'share-sel') share($('#sheet .sh-title')?.textContent || 'Boundary Maps');
      if (a === 'save') toggleSave();
      if (a === 'help-share') shareText(helpText);
      if (a === 'help-copy') copyText(helpText, 'Copied your location');
      if (a === 'dir') setDir(true, { to: { name: here.title, ll: here.ll }, from: null });
      if (a === 'dir-sel' && lastRow) endFor(lastRow).then(to => setDir(true, { to, from: null }));
      if (a === 'dir-again' && dir.from && dir.to) findRoute();
      if (a === 'dir-back') renderDir();
      if (a === 'dir-along' && dir.routes) { const r = dir.routes[dir.pick]; routeSheet(simplify(r.line, 5), `${dir.from.name} to ${dir.to.name}`); }
      if (a === 'share-dir') share(`${dir.from.name} to ${dir.to.name}`);
      if (a === 'route-gpx') exportRoute('gpx');
      if (a === 'route-kml') exportRoute('kml');
    }
  });
  $('#sheet').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('[data-show]')) e.target.click(); });
}
function bindUI() {
  setupSearch(); setupDir();
  $('#exploreBtn').onclick = () => {   // back to the plain map; pressed there, it closes the card
    const plain = $('#panel').hidden && !dir.on && !measuring;
    closePanel();
    if (measuring) setMeasure(false);
    if (dir.on) setDir(false);
    if (plain) $('#sheetClose').click();
  };
  $('#dirBtn').onclick = () => {
    if (dir.on && $('#panel').hidden) return setDir(false);
    if (dir.on) return closePanel();
    const picked = !$('#sheet').hidden && $('#sheetBody [data-act="dir-sel"]');   // a place from search
    if (picked) return picked.click();
    setDir(true, { from: null, to: here && !$('#sheet').hidden && $('#sheetBody [data-act="dir"]') ? { name: here.title, ll: here.ll } : null });
    endInput('from').focus();
  };
  $('#zoomIn').onclick = () => map?.zoomIn(); $('#zoomOut').onclick = () => map?.zoomOut();
  $('#hint').onclick = () => { if (map) showHere(viewCenter(), { keepView: true }); };
  $('#menuBtn').onclick = () => ($('#panel').hidden || !$('#panel h2')?.textContent.includes('Boundary Maps') ? aboutPanel() : closePanel());
  $('#layersBtn').onclick = () => ($('#panel').hidden || !$('#panel h2')?.textContent.includes('Layers') ? layersPanel() : closePanel());
  $('#savedBtn').onclick = () => ($('#panel').hidden || !$('#panel h2')?.textContent.includes('Saved') ? savedPanel() : closePanel());
  $('#locateBtn').onclick = () => {
    if (dir.on && !dir.from) return dirMine('from');
    if (dir.on) return navigator.geolocation?.getCurrentPosition(p => map?.easeTo({ center: [p.coords.longitude, p.coords.latitude], zoom: Math.max(map.getZoom(), 13) }), () => toast('Couldn’t get your location'), { enableHighAccuracy: true, timeout: 15000 });   // shown on the map only: the route stays
    if (measuring) setMeasure(false);
    if (geo) return geo.trigger();
    navigator.geolocation.getCurrentPosition(p => showHere({ lng: p.coords.longitude, lat: p.coords.latitude }, { mine: true }),
      () => toast('Couldn’t get your location. Check that location access is allowed.'), { enableHighAccuracy: true, timeout: 15000 });
  };
  $('#measureBtn').onclick = () => setMeasure(!measuring);
  $('#mUndo').onclick = () => { mPts.pop(); drawMeasure(); };
  $('#mClear').onclick = () => { mPts = []; mRoute = false; mName = null; drawMeasure(); };
  $('#mProfile').onclick = () => routeSheet(mPts.slice(), mRoute ? mName : 'Your route');
  $('#sFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; importSaved(f); };
  $('#mOpen').onclick = () => $('#mFile').click();
  $('#mFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; openTrackFile(f).catch(err => { console.warn(err); toast('Could not read that file'); }); };
  $('#sheet').addEventListener('pointerdown', scrubProfile);
  $('#sheet').addEventListener('pointermove', e => { if (e.pointerType === 'mouse' || e.buttons) scrubProfile(e); });
  $('#sheet').addEventListener('keydown', e => {
    if (!e.target.matches?.('svg.profile') || !route?.x || !/^Arrow(Left|Right)$/.test(e.key)) return;
    e.preventDefault();
    const n = route.samples.length, step = Math.max(1, Math.round(n / 40));
    routeCursor(Math.max(0, Math.min(n - 1, (route.at ?? -1) + (e.key === 'ArrowRight' ? step : -step))));
  });
  $('#mDone').onclick = () => setMeasure(false);
  $('#yearIn').onchange = e => setYear(e.target.value);
  $('#yearRange').oninput = e => setYear(e.target.value);
  $('#yearPrev').onclick = () => setYear(year - 1);
  $('#yearNext').onclick = () => setYear(year + 1);
  $('#yearDone').onclick = async () => { await setView('history', false); if ($('#panel h2')?.textContent.includes('Layers') && !$('#panel').hidden) layersPanel(); };
  $('#panel').addEventListener('click', e => {
    if (e.target.closest('[data-close]')) return closePanel();
    const area = e.target.closest('[data-area],[data-area-show],[data-area-update],[data-area-del]');
    if (area) return areaAction(area).catch(err => { console.warn(err); toast('That didn’t work: try again'); });
    const sv = e.target.closest('[data-saved]')?.dataset.saved;
    if (sv === 'export') return exportSaved();
    if (sv === 'import') return $('#sFile').click();
    const go = e.target.closest('[data-go]'), del = e.target.closest('[data-del]');
    if (go) { e.preventDefault(); const s = store.get('saved', [])[+go.dataset.go]; closePanel(); map?.flyTo({ center: [s.lng, s.lat], zoom: Math.max(map.getZoom(), 13) }); showHere({ lng: s.lng, lat: s.lat }, { keepView: true }); }
    if (del) { const list = store.get('saved', []); list.splice(+del.dataset.del, 1); store.set('saved', list); savedPanel(); }
  });
  $('#panel').addEventListener('change', async e => {
    const t = e.target;
    if ('big' in t.dataset) { store.set('big', t.checked); document.body.classList.toggle('big', t.checked); }
    if (t.dataset.layer) setVisible(t.dataset.layer, t.checked);
    if (t.dataset.view) { await setView(t.dataset.view, t.checked); if (t.dataset.view === '3d' && !$('#panel').hidden) layersPanel(); }
    if (t.name === 'base' && map) { base = t.value; store.set('base', base); await restyle(); }
  });
  document.addEventListener('click', e => { if (e.target.closest('[data-about]')) { e.preventDefault(); aboutPanel(); } });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { closePanel(); if (measuring) setMeasure(false); } });
}

init().catch(e => { console.error(e); notice('Something went wrong while loading the map. Please reload.'); });
})();
