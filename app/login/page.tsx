import { SuguLogo } from "@/components/brand/logo";
import LoginForm from "@/components/auth/LoginForm";

export const metadata = { title: "Connexion" };

export default function LoginPage() {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas px-4 py-12">
      <div className="w-full max-w-sm animate-fade-up">
        <div className="mb-8 flex flex-col items-center text-center">
          <SuguLogo size={44} wordmarkClassName="text-2xl" />
          <p className="mt-3 text-sm text-ink-soft">La livraison connectée à Biolink.</p>
        </div>

        <div className="rounded-3xl border border-border bg-surface p-8 shadow-card">
          <h1 className="text-h2 text-ink">Connexion</h1>
          <p className="mb-6 mt-1 text-sm text-ink-soft">
            Choisissez votre espace et connectez-vous avec vos identifiants unifiés.
          </p>
          <LoginForm />
        </div>

        <p className="mt-6 text-center text-caption text-ink-soft">
          Gestionnaires de société de livraison et coursiers Sugu Express.
        </p>
      </div>
    </main>
  );
}
