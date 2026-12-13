// Offline shell for the app. Pages and files are saved as they are used, so a
// page that has been opened once opens again without a network. API calls are
// never cached here: the app keeps its own copy of the study data.
const CACHE = 'recall-v1'
const SHELL = '/index.html'

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return

  // A page: use the network, then fall back to the saved copy of the shell.
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request)
          if (response.ok) {
            const cache = await caches.open(CACHE)
            await cache.put(SHELL, response.clone())
            await cache.put(request, response.clone())
          }
          return response
        } catch {
          const cache = await caches.open(CACHE)
          return (await cache.match(request)) || (await cache.match(SHELL)) || Response.error()
        }
      })(),
    )
    return
  }

  // Files such as scripts, fonts and dictionary data: the saved copy first.
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE)
      const saved = await cache.match(request)
      if (saved) return saved
      try {
        const response = await fetch(request)
        if (response.ok) await cache.put(request, response.clone())
        return response
      } catch {
        return Response.error()
      }
    })(),
  )
})
