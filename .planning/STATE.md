# Project State

## Project Reference
See: .planning/PROJECT.md (updated 2026-08-14)
**Core value:** Paid, delivery-flagged Biolink orders flow into Sugu Express with zero re-entry, on one shared account.
**Current focus:** Employee (courier) PWA « Espace livreur » — fresh build of the 4-tab mobile app at `/employee`.

## Current Position
Phase: PRD architecture remediation + order-intake bridge — complete
Plan: PRD_Architecture_Remediation_e7d7dccf (all 12 sections) + courier/support/UI/seeds + migration 006 (order intake)
Status: Code complete — `tsc --noEmit` clean, `eslint --max-warnings=0` clean, `next build` OK (16 routes). Awaiting migration 006 in Supabase then `npm run seed:order`.
Last activity: 2026-09-29 — closed the Biolink → Express intake gap: migration 006 (deferred history FKs prerequisite fix, merchant GPS sync, product/cash split, `intake_order` + trigger), `dispatch#sweepPendingDispatch`/`sweepExpiredOffersGlobal` wired into `/company` + `/org`, new `scripts/seed-order.mjs` (`npm run seed:order`) creating a paid order end-to-end, docs/TRACEABILITY updated.
Progress: [██████████] 100%

## Accumulated Context

### Decisions — design system (current)
- Green-only palette (supersedes the earlier petrol/orange v3.1 direction): forest `#064e3b` / leaf `#16a34a` on cool ivory `#f7f9f8`; destructive red `#dc2626` for incidents/errors only. No orange/coral/amber anywhere.
- Plus Jakarta Sans, rounded-3xl cards, soft shadows, CSS spring animations; `prefers-reduced-motion` respected.

### Decisions — employee PWA
- **Fresh build** in `app/employee` + `components/employee` (both were empty). Reuses the manager-module conventions: `guard → queries/actions → mock → AuthDenied`.
- **4 bottom-nav tabs exactly** (no 5th): Missions `/employee` · Clients `/employee/clients` · Messages `/employee/messages` · Profil `/employee/profil`. Conversation detail `/employee/messages/[conversationId]` and client/issue/nav sheets are supporting screens, not tabs.
- **Mission step is DERIVED from auditable timestamps, never stored**: `confirmed_at → route_to_pickup_at → picked_up_at → route_to_client_at → delivered_at` (last three added by migration 004). `advanceMission` enforces server-side ordering (pickup cannot be skipped), is idempotent, and on the final step sets `status='delivered'` (existing trigger stamps `delivered_at` + increments `deliveries_completed`) and restores `available=true`.
- **Chat reuse**: `express_conversations.kind` (`merchant`|`client`) + unique `(merchant_id, employee_id, delivery_id, kind)`; `express_sender` gains `client`. Unread dot = last inbound message newer than a per-conversation `lastSeen` cursor in localStorage (`lib/pwa/chat-seen.ts`) — no read-cursor schema added.
- **Privacy shaped server-side**: recipient phone exposed ONLY while the mission is `assigned`; the Clients/Messages UI renders contact actions solely when that data is present (never hidden-by-CSS).
- **Demo fallback is ERROR-ONLY** (`withDemoValue`, `EMPLOYEE_DEMO_FALLBACK`, `NEXT_PUBLIC_EMPLOYEE_DEMO_FALLBACK`): a real empty result stays empty — no fake delivery is ever shown to a courier. Guard stays strict.
- **Offline safety**: hand-rolled `public/sw.js` (precache shell, network-first navigations with cache fallback, cache-first static, GET same-origin only) + `lib/pwa/outbox.ts` localStorage queue for checkpoints; a tap while offline shows « En attente de synchronisation » and replays through the same server action on reconnect. Never claims success before the server confirms.
- **No map/GPS provider keys** → neutral route preview + Google Maps / Waze deep links (universal URLs with lat/lng fallback). No fabricated ETA, distance, or address.
- **Auth routing**: `homeForRole(role)` (employee → `/employee`, else `/company`) in `lib/auth/routes.ts`; `signIn` + `app/page.tsx` redirect by role; `proxy.ts` `PROTECTED_PREFIXES` += `/employee`.
- **Zero changes to `/company` (manager) screens or logic.**

### Decisions — data & migrations
- Shared Supabase project + `app_sugu` schema; trigger-based order sync; all writes via service-role server actions.
- Migration 004 (`supabase/migrations/004_employee_pwa.sql`) is additive only: 3 delivery checkpoint timestamps + CHECK ordering constraint, `delivery_incidents` table + RLS, `express_conversations.kind`, `express_sender` + `'client'`. Ends with `NOTIFY pgrst, 'reload schema';`.
- Migration 005 (`supabase/migrations/005_prd_rules.sql`) is additive only: tiered pricing + service area (FR-04/05/06), company approval (FR-02), service zones with double-endpoint matching (FR-03/07, BR-04), sequential 2-min dispatch offers (FR-08, BR-05), OTP + payment-release state (FR-12/13, BR-09/10 — OTP value NEVER stored), typed incidents + return + Support resolution (FR-15, BR-12/13), cash reconciliation (FR-14), ratings (FR-16), `support` persona + full RLS/grants. Ends with `NOTIFY pgrst, 'reload schema';`.
- Migration 006 (`supabase/migrations/006_order_intake.sql`) closes the Biolink → Express intake gap: §6.0 makes the two Biolink history FKs DEFERRABLE INITIALLY DEFERRED (their triggers are BEFORE INSERT and wrote the child row before the parent existed → `23503`; the shared DB had 0 orders and 0 deliveries, so neither Biolink checkout nor delivery request could ever succeed); §6.1–6.2 add `app_sugu.orders.product_total`/`delivery_cash` and sync the merchant GPS pin from `app_biolink.profiles`; §6.3 adds `app_sugu.intake_order()` + `trg_on_order_synced` (paid delivery order → mission `requested`, priced by `haversine_km`/`delivery_fee_for`, payment `held`, idempotent); §6.4–6.5 backfill + grants + `NOTIFY`.
- **Dispatch is now a closed loop**: `app_sugu.deliveries` in `requested` is dispatched by `dispatch#sweepPendingDispatch()` (ranked first offer) and advanced by `dispatch#sweepExpiredOffersGlobal()` — both called lazily on read of `/company` and `/org` (no cron in MVP). SQL never ranks companies: D-03 weighting lives only in `lib/sugu/dispatch.ts`.
- Order intake chain: Biolink order `paid`+`delivery` → `app_biolink.trg_sugu_sync_delivery_order` → `app_sugu.orders` (+ merchant GPS) → `app_sugu.trg_on_order_synced` → mission `requested` → lazy sweep → offer → manager accept/assign.
- `routeForRole` / `homeForRole` live in `lib/auth/routes.ts` (a "use server" file may only export async functions — routes.ts is a pure module). Support (`support`/`org`) routes to `/org`.
- Pricing is now tiered (1000/1500/2000 from straight-line merchant→client distance, unrounded) — `per_km_rate`/`min_fee` are deprecated and never read. Dispatch = ranked sequential offers (40/30/20/10) to `approved` companies whose zones cover BOTH endpoints; lazy expiry sweep on dashboard read (no cron in MVP). OTP release OR audited Support release are the only payment-release paths; return-to-merchant closes the mission as `returned` pending merchant confirmation.
- Root layout `dynamic = "force-dynamic"`; every authenticated page repeats it.

### Blockers/Concerns
- **Migration 006 must be run in the shared Supabase SQL editor before any order can be created.** Its §6.0 is the prerequisite that unblocks Biolink itself: the shared DB currently holds 0 orders and 0 deliveries because `app_biolink.order_status_history` / `delivery_history` FKs are non-deferrable while their triggers are BEFORE INSERT (verified: `23503`, code `order_status_history_order_id_fkey`). Until then, both Biolink checkout and `npm run seed:order` fail with an explicit message pointing at §6.0.
- `npm run seed:order` creates the paid test order end-to-end (test store `boutique@sugu.test` with a GPS pin in Ouagadougou, client + address ~4 km away → 1 000 FCFA tier, order `paid`+`delivery`, OTP printed). Run it *after* migration 006; then open `/company` — the lazy sweep turns the `requested` mission into a 2-minute offer.
- Test courier: `node scripts/seed-employee.mjs [email] [password]` (creates auth user + `delivery_employees` row + `accounts` role=`employee`; attaches to an existing company so the courier appears in the manager fleet). Env: `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`.
- Optional support coordinates for the « Aide & support » sheet: `NEXT_PUBLIC_SUGU_SUPPORT_PHONE` / `NEXT_PUBLIC_SUGU_SUPPORT_EMAIL` (absent → honest fallback, no fake number).
- `.env.local` holds real shared-project keys (never committed; `.gitignore` covers it).
- Repo: https://github.com/natanaelyaogo-design/Sugu-express.git (main).
- Biolink safety: zero SQL changes, zero `app_biolink` writes; all writes via service-role server actions.

## Session Continuity
Last session: 2026-10-03
Stopped at: merchant-only courier chat (in-app thread = boutique, recipient = phone call only) + no-bike fleet (moto displayed, car optional in model) applied across types, queries, actions, components; migration 007 written (client threads merged into merchant thread with no message loss, vehicle CHECK moto/car); tsc clean, next build OK (16 routes).
Remaining before pilot: run supabase/migrations/006_order_intake.sql THEN 007_vehicles_and_chat.sql in the Supabase SQL editor, npm run seed:order, walk manager -> courier (OTP) -> support -> reconciliation.
Blockers: migrations 006/007 not yet applied.
