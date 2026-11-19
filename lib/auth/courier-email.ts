/**
 * lib/auth/courier-email.ts
 * Adresse technique des comptes coursiers identifiés par leur téléphone.
 * SERVEUR UNIQUEMENT (lit les variables d'environnement du projet).
 *
 * Supabase Auth exige un email ou un téléphone pour créer un compte. Le
 * téléphone reste l'identifiant de connexion du coursier ; l'email ci-dessous
 * n'est qu'un support technique, jamais affiché ni utilisé pour envoyer du
 * courrier. Il doit utiliser un domaine réel : Supabase Auth refuse les
 * domaines de test (`.invalid`, `.test`, `.local`, `example.com`).
 *
 * Le domaine par défaut est celui du produit (Biolink), surchargeable par
 * `SUGU_COURIER_EMAIL_DOMAIN` si l'infrastructure change.
 */

const DEFAULT_DOMAIN = "sugushops.com";

/** Domaines que Supabase Auth refuse (validation email stricte). */
function isRejectedDomain(host: string): boolean {
  return (
    host === "localhost" ||
    host === "example.com" ||
    host === "example.org" ||
    host === "example.net" ||
    /\.(invalid|test|local)$/.test(host)
  );
}

/** Domaine réel utilisé pour l'adresse technique (jamais un domaine de test). */
export function courierEmailDomain(): string {
  const configured = process.env.SUGU_COURIER_EMAIL_DOMAIN?.trim().replace(/^@/, "").toLowerCase();
  if (configured && configured.includes(".") && !isRejectedDomain(configured)) return configured;

  try {
    const host = new URL(process.env.BIOLINK_APP_URL ?? "")
      .hostname.toLowerCase()
      .replace(/^www\./, "");
    if (host.includes(".") && !isRejectedDomain(host)) {
      return host;
    }
  } catch {
    // URL absente ou invalide : on garde le domaine produit.
  }
  return DEFAULT_DOMAIN;
}

/**
 * Adresse interne déterministe d'un coursier.
 * Exemple : `coursier.<uuid>@sugushops.com`.
 */
export function courierAuthEmail(employeeId: string): string {
  return `coursier.${employeeId}@${courierEmailDomain()}`;
}

/**
 * Vrai uniquement pour l'adresse technique ci-dessus — un vrai email d'un
 * coursier sur le même domaine n'est jamais masqué.
 */
export function isInternalCourierEmail(email: string | null | undefined): boolean {
  const value = email?.trim().toLowerCase();
  if (!value) return false;
  const at = value.lastIndexOf("@");
  if (at <= 0) return false;
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  return (
    domain === courierEmailDomain() &&
    /^coursier\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(local)
  );
}
