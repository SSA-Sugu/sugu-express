import { redirect } from "next/navigation";
import { getCurrentAccount } from "@/lib/sugu/queries";
import { homeForRole } from "@/lib/auth/routes";

export const metadata = { title: "Accueil" };

export default async function RootPage() {
  // Redirection directe par rôle (aucun hub) :
  //   · company     → dash gestionnaire `/company`
  //   · employee    → PWA `/employee`
  //   · support/org → console `/org`
  // Non connecté → `/login` (le proxy redirige déjà, ceinture + bretelles).
  let userId = "";
  let role: string | null = null;
  try {
    const current = await getCurrentAccount();
    userId = current.userId;
    role = (current.account?.role as string | null) ?? null;
  } catch {
    // Base non initialisée ou session illisible : on retombe sur le login
    // plutôt que de jeter vers error.tsx.
    redirect("/login");
  }

  if (!userId) redirect("/login");
  redirect(homeForRole(role as never));
}

