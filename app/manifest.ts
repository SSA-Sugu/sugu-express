import type { MetadataRoute } from "next";

/**
 * app/manifest.ts
 * Manifeste PWA de l'espace livreur Sugu Express (« Espace livreur »).
 * Installable (standalone), couleur de thème vert forêt, démarrage sur
 * /employee — le tableau de bord gestionnaire reste une app web classique.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Sugu Express — Espace livreur",
    short_name: "Sugu Livreur",
    description:
      "Missions, clients, messages et profil du coursier Sugu Express : l'espace livreur, installable sur mobile.",
    lang: "fr",
    start_url: "/employee",
    scope: "/employee",
    display: "standalone",
    orientation: "portrait",
    theme_color: "#064E3B",
    background_color: "#F7F9F8",
    icons: [
      {
        src: "/icons/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/icons/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "maskable",
      },
      {
        src: "/icons/icon-1024.png",
        sizes: "1024x1024",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-1024.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icons/icon-1024.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
    ],
  };
}
