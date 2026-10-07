/**
 * lib/auth/actions.ts
 * Authentification PARTAGÉE avec Biolink (même Supabase, même auth.users).
 * Un seul compte lié : on se connecte avec ses identifiants Biolink, et la
 * persona (marchand / société / employé / organisation) est donnée par la
 * ligne `app_sugu.accounts`.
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
  // compte dans `app_sugu.accounts`. L'autorisation finale reste appliquée par
  // le garde de chaque espace ; ce contrôle évite seulement d'envoyer un
  // coursier vers le tableau de bord gestionnaire (et inversement).
  const { account } = await getCurrentAccount();
  const role = account?.role ?? null;

  if (persona === "employee" && role !== "employee") {
    return {
      error:
        "Ces identifiants ne correspondent pas à un compte coursier. Choisissez « Gestionnaire » ci-dessus.",
    };
  }
  if (persona === "company" && role !== "company") {
    return {
      error:
        "Ces identifiants ne correspondent pas à un compte gestionnaire. Choisissez « Coursier » ci-dessus.",
    };
  }

  // Routage par persona : livreur → PWA /employee, sinon → tableau de bord /company.
  redirect(homeForRole(role));
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
