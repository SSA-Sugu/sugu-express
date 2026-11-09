import Link from "next/link";
import { ArrowLeft, Headset } from "lucide-react";
import { SuguLogo } from "@/components/brand/logo";
import LoginForm from "@/components/auth/LoginForm";
import { getSupportWhatsappNumber } from "@/lib/sugu/support/queries";
import { contactSupportMessage, whatsappLink } from "@/lib/sugu/support/whatsapp";

export const metadata = { title: "Connexion" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ espace?: string }>;
}) {
  // Numéro WhatsApp Business du support (configuré par le dev principal).
  // Ne jette jamais : sans numéro, la page reste utilisable.
  const [{ espace }, supportWhatsapp] = await Promise.all([
    searchParams,
    getSupportWhatsappNumber(),
  ]);
  const supportMode = espace === "support";
  const supportHref = whatsappLink(
    supportWhatsapp,
    contactSupportMessage("je n'ai pas encore d'accès à Sugu Express.")
  );

  return (
    <main className="grid min-h-dvh place-items-center bg-canvas px-4 py-12">
      <div className="w-full max-w-sm animate-fade-up">
        <div className="mb-8 flex flex-col items-center text-center">
          <SuguLogo size={44} wordmarkClassName="text-2xl" />
          <p className="mt-3 text-sm text-ink-soft">La livraison connectée à Biolink.</p>
        </div>

        <div className="rounded-3xl border border-border bg-surface p-8 shadow-card">
          <h1 className="text-h2 text-ink">
            {supportMode ? "Connexion Support" : "Connexion"}
          </h1>
          <p className="mb-6 mt-1 text-sm text-ink-soft">
            {supportMode
              ? "Accès réservé aux comptes Sugu Operations. Utilisez les identifiants qui vous ont été remis."
              : "Choisissez votre espace et connectez-vous avec les identifiants qui vous ont été remis."}
          </p>
          <LoginForm
            key={supportMode ? "support" : "login"}
            initialPersona={supportMode ? "org" : undefined}
          />
        </div>

        <footer className="mt-6 space-y-3 text-center">
          <p className="text-caption text-ink-soft">
            Application interne Sugu Express — accès sur invitation uniquement.
          </p>

          {supportMode ? (
            <>
              {supportHref ? (
                <a
                  href={supportHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-border bg-surface px-5 text-caption font-semibold text-ink shadow-xs transition-colors hover:bg-sand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/30"
                >
                  <Headset className="size-4" />
                  Contacter le support
                </a>
              ) : (
                <p className="text-[11px] text-ink-soft">
                  Le numéro WhatsApp du support n&apos;est pas encore configuré.
                </p>
              )}

              <Link
                href="/login"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-soft/70 transition-colors hover:text-ink-soft"
              >
                <ArrowLeft className="size-3.5" />
                Retour à la connexion
              </Link>
            </>
          ) : (
            <Link
              href="/login?espace=support"
              aria-label="Accès Support"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-soft/60 underline-offset-4 transition-colors hover:text-ink-soft hover:underline"
            >
              <Headset className="size-3.5" />
              Support
            </Link>
          )}
        </footer>
      </div>
    </main>
  );
}
