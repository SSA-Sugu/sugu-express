import { redirect } from "next/navigation";
import { KeyRound, LogOut } from "lucide-react";
import { SuguLogo } from "@/components/brand/logo";
import SetPasswordForm from "@/components/auth/SetPasswordForm";
import { createClient } from "@/lib/supabase/server";
import { needsPasswordSetup } from "@/lib/auth/password";
import { isInternalCourierEmail } from "@/lib/auth/courier-email";
import { signOut } from "@/lib/auth/actions";

export const metadata = { title: "Créer mon mot de passe" };

/**
 * app/set-password/page.tsx
 * Écran de première connexion d'un compte créé avec un mot de passe
 * temporaire (gestionnaire par le Support, coursier par son gestionnaire).
 * La page n'est accessible qu'avec une session portant le drapeau ; le proxy
 * bloque toutes les autres routes dans ce cas.
 */
export default async function SetPasswordPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");
  if (!needsPasswordSetup(user)) redirect("/");

  return (
    <main className="grid min-h-dvh place-items-center bg-canvas px-4 py-12">
      <div className="w-full max-w-md animate-fade-up">
        <div className="mb-8 flex flex-col items-center text-center">
          <SuguLogo size={44} wordmarkClassName="text-2xl" />
          <p className="mt-3 text-sm text-ink-soft">La livraison connectée à Biolink.</p>
        </div>

        <div className="rounded-3xl border border-border bg-surface p-8 shadow-card">
          <span className="mb-4 flex size-11 items-center justify-center rounded-2xl bg-leaf-soft text-leaf-deep">
            <KeyRound className="size-5" />
          </span>
          <h1 className="text-h2 text-ink">Créez votre mot de passe</h1>
          <p className="mt-1 text-sm text-ink-soft">
            Votre compte a été créé avec un mot de passe temporaire. Choisissez maintenant
            votre mot de passe personnel pour continuer.
          </p>

          <SetPasswordForm
            email={isInternalCourierEmail(user.email) ? "Votre compte coursier" : (user.email ?? "")}
          />
        </div>

        <form action={signOut} className="mt-6 text-center">
          <button
            type="submit"
            className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-soft/70 transition-colors hover:text-ink-soft"
          >
            <LogOut className="size-3.5" />
            Se déconnecter
          </button>
        </form>
      </div>
    </main>
  );
}
