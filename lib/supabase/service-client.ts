import { createClient } from "@supabase/supabase-js";

export function createServiceClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: { persistSession: false },
      db: { schema: "app_sugu" },
    }
  );
}

// Client service-role pointé sur le schéma Biolink — utilisé UNIQUEMENT pour
// les pas d'intégration (marquer la commande Biolink livrée, lire le profil
// boutique). Ne jamais l'exposer au navigateur.
export function createBiolinkServiceClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: { persistSession: false },
      db: { schema: "app_biolink" },
    }
  );
}
