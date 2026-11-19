# PRD delta — Sugu Express: Support space rework

> Apply to the existing PRD. Each block says **REPLACE** (swap the whole section/row) or **ADD**. Origin labels follow the PRD convention. Everything not listed here is unchanged. The PRD stays `draft` until the product owner re-confirms the read-back (see the last block).

---

## 1. Product vision — "What this product is not" → ADD two bullets

- not a self-service SaaS: **there is no public sign-up**; every account is added by a Sugu developer (companies, support admins) or by a company manager (couriers);
- not an automated WhatsApp messaging product: the support WhatsApp Business number is a contact channel, not a notification engine.

*Origin: user decision (first bullet); agent suggestion pending validation (second bullet).*

---

## 2. Workflow W-01 → REPLACE

### Workflow W-01: Company creation and eligibility (by Sugu Support)

- **Outcome owner:** Sugu Support — main developer only
- **Origin:** `user decision`
- **Entry condition:** Sugu agrees to onboard a delivery company. The company never signs up by itself.
- **Trigger:** The main developer opens **Support → Sociétés → Nouvelle société**.
- **Happy path:**
  1. The main developer enters the company name and the manager's name, WhatsApp number and login email.
  2. Sugu Express creates the company, the manager's login, and a default coverage zone (Ouagadougou + Saaba). **Origin of the default zone: agent suggestion pending validation.**
  3. A temporary password is shown **once**; the developer copies it or sends it from the support WhatsApp Business number (pre-filled, editable message).
  4. The developer approves the company (immediately at creation, or later).
  5. The manager logs in, replaces the temporary password with their own on `/set-password`, creates couriers, and the company becomes eligible for offers.
- **Alternate paths:**
  - The main developer can **suspend** a company (no new offers; the manager can still log in and sees why), **edit** its contact details, optionally set a **base location**, **reset** the manager's password, or **delete** it. The base location is optional and support-only; it never conditions eligibility and never overrides statistics. A company without one remains eligible and is never penalized.
  - **Delete rule (agent suggestion pending validation):** a company with no deliveries and no offers is deleted permanently, logins included. A company with history is **archived** instead: its manager and couriers can no longer log in, it leaves dispatch, and its delivery/offer/cash history stays intact. An archived company can be restored (it returns as `pending`). A company with live deliveries cannot be deleted or archived.
- **Empty state:** No company yet — the page explains that there is no sign-up and offers "Nouvelle société".
- **Validation / error states:** Email already used by another account (Biolink and Sugu Express share the auth project) is refused; invalid phone/email is refused; a partial creation is rolled back (no orphan company or login).
- **Permission state:** Only the main developer creates, approves, suspends, edits, resets passwords for, deletes, archives or restores a company. Support admins cannot.
- **Completion outcome and metric:** An approved company with a coverage zone and a manager login is eligible for matching.

---

## 3. Workflow W-10 (new) → ADD

### Workflow W-10: Support console and dispute resolution

- **Outcome owner:** Sugu Support (main developer and support admins)
- **Origin:** `user decision` (Support resolves every dispute; admins help and see history) / `agent suggestion pending validation` (claim, internal notes, WhatsApp contact shortcuts, outcome types)
- **Entry condition:** A courier reports an incident, an OTP is exhausted, or a return needs confirmation.
- **Happy path:**
  1. The dispute appears in **Litiges → À traiter** for every Support member. Items needing a decision (exhausted OTP, return to confirm) come first.
  2. A member **takes charge** of the dispute (claim). Others see who handles it; only the main developer can take over a claimed dispute.
  3. The member contacts the parties (company, courier, merchant, client) from the support WhatsApp Business number via pre-filled links, and records **internal notes**.
  4. The member resolves it with an outcome and a mandatory reason:
     - exhausted OTP → **release** or **block** the held product payment (BR-10, BR-13);
     - courier return → **confirm** the merchant received the order (BR-12);
     - any other dispute → close as *Résolu avec les parties*, *Sans suite* or *Réclamation fondée*.
  5. The dispute moves to **Historique** with who, when, why, and a full timeline.
- **Boundary rules:** Courier and manager can never force completion. Every decision records actor, outcome, reason and timestamp. Support admins see exactly the same disputes and history as the main developer.
- **Completion outcome and metric:** Every dispute ends with a visible owner, a reason and a timeline; time from report to resolution is measurable.

---

## 4. Workflow W-06 → REPLACE the "Outcome owner" line and the OTP happy path's last step

- **Outcome owner:** Courier reports; company manager resolves pre-pickup soft issues; **Sugu Support (main developer or support admin) resolves every post-pickup/OTP dispute**.
- OTP happy path, step 4: "Sugu Support reviews and resolves the case; product payment remains held until that resolution. *(Releasing or blocking the payment is available to the main developer and to support admins — see D-13.)*"

---

## 5. Functional requirements → REPLACE FR-02, ADD FR-21 → FR-28

| ID | Requirement | User value | Priority | Origin | Acceptance signal | Dependencies |
|---|---|---|---|---|---|---|
| FR-02 | The main developer shall create, approve or suspend a company before it receives requests; there is no public sign-up. | Only verified providers serve Sugu missions. | MVP | user decision | A company created by the developer cannot receive offers until approved; no sign-up route exists. | W-01 |
| FR-21 | The main developer shall create a company and its manager account in one step and hand over the credentials once. | Fast, controlled onboarding. | MVP | user decision | Company, login and zone exist; password is shown once and never stored; the manager must replace it at first login. | FR-02 |
| FR-22 | The main developer shall edit, reset the manager password of, delete or archive a company; a company with history shall be archived, not erased. The edit form may optionally set a base location. | Clean offboarding without losing audit data; optional location can break near-ties in dispatch without becoming a requirement. | MVP | agent suggestion pending validation | Company with history is archived and its logins blocked; one without history is deleted. A company without a location remains eligible; a far/missing location gets no proximity credit. | FR-21 |
| FR-23 | The main developer shall add, deactivate, reactivate, remove and reset the password of support admins. | Delegation without giving up company control. | MVP | user decision | Admin can log in and work disputes; cannot reach company/team/journal pages or actions. | Roles |
| FR-24 | Support (main developer and admins) shall see every dispute and its history. | Nothing is hidden or lost. | MVP | user decision | Open and resolved disputes list with filters, search, timeline. | W-06 |
| FR-25 | Support shall claim a dispute, add internal notes and resolve it with an outcome and a mandatory reason. | Clear ownership and accountability. | MVP | agent suggestion pending validation | Claim, notes and resolution appear in the dispute timeline with actor and time. | FR-24 |
| FR-26 | Support shall contact company, courier, merchant and client through pre-filled WhatsApp links from the single support number. | Faster resolution on the channel users already use. | MVP | agent suggestion pending validation | Link opens the right conversation with a pre-filled, editable message. | FR-27 |
| FR-27 | The main developer shall configure one WhatsApp Business number for Support; it is shown to managers (header) and couriers (help sheet) and on the login page. | One clear support channel. | MVP | user decision | No number configured → nothing is displayed (never a fake number). | — |
| FR-28 | Every privileged Support action shall be written to an audit journal readable by the main developer. | Accountability for money- and access-related decisions. | MVP | agent suggestion pending validation | Journal lists actor, action, target, reason, time. | — |

---

## 6. Business rules → ADD BR-17 → BR-22

| Rule ID | Rule | Applies to | Boundary / conflict behavior | Origin |
|---|---|---|---|---|
| BR-17 | Sugu Express has no public sign-up; accounts are added by a Sugu developer or a company manager. | All | A login with no Sugu Express account row reaches no space. | user decision |
| BR-18 | Only the main developer creates, approves, suspends, edits, deletes or archives companies. | Support | Support admins are refused server-side. | user decision |
| BR-19 | Support admins can see and work every dispute and its history, but cannot manage companies, the team, settings or the journal. | Support admins | Refused server-side, not only hidden in the UI. | user decision |
| BR-20 | A company with deliveries or offers is archived, never hard-deleted. | Company offboarding | Live deliveries block deletion/archiving. | agent suggestion pending validation |
| BR-21 | Temporary passwords are shown once and never stored; a lost password is reset, not retrieved. | Company and admin accounts | Reset issues a new one-time password. | agent suggestion pending validation |
| BR-22 | The support space uses a single WhatsApp Business number, configurable only by the main developer. | Support | Empty → not displayed anywhere. | user decision |

---

## 7. Roles and permissions → REPLACE the roles list and the permission matrix

- **Roles:**
  - `sugu_operator/support` — **main developer**: everything below, plus companies, team, settings and journal;
  - `support_admin` — **support admin**, added by the main developer: disputes and history only;
  - `company_manager`, `courier_employee`, `merchant`, `client` — unchanged.

| Capability | Main developer | Support admin | Company manager | Courier employee | Merchant/client in Sugu |
|---|---|---|---|---|---|
| Create / approve / suspend / edit / delete-archive company | allow | **deny** | deny | deny | deny |
| Reset a company manager's password | allow | **deny** | deny | deny | deny |
| Add / deactivate / remove support admins | allow | **deny** | deny | deny | deny |
| Set the support WhatsApp number | allow | **deny** | deny | deny | deny |
| Read the audit journal | allow | **deny** | deny | deny | deny |
| See all disputes and history | allow | allow | own company's incidents | own incidents | order-specific path only |
| Claim a dispute / add notes | allow | allow | deny | deny | deny |
| Resolve a dispute (outcome + reason) | allow | allow | deny | deny | deny |
| Release / block held payment (OTP exhausted) | allow | allow *(see D-13)* | deny | deny | deny |
| Confirm merchant return | allow | allow | view | report/return | merchant allows, own order |
| Create couriers | deny | deny | allow, own company | deny | deny |
| Configure team / zones / vehicles | deny | deny | allow, own company | deny | deny |
| Accept/refuse request, assign/reassign before pickup | deny | deny | allow, own company | deny | deny |
| Confirm pickup / submit OTP | deny | deny | deny | allow, assigned mission | deny |
| View cash reconciliation | read | deny | allow, own company | own records only if designed | deny |

---

## 8. Account lifecycle → REPLACE

- **Account lifecycle:** No sign-up. The main developer creates a company and its manager account; the manager creates courier accounts; the main developer creates support admin accounts. Each new account receives a one-time temporary password handed over by the creator (copy or WhatsApp). A company manager must replace that password on `/set-password` at first login; a deactivated admin, or the manager/couriers of an archived company, can no longer log in. Their history is kept.

---

## 9. Integrations → ADD a row

| Integration / data source | Purpose | System of record | Direction | Failure behavior | Owner |
|---|---|---|---|---|---|
| Support WhatsApp Business number | Contact channel for Support ↔ companies, couriers, merchants, clients; delivery of credentials | Sugu Express (`platform_settings`) | outbound links (`wa.me`), no API call | No number → no link shown; messages are sent manually from the WhatsApp Business app connected to that number. | Main developer |

*Origin: user decision for the single number; agent suggestion pending validation for "links, not WhatsApp Cloud API" (see D-15).*

---

## 10. Trust, security — Abuse/fraud controls → ADD

- Every privileged Support action (company, team, settings, dispute decisions) is journaled with actor, role, target, reason and time; an admin's name stays readable in the journal after the account is removed.
- Role checks are enforced server-side on every action; hiding a tab is never the barrier.
- Client phone numbers are visible to Support only inside the dispute needed to contact them.

---

## 11. MVP scope and non-goals → ADD rows

**MVP scope**

| Item | User outcome enabled | Why required now | Complexity / risk | Origin |
|---|---|---|---|---|
| Support-created companies (no sign-up) | Controlled onboarding | Internal app | 3 | user decision |
| Support admins | Delegated dispute handling | Developer capacity | 3 — roles/authorization | user decision |
| Dispute console (claim, notes, WhatsApp, resolve, history) | Every dispute has an owner and a decision | Core trust rule | 4 | user decision / agent suggestion |
| Single support WhatsApp number | One support channel | Support operations | 2 | user decision |
| Support audit journal | Accountability | Money/access decisions | 2 | agent suggestion pending validation |

**Explicit non-goals**

| Excluded item | Why excluded | Reconsideration trigger |
|---|---|---|
| Public company sign-up | Internal app, controlled onboarding | Never in V1 |
| WhatsApp Cloud API automation (auto-sent messages, inbound webhooks) | Needs Meta business setup; links cover V1 | Dispute volume exceeds manual handling |
| Support admins managing companies | Company control stays with the main developer | Product owner decision |
| Hard-deleting a company that has history | Audit trail | Never without a retention policy (D-11) |

---

## 12. Decisions and risks → ADD

| ID | Decision / risk | Options considered | Selected path | Consequence | Owner / trigger if deferred | Status |
|---|---|---|---|---|---|---|
| D-12 | Company onboarding | Self sign-up vs created by Support | Created by the main developer | Slower but controlled | N/A | confirmed |
| D-13 | Can support admins release/block held payments? | Admins escalate to main developer vs admins decide | Admins can decide; the main developer can remove it by editing one permission | Faster resolution, wider money authority | Product owner, before pilot | pending validation |
| D-14 | Company deletion | Hard delete vs archive | Hard delete only without history, archive otherwise | Audit data preserved | Product owner | pending validation |
| D-15 | WhatsApp integration | `wa.me` links vs WhatsApp Cloud API | Links in V1 | Manual sending from the Business app | Revisit with volume | pending validation |
| D-16 | Temporary passwords | One-time display vs email invite | One-time display + forced change at first login for company managers | Temporary password cannot become a shared long-term password | Product owner, before production | pending validation |

---

## 13. Success criteria → ADD

| Metric / criterion | Definition | Target | Measurement point | Owner | Launch threshold |
|---|---|---|---|---|---|
| Dispute pickup time | Time from dispute creation to claim | Target to set from pilot baseline | Audit journal | Sugu Support | Measured from first pilot week |
| Dispute resolution time | Time from dispute creation to resolution (all types) | Target to set before launch | Incident + journal | Sugu Support | Process must exist at launch |

---

## 14. Final validation → ADD a third confirmation point

3. D-13 to D-16 (admin payment authority, archive-instead-of-delete, WhatsApp via links, one-time temporary passwords) are explicitly accepted or changed.
