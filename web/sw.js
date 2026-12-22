// Service worker: makes the app installable and quick to reopen, and serves saved offline areas.
// App files: network first (fresh when online, cached copy when offline).
// Search shards and export shapes carry ?v=<version> in their URL, so they are cached per version in
// "bm-data-<kind>-<version>"; caches of older versions are deleted.
// Offline areas (app.js "offline areas") live in "bm-area-<id>": the byte ranges of the border files (.pmtiles) the map
// reads, OpenStreetMap tiles of any version, elevation tiles, and copies of the style, fonts, icons and data files.
// Those are answered from the area caches first; everything else goes to the network as before.
const SHELL_CACHE = 'bm-shell-v4';
const SHELL = ['./', 'index.html', 'app.js', 'mvt.js', 'geocodes.js', 'style.css', 'layers.json', 'manifest.json', 'icons/icon.svg'];
const LIB_CACHE = 'bm-lib-v1';   // versioned map libraries from unpkg (their URLs never change): kept for offline use
const OPTIONAL = ['emergency.json'];
const AREA = 'bm-area-';
const rangeKey = (url, a, b) => `${url}${url.includes('?') ? '&' : '?'}bm-range=${a}-${b}`;   // as in app.js
const omtKey = (z, x, y) => `https://tiles.openfreemap.org/bm-offline/${z}/${x}/${y}.pbf`;   // as in app.js   // made at deploy time: SOS should know the numbers offline, but a missing file mustn't stop the install
const currentData = {};   // kind (search, shapes) -> the cache in use

self.addEventListener('install', e => e.waitUntil(caches.open(SHELL_CACHE)
  .then(c => c.addAll(SHELL).then(() => Promise.all(OPTIONAL.map(u => c.add(u).catch(() => {})))))
  .then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => !k.startsWith('bm-data-') && !k.startsWith(AREA) && k !== SHELL_CACHE && k !== LIB_CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));

function dataCache(kind, version) {   // one cache per kind of file and version; older versions of that kind are deleted
  const name = `bm-data-${kind}-${version}`;
  if (currentData[kind] !== name) {
    currentData[kind] = name;
    caches.keys().then(ks => ks.filter(k => (k.startsWith(`bm-data-${kind}-`) || /^bm-data-[^a-z]/.test(k)) && k !== name).forEach(k => caches.delete(k)));
  }
  return caches.open(name);
}

// the network's answer, or a saved copy if the network fails or is slow (3 s); with no saved copy, wait for the network
function freshOrSaved(req, key) {
  return new Promise(resolve => {
    let done = false;
    const finish = r => { if (r && !done) { done = true; resolve(r); } };
    const saved = () => caches.match(key);
    fetch(req).then(r => (r.ok ? finish(r) : saved().then(hit => finish(hit || r))), () => saved().then(hit => finish(hit || Response.error())));
    setTimeout(() => saved().then(finish), 3000);
  });
}
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method === 'GET' && url.origin === 'https://unpkg.com' && /@\d/.test(url.pathname)) {   // pinned versions only
    e.respondWith(caches.open(LIB_CACHE).then(c => c.match(req).then(hit => hit || fetch(req).then(r => {
      if (r.ok) c.put(req, r.clone());   // CORS requests (crossorigin in index.html): an error is never kept
      return r;
    }))));
    return;
  }
  if (req.method !== 'GET') return;
  // offline areas: border file byte ranges (the same ranges the app asked for when saving the area)
  if (url.origin === location.origin && url.pathname.endsWith('.pmtiles')) {
    const m = /^bytes=(\d+)-(\d+)$/.exec(req.headers.get('range') || '');
    if (!m) return;
    e.respondWith(caches.match(rangeKey(req.url, m[1], m[2])).then(hit => (hit ? hit.arrayBuffer().then(b => new Response(b, { status: 206,
      headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(b.byteLength), 'Content-Range': `bytes ${m[1]}-${+m[1] + b.byteLength - 1}/*` } })) : fetch(req))));
    return;
  }
  // OpenStreetMap tiles (OpenFreeMap): a saved tile of any version first; the style, TileJSON, icons and fonts: fresh when online
  if (url.hostname === 'tiles.openfreemap.org') {
    const t = /\/(\d+)\/(\d+)\/(\d+)\.pbf$/.exec(url.pathname);
    if (t) e.respondWith(freshOrSaved(req, omtKey(t[1], t[2], t[3])));   // OpenStreetMap changes: fresh when online
    else e.respondWith(fetch(req).catch(() => caches.match(req.url).then(hit => hit || Response.error())));
    return;
  }
  // elevation tiles (heights, terrain, sea depth)
  if (url.hostname === 'tiles.mapterhorn.com' || url.href.startsWith('https://s3.amazonaws.com/elevation-tiles-prod/')) {
    e.respondWith(caches.match(req.url).then(hit => hit || fetch(req)));
    return;
  }
  if (url.origin !== location.origin || req.headers.has('range')) return;
  const version = url.searchParams.get('v');
  const kind = /\/(search|shapes)\//.exec(url.pathname)?.[1];
  if (version && kind) {
    e.respondWith(dataCache(kind, version).then(c => c.match(req).then(hit => hit || fetch(req).then(r => {
      if (r.ok) c.put(req, r.clone());
      return r;
    }))).catch(() => caches.match(req).then(hit => hit || Response.error())));   // offline: a saved area may have it
    return;
  }
  e.respondWith(fetch(req).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(SHELL_CACHE).then(c => c.put(req, copy)); }
    return r;
  }).catch(() => caches.match(req).then(hit => hit || caches.match('index.html'))));
});
