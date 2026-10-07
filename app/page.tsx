import { redirect } from "next/navigation";
import { getCurrentAccount } from "@/lib/sugu/queries";
import { homeForRole } from "@/lib/auth/routes";

export default async function RootPage() {
  const { userId, account } = await getCurrentAccount();
  if (!userId) redirect("/login");
  // Routage par persona ; le garde de chaque espace refuse côté serveur les
  // comptes qui n'ont pas le rôle attendu.
  redirect(homeForRole(account?.role));
}
