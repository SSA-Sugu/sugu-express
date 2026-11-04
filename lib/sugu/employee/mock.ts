/**
 * lib/sugu/employee/mock.ts
 * Jeu de démonstration typé de l'espace livreur + stratégie de repli.
 *
 * Pourquoi : le backend `app_sugu` peut être absent (schéma non migré) ou vide
 * (coursier freshly créé, aucune mission). Pour que chaque état de l'UI
 * (vide / peuplé) soit vérifiable sans seed, les loaders de `queries.ts` se
 * rabattent sur ces données quand `EMPLOYEE_DEMO_FALLBACK` est actif ET que
 * la lecture réelle échoue ou renvoie un résultat vide.
 *
 * SÛRETÉ : ce repli est strictement une donnée de DÉMONSTRATION synthétique.
 * Il n'expose jamais de donnée réelle d'un autre coursier : le garde
 * `requireEmployee()` reste inflexible sur le rôle (seul un compte `employee`
 * atteint ces pages). Un gestionnaire / marchand reçoit « Accès refusé ».
 *
 * ⚠️ PRODUCTION : désactiver via `NEXT_PUBLIC_EMPLOYEE_DEMO_FALLBACK=false`
 * (ou supprimer ce fichier) pour que les états vides reflètent la base réelle.
 */
import type {
  ClientContact,
  ConversationSummary,
  EmployeeProfile,
  EmployeeStats,
  Mission,
  MissionSummary,
  ThreadItem,
} from "./types";

/** Repli démo activé sauf override explicite par l'environnement. */
export const EMPLOYEE_DEMO_FALLBACK =
  process.env.NEXT_PUBLIC_EMPLOYEE_DEMO_FALLBACK !== "false";

/**
 * Charge `loader` ; en mode démo, retourne `fallback` UNIQUEMENT si la
 * lecture échoue (backend indisponible / colonnes 004 absentes).
 *
 * Un résultat réel VIDE n'est jamais remplacé par de la donnée synthétique :
 * l'espace livreur est opérationnel — une fausse mission active induirait le
 * coursier en erreur (spécification : « ne pas afficher de fausses données de
 * livraison »). Les états vides honnêtes sont donc préservés ; le repli démo
 * ne sert qu'à garder les écrans visibles quand le backend est injoignable.
 *
 * Hors mode démo, la lecture réelle est toujours renvoyée (et ses erreurs
 * remontent à `app/error.tsx`).
 */
export async function withDemoValue<T>(
  loader: () => Promise<T>,
  fallback: T
): Promise<T> {
  if (!EMPLOYEE_DEMO_FALLBACK) return loader();
  try {
    return await loader();
  } catch {
    return fallback;
  }
}

/* ─────────────────────────────────────────────────────────────
   Base temporelle déterministe (relative à l'instant du rendu)
   ───────────────────────────────────────────────────────────── */
const now = Date.now();
const min = 60_000;
const hour = 3_600_000;
const day = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();

/** Coordonnées de démonstration (Ouagadougou). */
const OUAGA = { lat: 12.3714, lng: -1.5197 };

/* ─────────────────────────────────────────────────────────────
   Profil + statistiques de démonstration
   ───────────────────────────────────────────────────────────── */
export const DEMO_PROFILE: EmployeeProfile = {
  id: "demo-employee",
  name: "Moussa Kaboré",
  firstName: "Moussa",
  phone: "+226 70 12 34 56",
  vehicleType: "moto",
  available: true,
  active: true,
  companyName: "Sugu Express",
};

export const DEMO_STATS: EmployeeStats = {
  deliveredTotal: 128,
  deliveredThisWeek: 12,
  successRate: 97,
  avgMinutesPerRun: 34,
  ratingAverage: 4.8,
};

/* ─────────────────────────────────────────────────────────────
   Missions de démonstration
   ───────────────────────────────────────────────────────────── */
export const DEMO_ACTIVE_MISSION: Mission = {
  id: "demo-delivery-1047",
  orderRef: "#SU-1047",
  status: "assigned",
  step: "to_pickup",
  fee: 1500,
  distanceKm: 4.2,
  merchantName: "Chez Awa",
  merchantPhone: "+226 76 55 44 33",
  merchantLat: OUAGA.lat,
  merchantLng: OUAGA.lng,
  recipientFirstName: "Mariam",
  recipientPhone: "+226 71 22 33 44",
  dropLat: OUAGA.lat + 0.028,
  dropLng: OUAGA.lng + 0.019,
  assignedAt: iso(now - 12 * min),
  hasIncident: false,
  routeToPickupAt: iso(now - 6 * min),
  pickedUpAt: null,
  routeToClientAt: null,
  deliveredAt: null,
  isCod: false,
  productTotal: 4500,
  merchantCashAmount: 0,
  merchantCashCollected: false,
  merchantCashRemittedAt: null,
};

export const DEMO_UPCOMING: Mission[] = [
  {
    id: "demo-delivery-1052",
    orderRef: "#SU-1052",
    status: "assigned",
    step: "assigned",
    fee: 1000,
    distanceKm: 2.8,
    merchantName: "Faso Market",
    merchantPhone: "+226 78 11 22 33",
    merchantLat: OUAGA.lat - 0.012,
    merchantLng: OUAGA.lng + 0.008,
    recipientFirstName: "Issouf",
    recipientPhone: "+226 72 44 55 66",
    dropLat: OUAGA.lat - 0.02,
    dropLng: OUAGA.lng - 0.014,
    assignedAt: iso(now - 4 * min),
    hasIncident: false,
    routeToPickupAt: null,
    pickedUpAt: null,
    routeToClientAt: null,
    deliveredAt: null,
  },
];

export const DEMO_RECENT: MissionSummary[] = [
  {
    id: "demo-delivery-1041",
    orderRef: "#SU-1041",
    merchantName: "Chez Awa",
    recipientFirstName: "Aminata",
    status: "delivered",
    step: "delivered",
    fee: 1200,
    at: iso(now - 5 * hour),
  },
  {
    id: "demo-delivery-1038",
    orderRef: "#SU-1038",
    merchantName: "Le Grenier d'Or",
    recipientFirstName: "Salif",
    status: "delivered",
    step: "delivered",
    fee: 1000,
    at: iso(now - 26 * hour),
  },
  {
    id: "demo-delivery-1033",
    orderRef: "#SU-1033",
    merchantName: "Faso Market",
    recipientFirstName: "Rasmata",
    status: "closed",
    step: "delivered",
    fee: 1800,
    at: iso(now - 2 * day),
  },
];

/* ─────────────────────────────────────────────────────────────
   Clients de démonstration (destinataires liés aux livraisons)
   ───────────────────────────────────────────────────────────── */
export const DEMO_CLIENTS: ClientContact[] = [
  {
    key: "demo-client-mariam",
    displayName: "Mariam O.",
    deliveryCount: 3,
    lastStatus: "assigned",
    lastAt: iso(now - 12 * min),
    lastOrderRef: "#SU-1047",
    merchantName: "Chez Awa",
    active: true,
    activeDeliveryId: "demo-delivery-1047",
    phone: "+226 71 22 33 44",
  },
  {
    key: "demo-client-issouf",
    displayName: "Issouf T.",
    deliveryCount: 1,
    lastStatus: "assigned",
    lastAt: iso(now - 4 * min),
    lastOrderRef: "#SU-1052",
    merchantName: "Faso Market",
    active: true,
    activeDeliveryId: "demo-delivery-1052",
    phone: "+226 72 44 55 66",
  },
  {
    key: "demo-client-aminata",
    displayName: "Aminata S.",
    deliveryCount: 5,
    lastStatus: "delivered",
    lastAt: iso(now - 5 * hour),
    lastOrderRef: "#SU-1041",
    merchantName: "Chez Awa",
    active: false,
    activeDeliveryId: null,
    phone: null,
  },
];

/* ─────────────────────────────────────────────────────────────
   Conversations de démonstration — fil MARCHAND uniquement
   Le coursier n'échange dans l'app qu'avec la boutique (migration 007) ;
   le destinataire se contacte par téléphone, sans fil intégré.
   ───────────────────────────────────────────────────────────── */
export const DEMO_CONVERSATIONS: ConversationSummary[] = [
  {
    id: "demo-conv-merchant-1047",
    kind: "merchant",
    title: "Chez Awa",
    orderRef: "#SU-1047",
    deliveryId: "demo-delivery-1047",
    activeMission: true,
    missionStatus: "assigned",
    lastMessage: "La commande est prête, demandez au comptoir.",
    lastMessageAt: iso(now - 8 * min),
    lastSenderRole: "merchant",
    phone: "+226 76 55 44 33",
  },
  {
    id: "demo-conv-merchant-1052",
    kind: "merchant",
    title: "Faso Market",
    orderRef: "#SU-1052",
    deliveryId: "demo-delivery-1052",
    activeMission: true,
    missionStatus: "assigned",
    lastMessage: "Préparation en cours, dix minutes.",
    lastMessageAt: iso(now - 2 * min),
    lastSenderRole: "merchant",
    phone: "+226 78 11 22 33",
  },
];

/** Fils de démonstration détaillés (page conversation). */
export const DEMO_THREADS: Record<string, ThreadItem[]> = {
  "demo-conv-merchant-1047": [
    {
      id: "demo-msg-m1",
      kind: "message",
      mine: false,
      content: "La commande est prête, demandez au comptoir.",
      at: iso(now - 8 * min),
    },
    { id: "demo-msg-m2", kind: "message", mine: true, content: "Parfait, j'arrive dans cinq minutes.", at: iso(now - 7 * min) },
  ],
  "demo-conv-merchant-1052": [
    {
      id: "demo-msg-f1",
      kind: "message",
      mine: false,
      content: "Préparation en cours, dix minutes.",
      at: iso(now - 2 * min),
    },
  ],
};
