# Roadmap: Sugu Express

## Overview

Build a delivery-marketplace sub-app on top of Biolink: shared Supabase project,
trigger-based order sync, shared login, then four surfaces (merchant app, employee
app, company dashboard, org dashboard) on the Ardoise/Ivoire design system.

## Phases

- [x] **Phase 1: Foundation** - App scaffold, design tokens, supabase clients, GSD docs
- [x] **Phase 2: Data model & backend** - `app_sugu` schema, order-sync trigger, lifecycle actions
- [x] **Phase 3: Merchant app** - Map, Orders (request delivery), Chat, Profile
- [x] **Phase 4: Employee app** - Clients map, Chat, Deliveries, Profile
- [x] **Phase 5: Company dashboard** - Traffic, employees, rates, monthly invoice
- [x] **Phase 6: Org dashboard** - Cross-company traffic, active deliveries, invoicing

## Phase Details

### Phase 1: Foundation
**Goal**: Runnable Next.js app mirroring Biolink conventions, with Ardoise/Ivoire tokens.
**Depends on**: Nothing
**Success Criteria**:
  1. App boots with French layout and shared Supabase clients.
  2. Ardoise/Ivoire/black/white tokens + rounded/soft-shadow primitives exist.
**Plans**: 1 plan

### Phase 2: Data model & backend
**Goal**: Schema, order-sync trigger, and the delivery lifecycle as server actions.
**Depends on**: Phase 1
**Success Criteria**:
  1. A paid+delivery Biolink order auto-appears in `app_sugu.orders`.
  2. Fee = max(distance × per_km_rate, min_fee), sorted cheapest first.
  3. Confirm window expiry reverts a delivery to unassigned.
**Plans**: 2 plans (migration, actions/queries)

### Phase 3: Merchant app
**Goal**: Merchant persona surfaces.
**Depends on**: Phase 2
**Success Criteria**:
  1. Map shows partner companies with popup + employee profiles + open chat.
  2. Orders list shows synced orders with "Demander une livraison".
**Plans**: 1 plan

### Phase 4: Employee app
**Goal**: Employee persona surfaces.
**Depends on**: Phase 2
**Success Criteria**:
  1. Assigned deliveries list with a "Livré" action that notifies the merchant.
**Plans**: 1 plan

### Phase 5: Company dashboard
**Goal**: Company-level management.
**Depends on**: Phase 2
**Success Criteria**:
  1. Add/remove employees, set per_km_rate/min_fee, view monthly invoice.
**Plans**: 1 plan

### Phase 6: Org dashboard
**Goal**: Platform-wide visibility.
**Depends on**: Phase 2
**Success Criteria**:
  1. Cross-company traffic, active deliveries, invoicing totals.
**Plans**: 1 plan

## Progress

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Foundation | 1/1 | Complete | 2026-08-14 |
| 2. Data model & backend | 2/2 | Complete | 2026-08-14 |
| 3. Merchant app | 1/1 | Complete | 2026-08-14 |
| 4. Employee app | 1/1 | Complete | 2026-08-14 |
| 5. Company dashboard | 1/1 | Complete | 2026-08-14 |
| 6. Org dashboard | 1/1 | Complete | 2026-08-14 |
