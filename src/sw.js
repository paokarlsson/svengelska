/* Service worker: nätverk först, cache som reserv. Appen hämtas alltid färsk
   när nätet finns, och startar från cachen när det inte gör det. Bara egna
   GET-förfrågningar cachas; anrop till Claude går till en annan
   origin och rörs inte, och strömmar och delade förfrågningar (range) går förbi.
   Sidladdningar sparas alltid under startsidans adress, aldrig under sin egen:
   en länk kan bära en nyckel (`?key=`, se services/shared-key.ts), och den får
   inte hamna i cachen. Appen är en SPA, så alla sidor är samma index.html.
   Höj versionen för att kasta gamla cachar. */
const CACHE = 'svengelska-v2';
const START = new URL('./', self.location.href).href;
const PRECACHE = [
  './',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.headers.get('accept')?.includes('text/event-stream')) return;
  const navigate = request.mode === 'navigate';
  // Ingen annan förfrågan ska heller sparas med adressens parametrar kvar.
  if (!navigate && url.search) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok && response.type === 'basic') {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(navigate ? START : request, copy)));
        }
        return response;
      })
      .catch(async () => {
        // Offline: varje sida är startsidan, routern tar resten.
        const cached = await caches.match(navigate ? START : request);
        return cached ?? Response.error();
      }),
  );
});
