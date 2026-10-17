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
 *   2. L'utilisateur choisit son espace (Gestionnaire / Coursier / Support)
 *      puis saisit les identifiants de sa compagnie.
 *   3. Si le rôle réel correspond au choix :
 *        company  → hub `/` (choix company / employee / org)
 *        employee → dash employé `/employee` uniquement
 *        support/org → console `/org`
 *      Sinon : déconnexion + message d'erreur (pas d'accès croisé).
 */
"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { homeForRole } from "@/lib/auth/routes";
import { getCurrentAccount } from "@/lib/sugu/queries";

export async function signIn(formData: FormData) {
  const email = String(formData.get("email") || "");
  const password = String(formData.get("password") || "");
  const persona = String(formData.get("persona") || "").trim();
  if (!email || !password) return { error: "Email et mot de passe requis." };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) return { error: "Identifiants invalides." };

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
    (expected === "support" && (role === "support" || role === "org")) ||
    (expected === "company" && role === "company");

  if (!ok) {
    await supabase.auth.signOut();
    if (persona === "employee") {
      return {
        error:
          "Ces identifiants ne correspondent pas à un compte coursier. Choisissez « Gestionnaire » ou « Support » ci-dessus.",
      };
    }
    if (persona === "org") {
      return {
        error:
          "Ces identifiants ne correspondent pas à un compte support. Choisissez « Gestionnaire » ou « Coursier » ci-dessus.",
      };
    }
    return {
      error:
        "Ces identifiants ne correspondent pas à un compte gestionnaire. Choisissez « Coursier » ou « Support » ci-dessus.",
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
