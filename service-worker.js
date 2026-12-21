/* ============================================================
   SERVICE WORKER — Match Predictor
   ------------------------------------------------------------
   · Archivos de la app: precargados y servidos primero desde la caché
     (la app abre al instante y funciona sin conexión).
   · supabase-js (jsDelivr): se guarda aparte; la versión fija se sirve
     siempre de la caché y la app funciona sin conexión.
   · Las consultas a Supabase NO se interceptan nunca.
   · Una versión nueva NO reemplaza a la actual por sorpresa: espera hasta
     que la persona pulse "Actualizar" en el aviso (ver registerServiceWorker.js).

   Para publicar una versión nueva: sube los archivos y SUBE EL NÚMERO de VERSION.
   ============================================================ */
const VERSION = 24;
const CACHE_APP = 'match-predictor-v' + VERSION;
const CACHE_CDN = 'match-predictor-cdn-v1';

const ASSETS = [
  './',
  './index.html',
  './partidos.html',
  './tabla.html',
  './perfil.html',
  './CSS/Predicciones.css',
  './JS/supabaseConfig.js',
  './JS/registerServiceWorker.js',
  './JS/auth.js',
  './JS/reglas.js',
  './JS/logros.js',
  './JS/tiempo.js',
  './JS/perfil.js',
  './JS/tabla.js',
  './JS/partidos.js',
  './JS/partidos-admin.js',
  './JS/comunidad.js',
  './JS/nav.js',
  './JS/modales.js',
  './JS/dialogos.js',
  './JS/sesion.js',
  './JS/avatares.js',
  './JS/mejoras.js',
  './Imagenes/Logo Principal.png',
  './Imagenes/fondo-movil.jpg',
  './Imagenes/fondo-escritorio.jpg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './manifest.json'
];

const CDN_PRECARGA = ['https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.95.3'];

// Cachés de versiones anteriores a este sistema (v14 y antes activaban solas): se pasa a la nueva de una vez
const esCacheAntigua = k => { const m = /^match-predictor-v(\d+)$/.exec(k); return !!m && Number(m[1]) < 15; };

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_APP);
    await cache.addAll(ASSETS);
    try {   // si no hay red para el CDN ahora, se guarda la primera vez que se use
      const cdn = await caches.open(CACHE_CDN);
      await Promise.all(CDN_PRECARGA.map(async url => { if (!(await cdn.match(url))) await cdn.add(url); }));
    } catch (e) { /* no pasa nada */ }
    // Solo en la primera actualización desde la versión anterior (que se actualizaba sola) se activa sin preguntar
    if ((await caches.keys()).some(esCacheAntigua)) self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const claves = await caches.keys();
    const venia_de_antigua = claves.some(esCacheAntigua);
    await Promise.all(claves
      .filter(k => k.startsWith('match-predictor-') && k !== CACHE_APP && k !== CACHE_CDN)
      .map(k => caches.delete(k)));
    await self.clients.claim();
    if (venia_de_antigua) {   // las páginas abiertas son de la versión vieja: se recargan una sola vez
      const ventanas = await self.clients.matchAll({ type: 'window' });
      ventanas.forEach(v => { try { v.navigate(v.url); } catch (e) { /* ignorar */ } });
    }
  })());
});

self.addEventListener('message', event => {
  if (event.data && event.data.tipo === 'SKIP_WAITING') self.skipWaiting();
});

async function primeroCache(req) {
  const guardado = await caches.match(req, { ignoreSearch: true });
  if (guardado) return guardado;
  try {
    return await fetch(req);
  } catch (e) {
    if (req.mode === 'navigate') {
      const inicio = await caches.match('./index.html');
      if (inicio) return inicio;
    }
    throw e;
  }
}

async function desdeCdn(req, url) {
  const cache = await caches.open(CACHE_CDN);
  const guardado = await cache.match(url.href);
  const versionFija = /@\d+\.\d+\.\d+(\/|$)/.test(url.pathname);
  if (guardado && versionFija) return guardado;           // una versión exacta nunca cambia
  const actualizar = fetch(url.href).catch(() => fetch(req)).then(r => {
    if (r && r.ok) cache.put(url.href, r.clone());
    return r;
  });
  if (guardado) { actualizar.catch(() => {}); return guardado; }   // se sirve lo guardado y se renueva por detrás
  return actualizar;
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) { event.respondWith(primeroCache(req)); return; }
  if (url.hostname === 'cdn.jsdelivr.net') { event.respondWith(desdeCdn(req, url)); return; }
  // cualquier otro sitio (Supabase incluido): sin tocar
});
