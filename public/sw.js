/* Offline support. Online devices always get the newest files; the saved copy is used without a connection. */
const CACHE = 'study-desk-v11';
const SHELL = [
  './', 'index.html', 'styles.css', 'early.js', 'config.js', 'manifest.webmanifest',
  'js/util.js', 'js/store.js', 'js/ai.js', 'js/google.js', 'js/sync.js', 'js/classes.js', 'js/calendar.js', 'js/more.js', 'js/music.js', 'js/look.js', 'js/feel.js', 'js/app.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  'vendor/pdf.min.js', 'vendor/pdf.worker.min.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('study-desk-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const fonts = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  /* Versioned library files never change, so the saved copy is used first. */
  const library = url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/');
  if (url.origin !== self.location.origin && !fonts && !library) return;

  const fetchAndKeep = async () => {
    const response = await fetch(request, fonts || library ? undefined : { cache: 'no-cache' });
    if (response.ok || response.type === 'opaque') {
      const cache = await caches.open(CACHE);
      await cache.put(request, response.clone());
    }
    return response;
  };

  event.respondWith((async () => {
    const saved = await caches.match(request);
    if ((fonts || library) && saved) return saved;
    try {
      return await fetchAndKeep();
    } catch (err) {
      if (saved) return saved;
      if (request.mode === 'navigate') return caches.match('index.html');
      throw err;
    }
  })());
});
