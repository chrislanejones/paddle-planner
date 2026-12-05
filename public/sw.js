/* Paddle Planner service worker: keeps the app shell on the phone so the planner opens with no signal.
   Only this site's own files are cached. NOAA, NWS and map tiles always go to the network: the app saves the last
   good forecasts itself, with their age, and map tiles are too large to keep. The build fills in the file list and
   version below (see vite.config.js), so each release replaces the old cache. */
const VERSION = '__PP_VERSION__'
const PRECACHE = self.__PP_PRECACHE__ || ['./']
const CACHE = `pp-shell-${VERSION}`
const NAV_TIMEOUT = 4000 // one bar of signal: stop waiting for the network and open the saved app

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(PRECACHE)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => key.startsWith('pp-shell-') && key !== CACHE).map(key => caches.delete(key))))
    .then(() => self.clients.claim()))
})

async function page(request) {
  const cache = await caches.open(CACHE)
  const network = fetch(request).then(response => {
    if (response.ok) cache.put('./', response.clone())
    return response
  })
  const timeout = new Promise(resolve => setTimeout(resolve, NAV_TIMEOUT))
  try {
    const response = await Promise.race([network, timeout])
    if (response) return response
  } catch { /* offline: fall through to the saved page */ }
  network.catch(() => {}) // a late answer still refreshes the cache
  return (await cache.match('./')) || network
}

async function asset(request) {
  const cache = await caches.open(CACHE)
  const hit = await cache.match(request, { ignoreSearch: true })
  if (hit) return hit
  const response = await fetch(request)
  if (response.ok) cache.put(request, response.clone())
  return response
}

self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  event.respondWith(request.mode === 'navigate' ? page(request) : asset(request))
})
