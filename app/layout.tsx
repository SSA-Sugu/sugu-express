import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import "leaflet/dist/leaflet.css";

const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
});

// Toutes les routes dépendent de la session Supabase / des données live :
// aucun prerendering statique au build.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    default: "Sugu Express — Espace gestionnaire",
    template: "%s · Sugu Express",
  },
  description:
    "Tableau de bord Sugu Express : supervision des coursiers, attribution des demandes de livraison et statistiques de la flotte.",
  keywords: ["livraison", "Sugu Express", "gestionnaire", "coursiers", "FCFA"],
  openGraph: {
    type: "website",
    locale: "fr_FR",
    siteName: "Sugu Express",
  },
  // PWA espace livreur : comportement plein écran sur iOS (le manifeste
  // couvre Android). L'icône Apple est servie par app/apple-icon.png.
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Sugu Livreur",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#064E3B",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fr" className={`${jakarta.variable} h-full antialiased`}>
      <body className="min-h-full bg-canvas text-ink">{children}</body>
    </html>
  );
}
