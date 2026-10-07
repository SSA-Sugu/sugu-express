# Sugu Express UI v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild every Sugu Express screen in the approved « Pétrole & Crème », accent Feuille identity (spec: `.planning/DESIGN-V2.md`), keeping all routes, queries, actions and French copy intact.

**Architecture:** Design-system-first — rewrite tokens (`app/globals.css`) and shared primitives (`components/ui.tsx`, nav, map pins), then restyle each surface on top. Pure visual layer: no data/logic changes.

**Tech Stack:** Next.js 16 App Router, React 19, Tailwind v4 `@theme`, lucide-react, Leaflet (divIcon pins).

## Global Constraints

- Spec verbatim: petrol 800 `#0F3E43` brand; leaf 600 `#0A9A55` PRIMARY ACTIONS ONLY; cream 50 `#FBF9F4` bg; ink `#0C2225` text; no orange, no extra hue, no ad-hoc hex in components.
- Shapes: cards `rounded-3xl`; buttons/pills `rounded-full`; form inputs `rounded-2xl`; search fields pill.
- Green allowed only on: primary CTAs, active toggles, delivered/success status, active-nav indicator.
- French UI copy preserved; routes/queries/actions untouched; no new dependencies.
- Verification per task: `npx eslint . --max-warnings=0` + `npm run build` (must stay clean).
- Commit per task (env-var identity, see `.planning/STATE.md`), push at the end.

---

### Task 1: Design tokens & utilities (`app/globals.css`)

**Files:** Modify `app/globals.css` (full rewrite of `@theme` + utilities; keep base layer, animations, leaflet sizing).

**Interfaces:** Produces tokens `petrol-*`, `leaf-*`, `cream-*`, `ink`, and utilities `.surface-petrol`, `.btn-primary`(leaf), `.btn-petrol`, `.btn-outline`, `.btn-ghost`, `.btn-danger`, `.btn-light`, `.card`, `.card-hover`, `.input-base`, `.pill`, `.eyebrow`, `.tile-hero`, `.shadow-soft-1/2/3` consumed by ALL later tasks.

- [ ] **Step 1: Replace `@theme` block** with: fonts unchanged; `--color-petrol-{50,100,200,300,400,500,600,700,800,900,950}` = F0F7F7, DCEDED, BBDDE0, 8CC4C9, 57A3AB, 35868F, 256E78, 1C5961, 0F3E43, 0A2F34, 061F23; `--color-leaf-{50..900}` = EDFBF2, D4F6E0, A8ECC3, 6FDD9E, 38C97B, 14B263, 0A9A55, 0B7C47, 0D623B, 0B5132; `--color-cream-{50,100,200,300}` = FBF9F4, F6F2E9, ECE5D6, DED3BC; `--color-ink` #0C2225; `--color-blanc` #fff; warn 600 #B45309 / 100 #FDF0DD; danger 600 #BE4040 / 100 #FBEAE8. Remove ivoire/ardoise/success tokens.
- [ ] **Step 2: Base layer** — body bg cream-50, color ink; headings ink; selection petrol-200; focus-visible petrol-700; scrollbar petrol-200.
- [ ] **Step 3: Utilities** — `.surface-petrol` (radial rgba(255,255,255,.08) highlight over petrol-800→900 gradient); `.btn` base pill; `.btn-primary` leaf-600 + `box-shadow 0 8px 24px -8px rgba(10,154,85,.45)`, hover leaf-700; `.btn-petrol` petrol-800 hover 900; `.btn-outline` border petrol-200 text petrol-800 hover bg blanc; `.btn-ghost`; `.btn-danger`; `.btn-light`; `.card` blanc + border cream-200 + rounded-3xl + shadow-soft-1; `.card-hover`; `.input-base` rounded-2xl border petrol-200 focus ring leaf; `.pill`; `.eyebrow` mono petrol-500; `.tile-hero` bg-white/10 border-white/15 rounded-2xl backdrop-blur; keep `.animate-fade-in/.animate-slide-up/.reveal-*`, `.no-scrollbar`, `.shadow-soft-1/2/3` (re-tinted to ink), `.glass` re-tinted cream.
- [ ] **Step 4: Verify** build+lint clean (pages still reference old names → fix stragglers in Tasks 2-9; build allowed to fail only on missing tokens if a page uses removed names; in that case proceed — later tasks remove those usages).
- [ ] **Step 5: Commit** `style(v2): tokens petrole & creme, accent feuille`.

### Task 2: Shared primitives (`components/ui.tsx`)

**Files:** Modify `components/ui.tsx` (rewrite). **Consumes:** Task 1 tokens. **Produces:** `Card`, `PageHeader`, `SectionTitle`, `EmptyState`, `Stat`, `Field`, `DeliveryStatusPill`, plus new `HeroCard`, `StatTile`, `ToggleCard`, `BannerCard`, `ParcelCard`, `Stepper`, `Segmented`.

Signatures (exact):
```tsx
HeroCard({ greeting, title, pills, tiles, icon }: { greeting: string; title: string; pills?: string[]; tiles?: { icon: LucideIcon; value: string; label: string }[]; icon?: LucideIcon })
StatTile({ icon: LucideIcon; value: string; label: string; hero?: boolean })
ToggleCard({ label, sub, checked, onToggle }: { label: string; sub: string; checked: boolean; onToggle: () => void }) // client-safe: rendered inside client wrappers
BannerCard({ icon: LucideIcon; title: string; body: string; onDismiss?: () => void })
ParcelCard({ id, status, fee, rows, action }: { id: string; status: DeliveryStatus; fee?: string; rows: { icon: LucideIcon; text: string }[]; action?: ReactNode })
Stepper({ status }: { status: DeliveryStatus }) // 4 steps: Demandée, Confirmée, Assignée, Livrée
Segmented({ options, value, onChange }: { options: { value: string; label: string }[]; value: string; onChange: (v: string) => void })
```
`Stepper`/`Segmented`/`ToggleCard` are client components → put them in `components/ui-client.tsx` ("use client") to respect server-component export rules; `ui.tsx` stays server-safe. Status pill colors per spec §3.

- [ ] **Step 1:** write `components/ui-client.tsx` with Stepper, Segmented, ToggleCard.
- [ ] **Step 2:** rewrite `components/ui.tsx` with the rest + new visuals (HeroCard uses `.surface-petrol`, white text, `.tile-hero` tiles; ParcelCard header row = mono id + pill + fee right; rows list icons petrol-500).
- [ ] **Step 3:** build+lint; **Step 4:** commit `style(v2): shared primitives`.

### Task 3: Navigation chrome (`TabBar`, `Sidebar`)

**Files:** Modify `components/nav/TabBar.tsx`, `components/nav/Sidebar.tsx`. **Consumes:** icon-name registries (keep them).

- [ ] **Step 1 TabBar:** white bar `border-t cream-200`; layout 2 left tabs + raised center + 2 right; center = Chat for both personas: `rounded-2xl bg-petrol-800 text-blanc -translate-y-4 shadow-soft-3` (icon MessageCircle); side icons petrol-400, active petrol-800 + 4px leaf dot under label; labels 10px.
- [ ] **Step 2 Sidebar:** `bg-petrol-900` full height; brand row (leaf rounded-xl scooter mark + "Sugu Express" white display); items text petrol-200, hover white/5; active `bg-white/10 text-blanc` + 3px leaf bar left; bottom logout ghost.
- [ ] **Step 3:** update the 4 layouts only if class hooks changed (keep `icons as const` strings); build+lint; commit `style(v2): nav chrome`.

### Task 4: Map pins (`components/map/MapView.tsx`, `components/employee/ClientsMap.tsx`, `components/merchant/CompanyMap.tsx`)

- [ ] **Step 1:** restyle Leaflet `divIcon`: html = `<div class="sugu-pin${delivered ? " sugu-pin--done" : ""}">ICON_SVG</div>`; CSS in globals: `.sugu-pin` = 34px circle petrol-800, 2px white ring, shadow-soft-2, white 16px svg centered; `--done` = leaf-600. Keep popup rounding.
- [ ] **Step 2:** build+lint; commit `style(v2): circular map pins`.

### Task 5: Auth screens (`app/login/page.tsx`, `app/onboard/page.tsx`, `components/auth/LoginForm.tsx`)

- [ ] **Step 1 Login:** cream bg; centered column; brand mark (petrol-800 rounded-2xl w-14 h-14, white Bike icon) + "Sugu Express" display; card rounded-3xl with LoginForm (inputs `.input-base`, submit `.btn btn-primary w-full` "Se connecter"); footer hint petrol-500.
- [ ] **Step 2 Onboard:** hero `.surface-petrol` rounded-b-[2.5rem] greeting "Choisissez votre espace"; persona cards grid (Marchand/Société/Org) white rounded-3xl, icon in petrol-100 rounded-2xl, description, chevron; employee card same.
- [ ] **Step 3:** build+lint; commit `style(v2): auth screens`.

### Task 6: Employee surface (`app/employee/**`)

Keep all queries/handlers; replace JSX per recipe.
- [ ] **Step 1 `page.tsx` (home):** `HeroCard greeting="Bonjour" title="Espace Livreur" pills=["Profil vérifié","Performance"] tiles=[À prendre, En cours, Livrées] icon=Bike`; `ToggleCard` dispo (local state or existing field); active delivery `BannerCard`-style leaf-tinted card linking to deliveries ("Toucher pour continuer"); section "Mes courses" → `ParcelCard` list (status, merchant, fee) + `EmptyState`.
- [ ] **Step 2 `deliveries/page.tsx`:** `Segmented` (À prendre / En cours / Livrées) + `ParcelCard` per delivery with action buttons `.btn-primary` (Accepter / Marquer livré) / `.btn-outline`; `Stepper` inside expanded card.
- [ ] **Step 3 `chat/page.tsx`:** header `.surface-petrol` (merchant name + avatar circle), thread bubbles: other = white card, self = petrol-800 text-blanc; input pill + send `.btn-primary` icon Send.
- [ ] **Step 4 `profile/page.tsx`:** avatar circle petrol-100, name display, pills (role, deliveries count); menu `Card` rows (icône petrol-500 + label + chevron); logout `.btn-danger` ghost.
- [ ] **Step 5:** build+lint; commit `style(v2): employee surface`.

### Task 7: Merchant surface (`app/merchant/**`)

- [ ] **Step 1 `page.tsx`:** `HeroCard` (store name, pills ["Boutique active"], tiles [En cours, Livrées, Devis]); "Devis reçus — du moins cher au plus cher" `ParcelCard` list with fee + `.btn-primary` "Confier"; `CompanyMap` card with circular pins.
- [ ] **Step 2 `orders/page.tsx`:** `Segmented` (En cours / Livrées / Toutes) + `ParcelCard` (id, status pill, fee, merchant rows) linking to detail.
- [ ] **Step 3 `orders/[orderId]/page.tsx`:** top `Card` with `Stepper`; address blocks (départ/arrivée icons petrol-500); fee breakdown card (distance, taux, frais, total display); actions: `.btn-primary` per current logic (confier / avis si livrée); chat link `.btn-petrol`.
- [ ] **Step 4 `chat/page.tsx` + `profile/page.tsx`:** same patterns as Task 6 steps 3-4 (self bubble petrol, send leaf).
- [ ] **Step 5:** build+lint; commit `style(v2): merchant surface`.

### Task 8: Company surface (`app/company/**`)

- [ ] **Step 1 `layout.tsx`:** Sidebar (Task 3) + content bg cream-50, max-w-6xl.
- [ ] **Step 2 `page.tsx`:** hero strip `.surface-petrol` rounded-3xl with 3 `StatTile` (Actives, Livrées, Volume); "Confirmations en attente" cards: id + merchant + countdown pill warn + `.btn-primary` Accepter + `.btn-outline` Refuser; "Répartition" cards: employee `select` `.input-base` + `.btn-primary` Assigner; historique `ParcelCard` grid.
- [ ] **Step 3 `employees/page.tsx`:** grid of employee cards (avatar initials petrol-100, stats) + add form card (`.input-base` + `.btn-primary`); remove = `.btn-ghost` danger text.
- [ ] **Step 4 `settings/page.tsx`:** rates card (per_km_rate, min_fee inputs) + `.btn-primary` Enregistrer; info card confirm-window.
- [ ] **Step 5 `invoice/page.tsx`:** big number card (monthly_invoice_total display 3xl leaf-700) + breakdown rows (livraisons × 100 XOF) + period pill.
- [ ] **Step 6:** build+lint; commit `style(v2): company surface`.

### Task 9: Org surface (`app/org/**`)

- [ ] **Step 1 `page.tsx`:** hero `.surface-petrol` (title "Vue organisation", tiles [Sociétés, Livraisons actives, Revenu plateforme]); company cards grid (name, stats tiles, rate pills); platform revenue card with leaf accent.
- [ ] **Step 2:** build+lint; commit `style(v2): org surface`.

### Task 10: Final verification & push

- [ ] **Step 1:** `npx eslint . --max-warnings=0` and `npm run build` — both clean.
- [ ] **Step 2:** visual pass in dev (`npm run dev`): login → each persona home, one detail, chat, one web dashboard; confirm green only on primary CTAs/status/active-nav; no orange/ardoise leftovers (`rg "ardoise|ivoire|orange"` in app/components = 0).
- [ ] **Step 3:** update `.planning/STATE.md` (UI v2 shipped); commit + push all.
