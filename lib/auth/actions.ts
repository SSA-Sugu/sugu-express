/**
 * lib/auth/actions.ts
 * Authentification PARTAGÉE avec Biolink (même Supabase, même auth.users).
 * Un seul compte lié : on se connecte avec ses identifiants Biolink, et la
 * persona (société / employé / organisation) est donnée par la ligne
 * `app_sugu.accounts`.
 *
 * Nouvelle logique :
 *   1. Page `/login` affichée en premier (proxy redirige `/` → `/login`
 *      quand non connecté).
 *   2. L'utilisateur choisit son espace (Gestionnaire ou Coursier) ; l'accès
 *      Support reste disponible depuis le pied de page de /login.
 *   3. Si le rôle réel correspond au choix :
 *        company  → hub `/` (choix company / employee / org)
 *        employee → dash employé `/employee` uniquement
 *        support/org/support_admin → console `/org`
 *      Sinon : déconnexion + message d'erreur (pas d'accès croisé).
 *   4. Un compte gestionnaire encore marqué `sugu_must_change_password` est
 *      redirigé vers `/set-password` avant tout accès au dashboard.
 */
"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service-client";
import { homeForRole } from "@/lib/auth/routes";
import { needsPasswordSetup, SET_PASSWORD_PATH } from "@/lib/auth/password";
import { getCurrentAccount } from "@/lib/sugu/queries";
import { isSupportRole } from "@/lib/sugu/permissions";
import { clearAuthPasswordSetup } from "@/lib/sugu/support/accounts";
import { resolveSignInEmail } from "./identifier";

export async function signIn(formData: FormData) {
  // Coursier : téléphone OU email. Les autres espaces : email uniquement.
  const identifier = String(formData.get("identifier") ?? formData.get("email") ?? "").trim();
  const password = String(formData.get("password") || "");
  const persona = String(formData.get("persona") || "").trim();
  if (!identifier || !password) return { error: "Identifiant et mot de passe requis." };

  // Sans ces variables, createClient() retombe silencieusement sur
  // placeholder.supabase.co et TOUTE connexion échoue avec un message
  // trompeur ("Identifiants invalides."). On prévient explicitement.
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return {
      error:
        "Configuration Supabase manquante : renseignez NEXT_PUBLIC_SUPABASE_URL et NEXT_PUBLIC_SUPABASE_ANON_KEY dans Sugu-express/.env.local, puis relancez le serveur.",
    };
  }

  const resolved = await resolveSignInEmail(identifier);
  if (!resolved.ok) return { error: resolved.error };
  const email = resolved.email;

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    // Un compte non confirmé renvoie un code dédié : le dire clairement au
    // lieu de faire croire à un mauvais mot de passe.
    if (error.code === "email_not_confirmed") {
      return {
        error:
          "Adresse email non confirmée. Ouvrez le lien de confirmation reçu par email, puis réessayez.",
      };
    }
    // Panne réseau ou configuration invalide (projet suspendu, clé refusée) :
    // ne jamais l'afficher comme des identifiants incorrects.
    if (/fetch|network|api key|invalid url|failed to/i.test(error.message)) {
      return {
        error:
          "Service d'authentification injoignable. Vérifiez la configuration Supabase (.env.local) et la connexion réseau.",
      };
    }
    return { error: "Identifiants invalides." };
  }
  if (!data.user) return { error: "Identifiants invalides." };

  // L'espace choisi à l'écran (persona) doit correspondre au rôle réel du
  // compte dans `app_sugu.accounts`. En cas de mismatch on déconnecte
  // aussitôt pour ne laisser aucune session croisée, puis on affiche
  // l'erreur sur le formulaire.
  const { account } = await getCurrentAccount();
  const role = account?.role ?? null;

  const expected =
    persona === "employee" ? "employee" : persona === "org" ? "support" : "company";
  const ok =
    (expected === "employee" && role === "employee") ||
    (expected === "support" && isSupportRole(role)) ||
    (expected === "company" && role === "company");

  if (!ok) {
    await supabase.auth.signOut();
    if (persona === "employee") {
      return {
        error:
          "Ces identifiants ne correspondent pas à un compte coursier. Choisissez « Gestionnaire », ou ouvrez l'accès Support en bas de page.",
      };
    }
    if (persona === "org") {
      return {
        error:
          "Ces identifiants ne correspondent pas à un compte Support Sugu Operations.",
      };
    }
    return {
      error:
        "Ces identifiants ne correspondent pas à un compte gestionnaire. Choisissez « Coursier », ou ouvrez l'accès Support en bas de page.",
    };
  }

  // Le compte gestionnaire créé par le Support doit remplacer son mot de passe
  // temporaire avant de voir le dashboard. Le proxy applique la même règle à
  // chaque requête pour éviter un contournement par URL directe.
  if (needsPasswordSetup(data.user)) {
    redirect(SET_PASSWORD_PATH);
  }

  // Routage par persona : company → hub `/`, employee → `/employee`
  // uniquement, support/org → `/org`.
  redirect(homeForRole(role));
}

/**
 * Enregistre le mot de passe personnel du gestionnaire à sa première
 * connexion, puis lève le drapeau `app_metadata`. Le mot de passe temporaire
 * reste utilisable jusqu'à cet enregistrement, mais ne donne accès à aucune
 * autre page que `/set-password`.
 */
export async function setInitialPassword(formData: FormData) {
  const password = String(formData.get("password") || "");
  const confirmation = String(formData.get("confirmation") || "");

  if (password.length < 8) {
    return { error: "Choisissez un mot de passe d'au moins 8 caractères." };
  }
  if (password !== confirmation) {
    return { error: "Les deux mots de passe ne correspondent pas." };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return { error: "Votre session a expiré. Reconnectez-vous avec vos identifiants temporaires." };
  }
  if (!needsPasswordSetup(user)) {
    redirect("/");
  }

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    if (/different|same password/i.test(error.message)) {
      return { error: "Choisissez un mot de passe différent de votre mot de passe temporaire." };
    }
    if (/weak|password/i.test(error.message)) {
      return { error: "Mot de passe refusé. Utilisez au moins 8 caractères." };
    }
    return { error: "Enregistrement du mot de passe impossible. Réessayez." };
  }

  // Le mot de passe temporaire a pu être partagé : on ferme les autres
  // sessions ouvertes avec lui. On passe par l'API admin avec le JWT courant
  // (le `signOut` du client, même en scope « others », efface la session
  // locale et déconnecterait l'utilisateur au milieu du parcours).
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (accessToken) {
      await createServiceClient().auth.admin.signOut(accessToken, "others");
    }
  } catch {
    // Révocation best-effort : le mot de passe personnel est déjà enregistré.
  }

  // `app_metadata` n'est pas modifiable par l'utilisateur : seul le client
  // service-role peut lever le drapeau, une fois le mot de passe accepté.
  if (!(await clearAuthPasswordSetup(createServiceClient(), user.id))) {
    return {
      error:
        "Votre mot de passe est enregistré, mais la validation du compte a échoué. Rechargez la page ; si le message revient, choisissez un autre mot de passe.",
    };
  }

  redirect("/");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
