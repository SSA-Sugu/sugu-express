/**
 * lib/sugu/support/whatsapp.ts
 * Utilitaires WhatsApp de l'espace Support — module PUR (aucun accès serveur),
 * utilisable côté serveur comme côté client.
 *
 * L'espace Support est relié à UN SEUL numéro WhatsApp Business
 * (`platform_settings.support_whatsapp_number`). Ce numéro est :
 *   · affiché aux gestionnaires et coursiers pour joindre le Support ;
 *   · le canal depuis lequel l'équipe Support écrit aux sociétés, coursiers,
 *     marchands et clients (liens `wa.me` pré-remplis, ouverts depuis
 *     l'application WhatsApp Business connectée à ce numéro).
 * Aucune API WhatsApp Cloud n'est appelée ici : les liens ouvrent simplement
 * la conversation, le message reste modifiable avant l'envoi.
 */

/** Indicatif Burkina Faso — appliqué aux numéros locaux à 8 chiffres. */
const BF_COUNTRY_CODE = "226";

/**
 * Normalise un numéro saisi à la main vers le format international attendu par
 * `wa.me` : chiffres uniquement, sans « + » ni espaces.
 *   « 70 12 34 56 »      → « 22670123456 »
 *   « +226 70 12 34 56 » → « 22670123456 »
 *   « 0022670123456 »    → « 22670123456 »
 * Retourne `null` si le numéro est inexploitable (trop court / trop long).
 */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 8) digits = `${BF_COUNTRY_CODE}${digits}`;
  if (digits.length < 9 || digits.length > 15) return null;
  return digits;
}

/** Affichage lisible : « +226 70 12 34 56 » (Burkina) ou « +<chiffres> ». */
export function formatPhoneDisplay(phone: string | null | undefined): string {
  const digits = normalizePhone(phone);
  if (!digits) return phone?.trim() || "—";
  if (digits.startsWith(BF_COUNTRY_CODE) && digits.length === 11) {
    const local = digits.slice(3);
    return `+${BF_COUNTRY_CODE} ${local.replace(/(\d{2})(?=\d)/g, "$1 ").trim()}`;
  }
  return `+${digits}`;
}

/** Lien `wa.me` (message pré-rempli optionnel). `null` si numéro invalide. */
export function whatsappLink(phone: string | null | undefined, text?: string): string | null {
  const digits = normalizePhone(phone);
  if (!digits) return null;
  const query = text ? `?text=${encodeURIComponent(text)}` : "";
  return `https://wa.me/${digits}${query}`;
}

/* ─────────────────────────────────────────────────────────────
   Modèles de messages (français) — toujours modifiables avant envoi.
   ───────────────────────────────────────────────────────────── */

/** Accès gestionnaire d'une société créée par le Support. */
export function companyCredentialsMessage(input: {
  managerName: string;
  companyName: string;
  email: string;
  password: string;
  loginUrl: string;
}): string {
  return [
    `Bonjour ${input.managerName},`,
    `Votre accès Sugu Express pour ${input.companyName} est prêt.`,
    "",
    `Lien : ${input.loginUrl}`,
    `Email : ${input.email}`,
    `Mot de passe temporaire : ${input.password}`,
    "",
    "À la première connexion, vous serez invité à créer votre propre mot de passe.",
    "Sur la page de connexion, choisissez l'espace « Gestionnaire ». Ne partagez ces identifiants avec personne.",
    "— Support Sugu",
  ].join("\n");
}

/** Accès coursier créé par son gestionnaire (connexion par téléphone ou email). */
export function courierCredentialsMessage(input: {
  courierName: string;
  companyName: string;
  phone: string | null;
  email: string | null;
  password: string;
  loginUrl: string;
}): string {
  return [
    `Bonjour ${input.courierName},`,
    `Votre accès coursier Sugu Express pour ${input.companyName} est prêt.`,
    "",
    `Lien : ${input.loginUrl}`,
    ...(input.phone ? [`Téléphone : ${formatPhoneDisplay(input.phone)}`] : []),
    ...(input.email ? [`Email : ${input.email}`] : []),
    `Mot de passe temporaire : ${input.password}`,
    "",
    `Sur la page de connexion, choisissez l'espace « Coursier ». Connectez-vous avec ${
      input.phone && input.email
        ? "votre téléphone ou votre email"
        : input.phone
          ? "votre téléphone"
          : "votre email"
    }.`,
    "À la première connexion, vous serez invité à créer votre propre mot de passe.",
    "— Sugu Express",
  ].join("\n");
}

/** Accès d'un admin support ajouté par le dev principal. */
export function supportAdminCredentialsMessage(input: {
  displayName: string;
  email: string;
  password: string;
  loginUrl: string;
}): string {
  return [
    `Bonjour ${input.displayName},`,
    "Votre accès admin à la console Support Sugu Express est prêt.",
    "",
    `Lien : ${input.loginUrl}`,
    `Email : ${input.email}`,
    `Mot de passe temporaire : ${input.password}`,
    "",
    "Sur la page de connexion, ouvrez « Support » dans le pied de page. Ne partagez ces identifiants avec personne.",
  ].join("\n");
}

/** Premier message à une partie d'un litige (société, coursier, marchand, client). */
export function disputeContactMessage(input: {
  party: "company" | "courier" | "merchant" | "client";
  orderRef: string;
  incidentLabel: string;
}): string {
  const greeting = {
    company: "Bonjour, ici le Support Sugu Express.",
    courier: "Bonjour, ici le Support Sugu Express.",
    merchant: "Bonjour, ici le Support Sugu.",
    client: "Bonjour, ici le Support Sugu à propos de votre livraison.",
  }[input.party];
  return `${greeting} Concernant la commande ${input.orderRef} (${input.incidentLabel}) : pouvez-vous nous confirmer la situation ? Merci.`;
}

/** Message pré-rempli d'un gestionnaire / coursier qui écrit au Support. */
export function contactSupportMessage(context?: string): string {
  return context
    ? `Bonjour Support Sugu Express, j'ai besoin d'aide : ${context}`
    : "Bonjour Support Sugu Express, j'ai besoin d'aide.";
}
