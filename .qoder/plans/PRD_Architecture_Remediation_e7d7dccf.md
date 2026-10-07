# PRD Architecture Remediation - Sugu Express

Scope confirmed: build everything inside Sugu Express (`app_sugu` + `lib/sugu` + `app` + `components`), and define typed integration contracts/adapters for the Sugu commerce side (OTP verification, payment release, merchant-return confirmation, ratings) WITHOUT editing `app_biolink`. OTP model: Sugu-owned, verified via callback contract.

Conventions honored: additive migrations only, each ends with `NOTIFY pgrst, 'reload schema';`; enum additions isolated in `DO $$ ... EXCEPTION WHEN duplicate_object` blocks; three-case DB error handling (`friendlyDbError`); service-role writes + RLS defense-in-depth; strict TS, ESLint `--max-warnings=0`.

## 1. Migration 005 - `supabase/migrations/005_prd_rules.sql`
Single additive migration. Sections:
- 1.1 Pricing/config: drop reliance on per-company pricing. Add `platform_settings`: `offer_window_minutes INT DEFAULT 2` (PRD 2-min), `max_distance_km NUMERIC DEFAULT 17.5`. Keep `platform_fee_per_delivery` (100 FCFA, FR-20). `per_km_rate`/`min_fee` on `delivery_companies` become deprecated (left in place, no longer read).
- 1.2 Company approval (FR-02): `delivery_companies.status TEXT DEFAULT 'pending' CHECK (status IN ('pending','approved','suspended'))`, plus `approved_at`, `suspended_at`.
- 1.3 Service zones (FR-03/07, BR-04): new table `company_service_zones(id, company_id FK, name, min_lat, min_lng, max_lat, max_lng, created_at)` with bbox containment helper `app_sugu.zone_covers(zone, lat, lng)`.
- 1.4 Geographic eligibility (FR-04, BR-03): helper `app_sugu.in_service_area(lat,lng)` using an Ouagadougou/Saaba bbox constant; helper `app_sugu.delivery_fee_for(distance_km)` returning 1000/1500/2000 or NULL over 17.5 km (unrounded tier selection).
- 1.5 Status machine (FR-11, W-03/05/06): `ALTER TYPE app_sugu.delivery_status ADD VALUE` for `'no_capacity'`, `'otp_pending_support'`, `'returned'`, `'incident'` (isolated DO blocks).
- 1.6 Dispatch offers (FR-08, BR-05, D-03): new table `delivery_offers(id, delivery_id FK, company_id FK, rank INT, score NUMERIC, offered_at, expires_at, response TEXT DEFAULT 'pending' CHECK (response IN ('pending','accepted','refused','expired')), responded_at)` + index `(delivery_id, rank)`.
- 1.7 OTP + payment release (FR-12/13, BR-09/10, D-05): on `deliveries` add `otp_verified_at TIMESTAMPTZ`, `otp_attempts INT DEFAULT 0`, `otp_locked_until TIMESTAMPTZ`, `payment_release_state TEXT DEFAULT 'held' CHECK (payment_release_state IN ('held','released','blocked'))`, `cash_collected BOOLEAN DEFAULT FALSE`. NO OTP value stored in app_sugu.
- 1.8 Incidents/return/Support (FR-15, BR-12/13): extend `delivery_incidents` with `type TEXT CHECK (type IN ('client_injoignable','client_absent_refus','marchand_indisponible','commande_incorrecte','otp_invalide','securite_vehicule','autre'))`, `status TEXT DEFAULT 'open' CHECK (status IN ('open','returned_to_merchant','resolved'))`, `resolved_by UUID`, `resolution_note TEXT`, `returned_at`, `merchant_confirmed_at`.
- 1.9 Cash reconciliation (FR-14, BR-14): new table `cash_reconciliations(id, company_id FK, delivery_id FK NULL, employee_id FK, expected_amount NUMERIC, received_amount NUMERIC, discrepancy_reason TEXT, status TEXT DEFAULT 'due' CHECK (status IN ('due','reconciled','discrepancy')), reconciled_by UUID, reconciled_at, created_at)` + indexes.
- 1.10 Ratings (FR-16): new table `delivery_ratings(id, delivery_id FK UNIQUE, employee_id FK, rating INT CHECK (rating BETWEEN 1 AND 5), comment TEXT, created_at)`.
- 1.11 Support role: `ALTER TYPE app_sugu.persona_role ADD VALUE 'support'` (isolated). Adjust `accounts_single_target` CHECK to allow `role='support'` with all-null targets.
- 1.12 RLS + grants for all new tables (company-scoped SELECT for manager, employee-scoped for courier, support full-read on incidents); `GRANT ALL ... TO authenticated, service_role`; end with `NOTIFY pgrst, 'reload schema';`.

## 2. Type layer
- `lib/supabase/types.ts`: extend `DeliveryStatus` union with the 4 new states; add `'support'` to `PersonaRole`; add Row/Insert/Update for `company_service_zones`, `delivery_offers`, `cash_reconciliations`, `delivery_ratings`; add new `deliveries` columns (otp/payment/cash); add new `delivery_incidents` columns; add `delivery_companies.status`; add `platform_settings.offer_window_minutes`/`max_distance_km`; register new enums.
- `types/sugu.ts`: remove `CompanyQuote`/per-km view usage; add `DeliveryCompanyStatus`, `IncidentType`, `IncidentStatus`, `PaymentReleaseState`, `OfferResponse`, `Rating`, `CashReconciliation`, `ServiceZone` view types; extend `Delivery` with new fields; update `DELIVERY_STATUS_LABELS` for new states (French); update `PlatformSettings`.

## 3. Pricing + eligibility engine - `lib/sugu/rules.ts` (new)
Pure, unit-testable functions (mirror of SQL helpers):
- `FEE_TIERS` constant and `deliveryFeeFor(distanceKm): { fee: number; tier: string } | null` (unrounded tier selection, null over 17.5).
- `haversineKm` reused from `geo.ts`; `distanceMerchantToClient(merchant, order)`.
- `inServiceArea(lat,lng)` Ouagadougou/Saaba bbox.
- `priceRequest(merchantLatLng, clientLatLng)` returning `{ eligible, distanceKm, fee, reason }` enforcing BR-02/03, FR-04/05/06.
- `lib/sugu/geo.ts`: mark `computeFee` deprecated; keep `haversineKm`/`roundXof`.
- `lib/sugu/queries.ts`: delete `getQuotesForOrder`/`CompanyQuote` import (per-company quotes contradict BR-02); `getPlatformSettings` defaults updated (offer_window_minutes 2).

## 4. Dispatch engine - `lib/sugu/dispatch.ts` (new)
- `rankCompanies(delivery)`: eligible = `status='approved'` AND zones cover BOTH merchant and client endpoints (BR-04, FR-07). Score = 0.40*available-courier-capacity + 0.30*pickup-proximity + 0.20*acceptance-speed + 0.10*reliability (documented signal sources; proximity is internal only, never client-facing - W-03 clarification).
- `offerToNextCompany(deliveryId)`: sequentially insert `delivery_offers` row with `expires_at = now + offer_window_minutes` (FR-08).
- `sweepExpiredOffers(deliveryId)`: mark past-deadline pending offers `expired` and advance to next rank; when all exhausted set delivery `status='no_capacity'` (BR-05, W-02/03 failure state).
- Expiry handled lazily on read + on manager action (no cron dependency in MVP; documented).

## 5. Manager actions - `lib/sugu/manager/actions.ts`
- Add `acceptRequest(deliveryId)` / `refuseRequest(deliveryId)` writing `delivery_offers.response` + timestamps, idempotent, then either bind company (accept) or `offerToNextCompany` (refuse). Replaces the current `assignCourier` pre-checks against `pending_company_confirm`.
- Keep `assignCourier` (binding assignment, BR-06) but require `response='accepted'` company state; `reassignCourier` allowed only before pickup (BR-07); `returnRequestToSugu` when no replacement (BR-07).
- Block reassign/cancel after `picked_up_at` (BR-08).
- Add `recordReconciliation(...)` (FR-14): expected vs received, discrepancy reason required on mismatch, marks reconciled.
- Add zone/approval-aware read helpers in `lib/sugu/manager/queries.ts`; replace `pending_company_confirm` filter with offer-based pending view.

## 6. Courier flow + OTP - `lib/sugu/employee/actions.ts`
- `advanceMission`: keep ordered checkpoints; the final `delivered` step now REQUIRES a valid OTP first (BR-09, FR-11). Add `submitDeliveryOtp(deliveryId, code)`:
  - enforce rate limit via `otp_attempts`/`otp_locked_until` (abuse control).
  - call Sugu contract `verifyDeliveryOtp(orderRef, code)` (section 10). On valid: set `otp_verified_at`, `cash_collected=true`, `payment_release_state='released'`, `status='delivered'`, restore `available=true`. On invalid: increment attempts, create `delivery_incidents(type='otp_invalide')`, set `status='otp_pending_support'`, `payment_release_state='held'` (BR-10/13 - no forced completion).
- `reportIssue(deliveryId, type, note)`: add typed incident (FR-15); return-to-merchant path sets `status='returned'` + `returned_at`, awaits merchant confirmation via contract.
- `sendEmployeeMessage`: enforce read-only when delivery is in a terminal state (`delivered`/`closed`/`returned`/`no_capacity`/`otp_pending_support` after incident) - FR-17, BR-16.
- Update `lib/sugu/employee/types.ts`: add OTP step/labels ("Saisir le code client"), incident types (French labels), new statuses in `MissionStep` derivation and `EmployeeStats` (add rating average).

## 7. Support surface - `lib/sugu/support/` (new) + `app/org` (existing route)
- `guard.ts`: `requireSupport()` (role `'support'`).
- `actions.ts`: `resolveOtpIncident(deliveryId, {release|block, reason})` recording actor/reason (BR-13, permission matrix), `confirmMerchantReturn(deliveryId)` via contract.
- Wire minimal Support incident list into existing `app/org` route (FR "minimal Support resolution is MVP scope").

## 8. Permission matrix - `lib/sugu/permissions.ts` (new)
Single source of truth mapping capability -> allowed roles, matching the PRD matrix (verify/suspend, configure zone/team, receive/accept offer, assign/reassign, confirm pickup/submit OTP, report/resolve incident, view reconciliation, messages, confirm return). Guards (`requireCompanyManager`, `requireEmployee`, `requireSupport`) consult it; server-side only, never CSS-hidden.

## 9. Ratings (FR-16)
- `delivery_ratings` written by Sugu via contract `submitRating`. Manager reads aggregate/history (`lib/sugu/manager/queries.ts`); courier sees own average in Profil. Not public.

## 10. Sugu integration contracts - `lib/sugu/integrations/` (new)
- `contracts.ts`: typed interfaces for the Sugu commerce side - `verifyDeliveryOtp(orderRef, code) -> {valid, releaseToken?}`, `releaseProductPayment(orderRef, releaseToken)`, `confirmMerchantReturn(orderRef)`, `submitRating(orderRef, rating, comment)`, `getMerchantStoreCoords(storeId)`.
- `adapter.ts`: env-gated implementation. When `SUGU_COMMERCE_URL`/key absent, a deterministic local adapter is used so `app_sugu` stays self-consistent and testable; real HTTP/RPC calls stubbed with clear TODO boundaries (no app_biolink edits). Documented as the seam where Sugu wires in.

## 11. UI wiring (French-first, premium green identity preserved)
- Manager: offer accept/refuse countdown (`components/company/demands-list.tsx` - currently 5-min; switch to `offer_window_minutes`=2), reconciliation view, zones/approval status, ratings column, incident/return visibility.
- Courier: OTP entry sheet on final step (`components/employee/mission/*`), typed incident sheet (`issue-sheet.tsx`), read-only thread state (`thread-view.tsx`), rating display in Profil.
- Merchant/org: minimal Support incident resolution list.

## 12. Seeds, docs, cleanup
- `scripts/seed-manager.mjs` / `seed-employee.mjs`: set `delivery_companies.status='approved'`, add a service zone covering the seeded endpoints, stop depending on `per_km_rate`/`min_fee` for pricing; seed an offer + OTP-verifiable delivery.
- Update `.planning/STATE.md` and add a short `docs` note mapping each FR/BR to its implementation location (traceability).
- Refresh project memory: pricing model change (tiers vs per-km), new tables, OTP/dispatch architecture, support role.

## Test Plan
- `npm run lint` (--max-warnings=0) and `npm run build` must pass; clear stale `.next` types if routes change.
- Unit (pure fns): `deliveryFeeFor` boundaries at 8 / 13 / 17.5 km; `inServiceArea` edges; `rankCompanies` weighting; `priceRequest` ineligibility reasons.
- Integration (against seeded DB): offer accept/refuse/expiry -> next rank -> `no_capacity`; assignment binding; OTP valid -> delivered + released; OTP invalid xN -> locked + `otp_pending_support` incident, payment stays held; post-pickup reassign blocked; reconciliation discrepancy requires reason; cross-tenant read/write denied; messaging read-only after terminal.
- Manual: run migration 005 in shared Supabase SQL editor, reseed, walk manager + courier + support flows end-to-end.

## Assumptions
- No PostGIS: zones/eligibility use bbox columns + SQL/TS helpers (documented; upgradeable to polygons later).
- Offer expiry is lazily swept on read/action in MVP (no pg_cron), matching "exact real-time transport is an architecture decision".
- Sugu-side OTP generation, payment hold, store coordinates, merchant-return and rating capture are consumed via the section-10 contracts; their real endpoints are out of this repo's scope and left as an env-gated seam.
- Deprecated `per_km_rate`/`min_fee` columns are retained (not dropped) to avoid breaking existing rows/seeds; they are simply no longer used for customer pricing.