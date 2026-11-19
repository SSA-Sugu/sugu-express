/**
 * proxy.ts
 * Protects Sugu Express persona routes and refreshes the shared Supabase
 * auth session (same auth.users as Biolink → single linked account).
 *
 * Nouvelle logique d'entrée :
 *   · `/` non connecté → `/login` (le login s'affiche d'abord)
 *   · `/login` connecté → `/` (le hub / dash prend le relais)
 *   · `/company`, `/employee`, `/org` non connecté → `/login`
 *   · compte avec mot de passe temporaire → `/set-password` uniquement
 */
import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { needsPasswordSetup, SET_PASSWORD_PATH } from "@/lib/auth/password";

const PROTECTED_PREFIXES = ["/company", "/employee", "/org"];

export async function proxy(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://placeholder.supabase.co";
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "placeholder-anon-key";

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    db: { schema: "app_sugu" },
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  let user = null;
  try {
    const { data } = await supabase.auth.getUser();
    user = data.user;
  } catch {
    // Fallback
  }

  // Toute redirection doit conserver les cookies éventuellement rafraîchis par
  // getUser() : le refresh token Supabase est à usage unique, le perdre
  // déconnecterait l'utilisateur au milieu du parcours.
  const redirectTo = (pathname: string) => {
    const url = request.nextUrl.clone();
    url.pathname = pathname;
    url.search = "";
    const response = NextResponse.redirect(
      url,
      request.method === "GET" || request.method === "HEAD" ? 307 : 303
    );
    supabaseResponse.cookies.getAll().forEach(({ name, value, ...options }) => {
      response.cookies.set(name, value, options);
    });
    return response;
  };

  const path = request.nextUrl.pathname;
  const isRoot = path === "/";
  const isProtected = PROTECTED_PREFIXES.some((p) => path.startsWith(p));
  const isAuthRoute = path.startsWith("/login");
  const isSetPasswordRoute = path === SET_PASSWORD_PATH;
  const passwordSetupRequired = needsPasswordSetup(user);

  // Tant que le mot de passe temporaire n'est pas remplacé, une seule page
  // authentifiée est accessible. Cela couvre aussi les Server Actions des
  // pages /company, /employee et /org (elles passent par ce proxy).
  if (user && passwordSetupRequired && !isSetPasswordRoute) {
    return redirectTo(SET_PASSWORD_PATH);
  }

  if (isSetPasswordRoute) {
    if (!user) return redirectTo("/login");
    if (!passwordSetupRequired) return redirectTo("/");
    return supabaseResponse;
  }

  // Entrée app : `/` exige une session, sinon on affiche le login d'abord.
  if (isRoot && !user) return redirectTo("/login");
  if (isProtected && !user) return redirectTo("/login");
  if (isAuthRoute && user) return redirectTo("/");

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
