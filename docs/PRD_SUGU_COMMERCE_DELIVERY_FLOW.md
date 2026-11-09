# SUGU and Sugu Express Commerce Delivery Flow

## Product Requirements Document

**Status:** Draft for product and operations review
**Product area:** SUGU checkout, merchant orders, Sugu Express delivery, order settlement

## Summary

This document defines the order and delivery flow from customer checkout through delivery confirmation and payment settlement. At checkout, the customer chooses in-store pickup or delivery. Delivery orders use either **Payer** (payment collected online and held until delivery confirmation) or **Demander une livraison** (cash on delivery). The merchant then fulfills the order with their own delivery or asks Sugu Express to deliver it. A delivery code confirms handoff and determines the next payment or closure action.

## Goals

- Let customers select pickup or delivery and understand how payment will work.
- Give merchants a clear order record and a choice of delivery provider.
- Give Sugu Express couriers a secure way to confirm completed deliveries.
- Release or settle funds only after successful delivery confirmation.
- Keep order, delivery, and payment status consistent across customer, merchant, and courier views.

## Actors

- **Customer:** Places and pays for an order, or chooses cash on delivery; receives the delivery code.
- **Merchant:** Receives orders in the merchant page and fulfills them through Sugu Express or their own delivery.
- **Sugu Express courier:** Accepts and completes a delivery mission, entering the customer’s code at handoff.
- **SUGU platform:** Records the order, generates and delivers the code, tracks status, and coordinates payment settlement.

## End-to-end flow

```mermaid
flowchart TD
    A[Customer reaches checkout] --> B{Fulfillment method}
    B -->|In-store pickup| C[Customer pays]
    C --> D[Register pickup order]
    D --> U[Order appears on merchant page for pickup]
    B -->|Delivery| E{Payment option}
    E -->|Payer| F[Open payment and collect customer payment]
    F --> G[Hold payment in escrow]
    E -->|Demander une livraison| H[Register cash-on-delivery order]
    G --> I[Generate delivery code]
    H --> I
    I --> J[Delivery order appears on merchant page]
    J --> K{Who delivers?}
    K -->|Merchant| L[Merchant arranges delivery]
    K -->|Sugu Express| M[Merchant requests delivery]
    M --> N[Delivery mission goes to Sugu Express]
    L --> O[Customer gives code to merchant or merchant's courier]
    N --> P[Customer gives code to Sugu Express courier]
    O --> Q{Order payment type}
    P --> Q
    Q -->|Payer| R[Submit code in app; complete delivery and release escrow to merchant]
    Q -->|Demander une livraison| S[Collect cash for merchant; submit code to close order]
    S --> V{Who delivered?}
    V -->|Merchant| W[Merchant keeps customer payment]
    V -->|Sugu Express courier| X[Courier is prompted to pay merchant]
    R --> T[Notify customer and merchant]
    W --> T
    X --> T
```

## Functional requirements

### 1. Checkout and order creation

1. Checkout must present two fulfillment options: **Delivery** and **In-store pickup**.
2. For **In-store pickup**, checkout must require payment before the order is registered. The platform records the order and exposes it on the merchant page. No Sugu Express delivery mission is created for pickup.
3. For **Delivery**, checkout must present **Payer** and **Demander une livraison** as the payment choices.
4. Selecting **Payer** opens the payment flow. After successful payment, the platform records the order and holds the funds in escrow pending delivery confirmation.
5. Selecting **Demander une livraison** records the order as cash on delivery. Checkout must not treat the product amount as already paid.
6. Both delivery payment choices generate a delivery code associated with the order and intended customer.
7. The completed order must appear on the merchant page with its fulfillment method and payment type clearly identified.

### 2. Merchant fulfillment choice

1. For a delivery order, the merchant can either manage delivery themselves or request a delivery through Sugu Express.
2. When the merchant requests Sugu Express, the platform must create or forward the delivery request to Sugu Express and associate it with the originating order.
3. When the merchant manages delivery, the order remains fulfillable without a Sugu Express mission. The merchant or their courier completes the delivery confirmation in the merchant-facing app using the code provided physically by the customer.
4. The selected fulfillment path must be visible to the merchant and reflected in the order’s delivery status.

### 3. Delivery confirmation and settlement

1. The customer receives the delivery code and provides it to the person handing over the order.
2. For a Sugu Express delivery, the courier enters the code in the courier app to close the delivery run.
3. For a merchant-managed delivery, the merchant enters the code in the app after receiving it from the customer in person.
4. The system must validate the code against the correct order before marking delivery complete. Invalid or unrelated codes must not close a delivery or release payment.
5. For **Payer** orders, successful code validation completes the delivery and releases the escrowed payment to the merchant. The customer and merchant receive an in-app notification that delivery is confirmed and the payment has been released.
6. For **Demander une livraison** orders, the merchant is the recipient of the customer's cash payment. If the merchant manages delivery, the merchant takes the customer's payment and enters the code in the app to close the order. If a Sugu Express courier delivers, the courier enters the code after handoff; the app then directs the courier to pay the merchant. The order is closed after the code is validated and the cash handoff to the merchant is recorded.
7. The same settlement behavior must apply whether the merchant or Sugu Express delivered the order; the actor submitting the valid code differs by fulfillment path.
8. Code validation, delivery completion, escrow release, and cash settlement must be recorded against the originating order for audit and support.

## Business rules

- **Payer** means the customer pays online before fulfillment; the funds remain held until a valid delivery code is submitted.
- **Demander une livraison** means the order is registered as cash on delivery, and the merchant receives the customer's payment. For merchant-managed delivery, the merchant takes the cash and enters the code to close the order. For Sugu Express delivery, the courier enters the code and is directed to pay the merchant.
- Pickup requires payment at checkout and does not enter the delivery flow described here.
- A delivery code is a proof-of-handoff credential. It must be linked to one order and must not be reusable to complete a different order.
- Delivery completion and payment settlement must not be inferred solely from a courier or merchant marking an order delivered; the valid code is required by this flow.
- Merchant-managed delivery must not depend on Sugu Express being available.

## Core status expectations

The system should expose enough distinct state to explain progress without conflating order, delivery, and payment:

| Area | Minimum states implied by this flow |
|---|---|
| Order | Registered; awaiting fulfillment; completed; cancelled (if cancellation is supported) |
| Payment | Awaiting payment; held in escrow; cash on delivery; released/settled; failed or refunded (if supported) |
| Delivery | Not applicable (pickup); awaiting merchant action; requested from Sugu Express; in progress; completed; exception (if supported) |

Exact status names and transitions should align with the existing SUGU and Sugu Express data models.

## Acceptance criteria

1. A customer can select in-store pickup, pay, and create an order that appears on the merchant page without creating a delivery mission.
2. A customer can select delivery and Payer, complete checkout payment, and see an order recorded with payment held and a delivery code issued.
3. A customer can select delivery and Demander une livraison and see an order recorded as cash on delivery with a delivery code issued.
4. The merchant can route a delivery order to Sugu Express or fulfill it using merchant-managed delivery.
5. A Sugu Express courier can submit the correct code for the corresponding order and close the delivery run.
6. A merchant can submit the customer-provided code for a merchant-managed delivery and complete that order.
7. A valid code on a Payer order completes delivery and releases the escrowed payment to the merchant. For a Demander une livraison order, the merchant takes the cash and enters the code to close the order, or the Sugu Express courier enters the code and is directed to pay the merchant.
8. A wrong, expired, or already-used code cannot complete a different order or initiate a second settlement.
9. The customer receives a notification after code-based completion that explains the resulting payment or payout action.
10. The order and delivery history identify who completed confirmation and which fulfillment path was used.

## Exceptions and operational cases

The implementation must define and communicate safe outcomes for these cases before production rollout:

- Payment initiation or confirmation fails for a Payer order.
- The customer cannot provide the code, or the entered code is invalid or expired.
- A delivery is cancelled, returned, or reported as an incident after funds have been held.
- A Sugu Express delivery request cannot be assigned or is declined.
- Cash is collected but the settlement cannot be completed.
- The customer requests a refund or the order is cancelled before handoff.

These cases must not release escrow or mark a delivery complete without an authorized resolution path.

## Product decisions to confirm

1. **Pickup payment method:** The flow requires payment before registering pickup orders, but does not specify whether payment must be online or may include another method.
2. **Code policy:** Confirm expiry, retry limits, resend behavior, and the support procedure for an unavailable or compromised code.
3. **Notifications:** Confirm the delivery channels (in-app, SMS, or other) and exact recipient events.
4. **Merchant-managed delivery permissions:** Confirm which authenticated merchant roles can submit a code and close an order.

## Success measures

- Percentage of checkout orders that reach a valid fulfillment path.
- Delivery completion rate for Sugu Express and merchant-managed deliveries.
- Share of completed deliveries confirmed by a valid code.
- Payment failure and settlement exception rates by payment type.
- Time from order placement to delivery confirmation.
- Support contacts caused by payment, code, or delivery-status confusion.
