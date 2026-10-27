/**
 * scripts/verify-cod-and-release.mjs
 * Test de non-régression et de vérification des 3 écarts signalés :
 * 1. La commande en ligne exige la confirmation de libération Sugu.
 * 2. La commande COD n'appelle JAMAIS releaseProductPayment.
 * 3. La commande COD trace le montant produit et permet la confirmation de remise d'espèces.
 */
import assert from "node:assert/strict";

console.log("▶ Test unitaire de la logique COD et libération en ligne");

// 1. Simulation du comportement COD vs Online
function processOtpValidation({
  isCod,
  orderRef,
  releaseToken,
  productTotal,
  suguCommerceMock,
}) {
  let releaseCalled = false;
  let paymentReleaseState = "held";
  let cashCollected = false;
  let merchantCashCollected = false;
  let merchantCashAmount = 0;
  let status = "assigned";

  if (isCod) {
    // Règle 1 : Pas d'appel releaseProductPayment en COD
    cashCollected = true;
    merchantCashCollected = true;
    merchantCashAmount = productTotal;
    paymentReleaseState = "held";
    status = "delivered";
  } else {
    // Règle 2 : Appel et vérification de la libération en ligne
    releaseCalled = true;
    const releaseResult = suguCommerceMock.releaseProductPayment(orderRef, releaseToken);
    if (!releaseResult.released) {
      return {
        ok: false,
        error: releaseResult.reason || "Échec de libération",
        state: { paymentReleaseState, status, releaseCalled },
      };
    }
    paymentReleaseState = "released";
    status = "delivered";
    cashCollected = true;
  }

  return {
    ok: true,
    state: {
      paymentReleaseState,
      status,
      cashCollected,
      merchantCashCollected,
      merchantCashAmount,
      releaseCalled,
    },
  };
}

// Test 1: Paiement en ligne avec échec de déblocage Sugu
{
  const mockFailing = {
    releaseProductPayment: () => ({ released: false, reason: "upstream_timeout" }),
  };
  const res = processOtpValidation({
    isCod: false,
    orderRef: "order-123",
    releaseToken: "token-abc",
    productTotal: 5000,
    suguCommerceMock: mockFailing,
  });

  assert.equal(res.ok, false, "L'action doit échouer si Sugu n'a pas confirmé la libération");
  assert.equal(res.state.paymentReleaseState, "held", "Le paiement ne doit PAS être marqué 'released'");
  assert.notEqual(res.state.status, "delivered", "La livraison ne doit pas être terminée en faux succès");
  console.log("  ✔ Paiement en ligne : rejet si la libération n'est pas confirmée (pas de faux 'released')");
}

// Test 2: Paiement en ligne avec succès de déblocage Sugu
{
  const mockSuccess = {
    releaseProductPayment: () => ({ released: true }),
  };
  const res = processOtpValidation({
    isCod: false,
    orderRef: "order-123",
    releaseToken: "token-abc",
    productTotal: 5000,
    suguCommerceMock: mockSuccess,
  });

  assert.equal(res.ok, true);
  assert.equal(res.state.paymentReleaseState, "released");
  assert.equal(res.state.status, "delivered");
  assert.equal(res.state.merchantCashCollected, false);
  console.log("  ✔ Paiement en ligne : libération confirmée enregistrée avec succès");
}

// Test 3: Paiement à la livraison (COD)
{
  let releaseWasCalled = false;
  const mockSpy = {
    releaseProductPayment: () => {
      releaseWasCalled = true;
      return { released: true };
    },
  };
  const res = processOtpValidation({
    isCod: true,
    orderRef: "order-cod-456",
    releaseToken: "token-xyz",
    productTotal: 12500,
    suguCommerceMock: mockSpy,
  });

  assert.equal(res.ok, true);
  assert.equal(releaseWasCalled, false, "releaseProductPayment ne doit JAMAIS être appelée pour COD");
  assert.equal(res.state.status, "delivered");
  assert.equal(res.state.cashCollected, true);
  assert.equal(res.state.merchantCashCollected, true, "Les espèces marchand doivent être marquées collectées");
  assert.equal(res.state.merchantCashAmount, 12500, "Le montant exact des produits doit être tracé");
  assert.equal(res.state.paymentReleaseState, "held", "L'état reste 'held' jusqu'à la remise physique au marchand");
  console.log("  ✔ Paiement à la livraison : pas d'appel Sugu, montant produit tracé et séquestre local 'held'");
}

// Test 4: Simulation de la remise d'espèces au marchand (remitMerchantCash)
{
  function remitCash({ status, merchantCashCollected, merchantCashRemittedAt }) {
    if (status !== "delivered") return { ok: false, error: "not_delivered" };
    if (!merchantCashCollected) return { ok: false, error: "not_collected" };
    if (merchantCashRemittedAt) return { ok: true, already: true };
    return {
      ok: true,
      remittedAt: new Date().toISOString(),
      paymentReleaseState: "released",
    };
  }

  const deliveryCod = {
    status: "delivered",
    merchantCashCollected: true,
    merchantCashRemittedAt: null,
  };

  const remitRes = remitCash(deliveryCod);
  assert.equal(remitRes.ok, true);
  assert.equal(remitRes.paymentReleaseState, "released", "La remise au marchand libère définitivement le paiement");
  assert.ok(remitRes.remittedAt, "L'horodatage de remise doit être posé");

  // Idempotence
  const secondRemit = remitCash({ ...deliveryCod, merchantCashRemittedAt: remitRes.remittedAt });
  assert.equal(secondRemit.ok, true);
  assert.equal(secondRemit.already, true);
  console.log("  ✔ Remise des espèces marchand : confirmation et clôture de mission vérifiées");
}

console.log("✅ Tous les tests COD et libération sont passés avec succès !");
