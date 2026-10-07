"use client";

/**
 * components/employee/sw-register.tsx
 * Enregistre le Service Worker de la PWA (public/sw.js) — production
 * uniquement, pour ne jamais mettre en cache les assets du serveur de
 * développement (HMR). Sans UI.
 */
import { useEffect } from "react";

export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // L'installation échouée ne bloque jamais l'usage de l'app.
    });
  }, []);

  return null;
}
