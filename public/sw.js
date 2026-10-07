/**
 * public/sw.js — Service Worker de l'espace livreur Sugu Express (PWA).
 *
 * Stratégie volontairement prudente :
 *  · Précache de la coquille (shell) : page Missions, manifeste, icônes.
 *  · Navigations : réseau d'abord, repli sur le cache (les pages déjà
 *    visitées restent consultables hors-ligne), puis sur la coquille.
 *  · Statiques (_next/static, icônes) : cache d'abord, mise à jour en tâche
 *    de fond.
 *  · AUCUNE interception des requêtes API/Supabase ni des POST : les actions
 *    (points d'étape, messages) passent toujours par le réseau ; hors-ligne,
 *    c'est la file d'attente applicative (lib/pwa/outbox.ts) qui prend le
 *    relais — jamais de faux accusé de confirmation.
 *
 * Incrémenter CACHE_VERSION à chaque changement de la coquille précachee.
 */
const CACHE_VERSION = "sugu-employee-v1";
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;

const SHELL_ASSETS = [
  "/employee",
  "/manifest.webmanifest",
  "/icons/icon.svg",
  "/icons/icon-1024.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("sugu-employee-") && key !== SHELL_CACHE && key !== RUNTIME_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isStaticAsset(url) {
  return (
    url.pathname.startsWith("/_next/static") ||
    url.pathname.startsWith("/icons") ||
    url.pathname === "/manifest.webmanifest" ||
    url.pathname === "/sw.js"
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Uniquement les GET de notre origine ; l'API Supabase et la navigation
  // externe (Google Maps / Waze / tel:) passent directement par le réseau.
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  // Statiques : cache d'abord.
  if (isStaticAsset(url)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
            }
            return response;
          })
      )
    );
    return;
  }

  // Navigations : réseau d'abord, repli cache, repli coquille.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && url.pathname.startsWith("/employee")) {
            const copy = response.clone();
            caches.open(RUNTIME_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          if (cached) return cached;
          const shell = await caches.match("/employee");
          return shell || Response.error();
        })
    );
  }
});
