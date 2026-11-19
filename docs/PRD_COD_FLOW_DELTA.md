# PRD delta — Sugu Express: cash-on-delivery order flow and courier information

> Apply on top of the PRD (and after `PRD_Sugu_Express_support_delta.md` if you use it). Each block says **REPLACE** or **ADD**. Everything not listed is unchanged. Origin labels follow the PRD convention. The PRD stays `draft` until the product owner re-confirms the read-back.

**Why this delta exists.** The PRD says the courier *never* collects the product price and that the product payment is always held by Sugu until the OTP. Since the cash-on-delivery ("Demander une livraison") flow and the LigdiCash payment integration were merged, that is only true for orders paid online. For cash-on-delivery (COD) orders the courier handles the product money, and a payment link now exists. This delta aligns the PRD with that flow.

---

## 1. Money model → ADD (new section after "Product promise and principles")

Two kinds of delivery orders reach Sugu Express:

| | Paid online ("Payer") | Cash on delivery ("Demander une livraison") |
|---|---|---|
| Products | Paid at checkout, **held by Sugu** | Not paid yet |
| Delivery fee | Cash to the courier | Cash to the courier |
| Who settles the merchant | Sugu, on a valid OTP (BR-10) | **The client (by link) or the courier (by link or physical cash)** |
| Closing proof | Client OTP | Client OTP (**unchanged**) |

*Origin: user decision.*

---

## 2. Courier information by stage → ADD (new section after "Target users and jobs-to-be-done")

What the courier receives through the course. The client phone number and drop location are visible to the courier for the assigned mission (unchanged); the payment link is added for COD orders.

| Stage of the course | Courier sees | Payment link (COD only) |
|---|---|---|
| Mission assigned / heading to the merchant | Order reference, merchant name, phone and location, delivery fee, payment mode, client first name, client phone and drop location | **Shown** — with the client details; sent to the client, or kept to pay the merchant |
| Order picked up / heading to the client | Same | **Shown** |
| Delivered (client OTP validated) | Same | **Shown until the products are paid** |
| Paid by link (payment reference recorded) | "Products settled by link"; no physical cash hand-over to the merchant | Hidden |
| Blocked / returned / cancelled | Status and reason | Hidden |

- The link is **delivered with the mission as soon as it is assigned**, alongside the client details: the courier does not have to generate it. If it cannot be built (configuration missing), the courier can request it again.
- *Origin:* the link reaching the courier for COD orders and its timing (mission assignment, not pickup) = **user decision (D-17)**.

---

## 3. Workflow W-05 → REPLACE "Money boundary" and ADD a COD variant

**Money boundary (replace):** For orders paid online, the client pays the product price at Sugu checkout, Sugu holds it until a valid OTP, and the courier never collects it. For COD orders, the courier may receive the product price in cash from the client **or** the client pays it by link; in both cases the products reach the merchant, and the delivery fee is always collected in cash by the courier.

**COD variant of the happy path (add after step 7):**

1. The courier sees the payment link in the mission as soon as it is assigned, with the client details.
2. At hand-over, one of two paths:
   - **The client pays by link.** The courier copies the link and sends it from the app of their choice (WhatsApp, SMS, etc.); the client pays the products online; the merchant is credited.
   - **The client pays cash.** The courier collects the products and the delivery fee, then **pays the merchant himself with the same link**, or hands the cash to the merchant physically.
3. The courier enters the client's OTP; the delivery is confirmed (**unchanged**).
4. The mission shows whether the merchant is settled: "Products settled by link", or cash still to hand over.

*Origin: user decision.*

---

## 4. Functional requirements → REPLACE FR-13, ADD FR-29 → FR-31

| ID | Requirement | User value | Priority | Origin | Acceptance signal | Dependencies |
|---|---|---|---|---|---|---|
| FR-13 | For orders paid online the courier shall collect only the delivery fee in cash. For COD orders the courier shall collect the delivery fee in cash and may also receive the products' price, which must reach the merchant through the payment link or a recorded physical cash hand-over. | Money flows stay traceable per order. | MVP | user decision | The mission states the payment mode, the amount to collect and who settles the merchant. | FR-05, FR-29 |
| FR-29 | The payment link for a COD order shall be delivered with the courier's mission as soon as the mission is assigned, and removed once a payment is recorded. | The courier never searches for or generates the link; the client can pay as soon as the course is assigned. | MVP | user decision | Link visible from "assigned" to "paid"; absent before assignment, on non-COD orders, and after payment. | Payment integration |
| FR-30 | The courier shall be able to copy the link and send it from any messaging app, and to open it to pay the merchant himself. | Both settlement paths work from one link, with no channel integration. | MVP | user decision | Copy and open actions are available on the mission; after payment the mission shows "settled by link". | FR-29 |
| FR-31 | Delivery shall still be closed only by a valid client OTP, for COD orders as for online orders. | Proof of delivery stays independent of payment. | MVP | user decision | A COD delivery cannot be completed without a valid OTP, whatever the payment state. | FR-12 |

---

## 5. Business rules → REPLACE BR-10 and BR-11, ADD BR-23 → BR-25

| Rule ID | Rule | Applies to | Boundary / conflict behavior | Origin |
|---|---|---|---|---|
| BR-10 | **Online orders:** the product payment is held by Sugu and released only on a valid OTP or Support resolution. **COD orders:** nothing is held; the merchant is settled by the link or by a recorded cash hand-over, and the OTP still closes the delivery. | Sugu / courier | The courier cannot force a release or a completion. | user decision |
| BR-11 | The courier always collects the delivery fee in cash. He collects the products' price only on COD orders. | Courier / client | Never both a cash collection and an online payment for the same products (see BR-24). | user decision |
| BR-23 | The payment link covers the **products only**; the delivery fee is never part of it. | COD orders | — | user decision |
| BR-24 | The courier shall not send the link to a client who has already paid the products in cash. | COD orders | If the products are paid twice (cash and link), the courier refunds the client; Support handles the dispute. | agent suggestion pending validation |
| BR-25 | The courier pays the merchant with his own means; the cash he collected from the client is his reimbursement. | COD orders | No courier wallet or ledger in V1. | agent suggestion pending validation |

---

## 6. Non-goals → REPLACE the first row

| Excluded item | Why excluded | Reconsideration trigger |
|---|---|---|
| Courier collection of the product price **on orders paid online** | The product price is paid and held in Sugu | Never under the online money model |

*(The previous row "Courier collection of product price — Never under current money-flow model" no longer holds for COD orders.)*

---

## 7. Integrations and data → ADD

| Integration / data source | Purpose | System of record | Direction | Failure behavior | Owner |
|---|---|---|---|---|---|
| Biolink public payment page (`/cod-pay/<order>`) and LigdiCash payin | Pay the products of a COD order | Sugu / Biolink | link opened by the client or the courier | No valid configuration → no link is built; the courier can request it again; physical cash hand-over remains available. | Sugu |

- **Data received from Sugu (add):** payment method, payment status, payment reference, products total, and the payment link for COD orders.
- **Configuration:** the public HTTPS URL of the Biolink application must be set on the server (`BIOLINK_APP_URL`).

---

## 8. Trust, security → ADD

- The link is shown only to the courier assigned to the mission, and only while the products are unpaid.
- The system records the payment reference but **cannot tell who initiated the payment** (client or courier), nor prove that the courier had collected the cash first.
- Disputes about a double payment or a missing settlement go to Sugu Support, which sees the payment mode and reference.

---

## 9. Decisions and risks → ADD

| ID | Decision / risk | Options considered | Selected path | Consequence | Owner / trigger if deferred | Status |
|---|---|---|---|---|---|---|
| D-17 | When the link reaches the courier | From mission assignment vs from pickup vs only after the OTP | From mission assignment, with the client details (one shared link; the client may pay as soon as the course is assigned) | The link is available before pickup; set in one place if the timing changes | User | accepted |
| D-18 | Double payment (cash and link) | Detect vs warn | Warn the courier in the app; no detection | Possible refund disputes | Product owner | pending validation |
| D-19 | Courier pays the merchant himself | Courier wallet vs courier's own means | Courier's own means, reimbursed by the cash collected | Courier fronts money; no ledger | Revisit if volume grows | pending validation |
| D-20 | Proof that cash was collected before the courier pays by link | Courier declaration vs none | None in V1 | Cannot be proven afterwards | Product owner, before production | deferred |

---

## 10. Final validation → ADD a point

4. D-17 to D-20 (link timing, double payment, courier paying the merchant, no cash-collection proof) are explicitly accepted or changed.
