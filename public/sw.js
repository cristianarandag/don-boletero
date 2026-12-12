// Don Boletero · service worker: guarda los archivos de la app para abrir más rápido,
// recibe avisos push y abre la app al tocarlos. Los datos y las páginas siempre vienen del servidor.
const CACHE = "estaticos-v1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

// Archivos con nombre único por versión (/_next/static) e íconos: se sirven desde el teléfono.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith("/_next/static/") && !/^\/(icono-|favicon-|logo\.png)/.test(url.pathname)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const guardado = await cache.match(e.request);
    if (guardado) return guardado;
    const r = await fetch(e.request);
    if (r.ok) {
      await cache.put(e.request, r.clone());
      // Las versiones viejas se van acumulando: se borran las más antiguas.
      const llaves = await cache.keys();
      if (llaves.length > 400) for (const k of llaves.slice(0, 100)) await cache.delete(k);
    }
    return r;
  })());
});

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || "Don Boletero", {
    body: d.body || "",
    icon: "/icono-192.png",
    badge: "/icono-192.png",
    tag: d.tag,
    data: { url: d.url || "/" },
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/", self.location.origin).href;
  e.waitUntil((async () => {
    const ventanas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const v of ventanas) {
      if (new URL(v.url).origin === self.location.origin) { await v.focus(); return v.navigate(url); }
    }
    return self.clients.openWindow(url);
  })());
});
