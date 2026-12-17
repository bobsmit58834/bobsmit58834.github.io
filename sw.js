// Newest copy when online, last saved copy when offline.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return
  e.respondWith((async () => {
    const cache = await caches.open('v1')
    try {
      const res = await fetch(e.request)
      if (res.ok) e.waitUntil(cache.put(e.request, res.clone()))
      return res
    } catch (err) {
      const saved = await cache.match(e.request)
      if (saved) return saved
      throw err
    }
  })())
})
self.addEventListener('install', e => e.waitUntil(caches.open('v1').then(c => c.addAll(['./', 'news.json', 'icon-192.png'])).then(() => self.skipWaiting())))
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))
