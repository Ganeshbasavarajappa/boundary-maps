// Service worker: makes the app installable and quick to reopen.
// App files: network first (fresh when online, cached copy when offline).
// Search shards and export shapes carry ?v=<build> in their URL, so they are cached per data build in
// "bm-data-<build>"; caches of older builds are deleted. Map tiles (.pmtiles range requests) are left alone.
const SHELL_CACHE = 'bm-shell-v3';
const SHELL = ['./', 'index.html', 'app.js', 'mvt.js', 'geocodes.js', 'style.css', 'layers.json', 'manifest.json', 'icons/icon.svg'];
const LIB_CACHE = 'bm-lib-v1';   // versioned map libraries from unpkg (their URLs never change): kept for offline use
const OPTIONAL = ['emergency.json'];   // made at deploy time: SOS should know the numbers offline, but a missing file mustn't stop the install
const currentData = {};   // kind (search, shapes) -> the cache in use

self.addEventListener('install', e => e.waitUntil(caches.open(SHELL_CACHE)
  .then(c => c.addAll(SHELL).then(() => Promise.all(OPTIONAL.map(u => c.add(u).catch(() => {})))))
  .then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => !k.startsWith('bm-data-') && k !== SHELL_CACHE && k !== LIB_CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));

function dataCache(kind, version) {   // one cache per kind of file and version; older versions of that kind are deleted
  const name = `bm-data-${kind}-${version}`;
  if (currentData[kind] !== name) {
    currentData[kind] = name;
    caches.keys().then(ks => ks.filter(k => (k.startsWith(`bm-data-${kind}-`) || /^bm-data-[^a-z]/.test(k)) && k !== name).forEach(k => caches.delete(k)));
  }
  return caches.open(name);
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
  if (req.method !== 'GET' || url.origin !== location.origin || req.headers.has('range') || url.pathname.endsWith('.pmtiles')) return;
  const version = url.searchParams.get('v');
  const kind = /\/(search|shapes)\//.exec(url.pathname)?.[1];
  if (version && kind) {
    e.respondWith(dataCache(kind, version).then(c => c.match(req).then(hit => hit || fetch(req).then(r => {
      if (r.ok) c.put(req, r.clone());
      return r;
    }))));
    return;
  }
  e.respondWith(fetch(req).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(SHELL_CACHE).then(c => c.put(req, copy)); }
    return r;
  }).catch(() => caches.match(req).then(hit => hit || caches.match('index.html'))));
});
