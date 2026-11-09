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
 */
"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { homeForRole } from "@/lib/auth/routes";
import { getCurrentAccount } from "@/lib/sugu/queries";
import { isSupportRole } from "@/lib/sugu/permissions";

export async function signIn(formData: FormData) {
  const email = String(formData.get("email") || "");
  const password = String(formData.get("password") || "");
  const persona = String(formData.get("persona") || "").trim();
  if (!email || !password) return { error: "Email et mot de passe requis." };

  // Sans ces variables, createClient() retombe silencieusement sur
  // placeholder.supabase.co et TOUTE connexion échoue avec un message
  // trompeur ("Identifiants invalides."). On prévient explicitement.
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return {
      error:
        "Configuration Supabase manquante : renseignez NEXT_PUBLIC_SUPABASE_URL et NEXT_PUBLIC_SUPABASE_ANON_KEY dans Sugu-express/.env.local, puis relancez le serveur.",
    };
  }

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

  // Routage par persona : company → hub `/`, employee → `/employee`
  // uniquement, support/org → `/org`.
  redirect(homeForRole(role));
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
