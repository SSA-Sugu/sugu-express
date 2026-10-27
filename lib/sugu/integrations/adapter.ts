/**
 * lib/sugu/integrations/adapter.ts
 * Implémentation du contrat `SuguCommerce` avec bascule pilotée par l'environnement.
 *
 * Deux modes :
 *   · DISTANT : si `SUGU_COMMERCE_URL` (+ `SUGU_COMMERCE_KEY`) est défini, chaque
 *     méthode appelle l'API commerce Sugu (POST JSON). C'est le mode production :
 *     la vérification OTP et la libération du paiement produit sont détenues par
 *     Sugu (BR-10, FR-12).
 *   · LOCAL : sinon, un adaptateur déterministe permet à app_sugu de rester
 *     auto-cohérent et testable sans la couche Sugu :
 *       - OTP : valide uniquement si `SUGU_DEV_VALID_OTP` est défini et
 *         correspond. Sans cette variable, le code est refusé (fail-closed).
 *         En production sans `SUGU_COMMERCE_URL`, l'adaptateur local est
 *         interdit. La valeur OTP n'est jamais persistée (BR-13).
 *       - Coordonnées marchand : lues dans `app_sugu.merchants`.
 *
 * Cette couture est le point d'entrée où Sugu se branche ; aucune écriture dans
 * app_biolink n'est effectuée ici.
 */
import { createServiceClient } from "@/lib/supabase/service-client";
import type {
  SuguCommerce,
  OtpVerificationResult,
  PaymentReleaseResult,
  MerchantStoreCoords,
} from "./contracts";

const COMMERCE_URL = process.env.SUGU_COMMERCE_URL?.replace(/\/$/, "") ?? "";
const COMMERCE_KEY = process.env.SUGU_COMMERCE_KEY ?? "";
const IS_REMOTE = COMMERCE_URL.length > 0;

/** Appel POST JSON vers l'API commerce Sugu (mode distant). */
async function callSugu<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${COMMERCE_URL}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(COMMERCE_KEY ? { authorization: `Bearer ${COMMERCE_KEY}` } : {}),
    },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Sugu commerce ${path} → HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

/** Mode d'exécution de l'application (Next.js NODE_ENV). */
const NODE_ENV = process.env.NODE_ENV ?? "development";
const IS_PRODUCTION = NODE_ENV === "production";

/**
 * Garde de production : refuse l'adaptateur local quand SUGU_COMMERCE_URL
 * n'est pas configuré en production. Une mise en production où cette variable
 * manque ou est mal orthographiée doit échouer fermé (fail-closed), jamais
 * accepter un code deviné.
 */
function assertProductionGuard(): void {
  if (IS_PRODUCTION && !IS_REMOTE) {
    throw new Error(
      "Sugu commerce adaptateur local interdit en production : définissez SUGU_COMMERCE_URL (+ SUGU_COMMERCE_KEY) pour déléguer à l'API commerce Sugu."
    );
  }
}

/** Adaptateur local déterministe (développement / tests, couche Sugu absente). */
const localAdapter: SuguCommerce = {
  async verifyDeliveryOtp(_orderRef, code): Promise<OtpVerificationResult> {
    assertProductionGuard();
    const expected = process.env.SUGU_DEV_VALID_OTP;
    const trimmed = code.trim();
    if (expected) {
      return trimmed === expected
        ? { valid: true, releaseToken: `local-release:${Date.now()}` }
        : { valid: false, reason: "invalid_code" };
    }
    // Aucun code de dev configuré : refus par défaut (fail-closed). Jamais
    // d'acceptation inconditionnelle d'un code à 6 chiffres.
    return { valid: false, reason: "invalid_code" };
  },
  async releaseProductPayment(): Promise<PaymentReleaseResult> {
    assertProductionGuard();
    const expected = process.env.SUGU_DEV_VALID_OTP;
    if (expected || !IS_PRODUCTION) {
      return { released: true };
    }
    return { released: false, reason: "local_adapter_disabled" };
  },
  async confirmMerchantReturn(): Promise<{ confirmed: boolean }> {
    assertProductionGuard();
    return { confirmed: false };
  },
  async submitRating(): Promise<{ recorded: boolean }> {
    assertProductionGuard();
    return { recorded: false };
  },
  async getMerchantStoreCoords(biolinkStoreId): Promise<MerchantStoreCoords | null> {
    const admin = createServiceClient();
    const { data } = await admin
      .from("merchants")
      .select("lat, lng")
      .eq("biolink_store_id", biolinkStoreId)
      .maybeSingle();
    if (!data) return null;
    return { lat: data.lat ?? null, lng: data.lng ?? null };
  },
};

/** Adaptateur distant (production) : délègue à l'API commerce Sugu. */
const remoteAdapter: SuguCommerce = {
  async verifyDeliveryOtp(orderRef, code): Promise<OtpVerificationResult> {
    try {
      return await callSugu<OtpVerificationResult>("/delivery/otp/verify", { orderRef, code });
    } catch {
      return { valid: false, reason: "upstream_error" };
    }
  },
  async releaseProductPayment(orderRef, releaseToken): Promise<PaymentReleaseResult> {
    try {
      return await callSugu<PaymentReleaseResult>("/delivery/payment/release", { orderRef, releaseToken });
    } catch {
      return { released: false, reason: "upstream_error" };
    }
  },
  async confirmMerchantReturn(orderRef): Promise<{ confirmed: boolean }> {
    try {
      return await callSugu<{ confirmed: boolean }>("/delivery/return/confirm", { orderRef });
    } catch {
      return { confirmed: false };
    }
  },
  async submitRating(orderRef, rating, comment): Promise<{ recorded: boolean }> {
    try {
      return await callSugu<{ recorded: boolean }>("/delivery/rating", { orderRef, rating, comment });
    } catch {
      return { recorded: false };
    }
  },
  async getMerchantStoreCoords(biolinkStoreId): Promise<MerchantStoreCoords | null> {
    try {
      return await callSugu<MerchantStoreCoords | null>("/merchant/store-coords", { biolinkStoreId });
    } catch {
      return null;
    }
  },
};

/** Adaptateur actif selon l'environnement. En production, l'adaptateur local
 * est interdit : sans SUGU_COMMERCE_URL, l'application échoue fermé plutôt
 * que d'accepter un code OTP deviné. */
export const suguCommerce: SuguCommerce = (() => {
  if (!IS_REMOTE && IS_PRODUCTION) {
    assertProductionGuard();
  }
  return IS_REMOTE ? remoteAdapter : localAdapter;
})();

/** `true` quand la couche commerce Sugu distante est configurée. */
export const isSuguCommerceRemote = IS_REMOTE;
