# Project: Sugu Express

## Core Value

Connect paid, delivery-flagged Biolink orders to third-party delivery companies so
merchants get their goods delivered — priced, assigned, and confirmed — with zero
manual re-entry, using one shared account.

## What it is

A delivery-marketplace sub-app of the Biolink platform. Four personas/surfaces:

| Persona            | Surface        | Form factor |
|--------------------|----------------|-------------|
| Merchant           | `/merchant`    | mobile-app  |
| Delivery employee  | `/employee`    | mobile-app  |
| Delivery company   | `/company`     | web dashboard |
| Sugu Express org   | `/org`         | web dashboard |

## Integration with Biolink (decisions)

- **Order sync:** Postgres trigger on `app_biolink.orders` (same pattern as
  `notify_payment_received`). Fires when `status='paid' AND delivery_type='delivery'`,
  upserts into `app_sugu.orders` idempotently on `biolink_order_id`.
- **Shared login:** same Supabase project → same `auth.users`. Merchant = existing
  `auth.uid()` (Biolink profile). Company/employee = new auth users with a role row in
  `app_sugu.accounts`.
- **Review reuse:** marking a delivery `delivered` flips the Biolink order to
  `delivered` (service-role), which unlocks Biolink's existing review flow. No new UI.

## Data model (schema `app_sugu`)

- `merchants` (id, biolink_store_id, name, contact, status)
- `orders` (id, biolink_order_id, merchant_id, recipient_name, recipient_phone,
  lat, lng, fulfillment_type, payment_status)
- `deliveries` (id, order_id, distance_km, computed_fee, delivery_company_id,
  delivery_employee_id nullable, status, requested_at, confirmed_at, delivered_at)
  - status: requested → pending_company_confirm → assigned → delivered → closed
- `delivery_companies` (id, name, contact, lat, lng, per_km_rate, min_fee default 1000,
  monthly_invoice_total)
- `delivery_employees` (id, company_id, name, contact, deliveries_completed)
- `accounts` (auth user → persona role mapping)
- `platform_settings` (confirm_window_minutes default 5, platform_fee_per_delivery 100)

**Naming discipline:** `merchant` = the delivery employee's client (Biolink store).
`recipient`/`end_customer` = the person receiving the parcel, paying the fee at drop-off.
These are never collapsed into a single "client" concept.

## Business rules

1. Sync only paid AND delivery-flagged orders (not pickup).
2. Fee per company = max(distance_km × per_km_rate, min_fee); sorted cheapest first.
3. Company has a configurable window (default 5 min) to confirm, else the request
   expires and reverts to unassigned so the merchant can pick another.
4. Dispatch to an employee is a company-level dashboard decision (no employee accept).
5. Employee collects fee in cash from recipient, taps "Delivered" → merchant notified.
6. Platform revenue = flat 100 XOF per completed delivery, accrued to the company,
   tallied monthly. Running tally, no payment gateway.
7. Ratings reuse Biolink's existing review system.

## Out of scope (v1)

Live GPS tracking, offline/sync queues, in-app payments/wallet, a new review UI,
a new auth system, per-employee dispatch/broadcast.

## Key Decisions

| # | Decision | Rationale |
|---|----------|-----------|
| 1 | Shared Supabase project, new `app_sugu` schema | Enables true single account + trigger sync |
| 2 | Trigger-based order sync (not webhook/queue) | Matches Biolink's existing trigger convention |
| 3 | Ardoise `#3A3F44`, Ivoire `#F5F1E8` defaults | Tokens don't exist in Biolink |
| 4 | Haversine distance, company lat/lng | Biolink `profiles.location` is free text |
| 5 | Leaflet for maps (dynamic, ssr:false) | Smallest addition; Biolink has no map lib |
| 6 | French UI | Matches Biolink `lang="fr"` |

## Constraints / Conventions inherited from Biolink

- Stack: Next.js 16 + Supabase + Tailwind v4 `@theme` + Server Actions.
- Three supabase clients (server/browser/service) with `db.schema` pinned.
- RLS on; writes via service-role Server Actions gated by capability checks.
- French copy throughout.
