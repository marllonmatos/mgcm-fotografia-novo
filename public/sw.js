const CACHE_NAME = "mgcm-gestao-v1";
const APP_SHELL = [
  "/admin/",
  "/styles.css",
  "/images/mgcm-logo.webp",
  "/icons/app-icon.svg"
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(APP_SHELL.map(async (url) => {
      try { await cache.add(url); } catch (error) { console.warn("Não foi possível armazenar recurso:", url); }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith("mgcm-gestao-") && key !== CACHE_NAME).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Dados privados, sessões, uploads e arquivos de clientes nunca entram no cache.
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/media/") || url.pathname.startsWith("/galeria")) return;

  if (request.mode === "navigate" && url.pathname.startsWith("/admin")) {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(CACHE_NAME);
          cache.put("/admin/", response.clone());
        }
        return response;
      } catch {
        const cached = await caches.match("/admin/");
        if (cached) return cached;
        return new Response("O aplicativo precisa de conexão para abrir o painel. Conecte-se à internet e tente novamente.", {
          status: 503,
          headers: { "content-type": "text/plain; charset=utf-8" }
        });
      }
    })());
    return;
  }

  if (["/styles.css", "/images/mgcm-logo.webp", "/icons/app-icon.svg"].includes(url.pathname)) {
    event.respondWith((async () => {
      const cached = await caches.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) (await caches.open(CACHE_NAME)).put(request, response.clone());
      return response;
    })());
  }
});