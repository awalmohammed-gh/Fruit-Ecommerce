# Payment at the door and rider cash

> Trips (since 2026-12-22): when one rider brings several sellers' parts of one checkout, the code and the payment cover them all; each part still records its own amount, and a typed transaction ID becomes ID, ID-2… See [ONE_CHECKOUT.md](ONE_CHECKOUT.md).

GreenFarm's riders collect the money when they deliver. This records how each order was paid, who holds the cash and
whether the office received it.

## At the door

1. The customer checks the items; the rider ticks "The customer checked the items".
2. The customer pays; the rider taps **Cash received** or **Mobile money received** (with the transaction ID).
   No cash? **Show where to pay** fills the rider's phone with the amount, GreenFarm's number, the account name and the
   order number. The customer's own order page has the number too, with a button that copies it.
3. The customer gives the 6-digit code **last**. Their order page says so: "Give this code only after you have checked
   your items and paid."
4. The order becomes Delivered and Paid in one step. Nothing is saved if any part is missing or the code is wrong.

### Mobile money through Paystack (when a Paystack key is set)

Customers never pay on their order page (since 2026-12-22): it has no Pay button, and the server refuses such a payment
(410). The rider asks for the money at the door instead (`backend/services/paystack.ts`, `DeliverDialog.tsx`):

1. The rider checks the customer's code first. Payment opens only after that.
2. **Mobile money**: the customer's number is already filled in from the delivery address; the rider can change it, picks
   the network (MTN, Telecel or AirtelTigo, all shown as buttons) and taps **Send payment request**. The amount is always
   the order total, worked out on the server.
3. The customer's phone shows their network's prompt and they approve it with their PIN. Some networks first send a
   one-time code, which the customer reads to the rider and the rider types in. The order page shows the request (masked
   number, network) and says never to tell anyone the PIN, not even the rider.
4. When Paystack confirms the money (webhook or **Check payment**), the order becomes Delivered and Paid by itself.

Limits: one request at a time, at most 3 per order, and a request not approved within 10 minutes lapses. While a request
waits the rider can't record cash; **Cancel request** frees it. If the customer approves after paying cash anyway, the order
is marked paid twice and the office is told to refund. Only the masked number (024•••••67) is stored. Without a Paystack
key, mobile money works as described above (GreenFarm's number and a transaction ID).

Customer refuses or can't pay: no code is given, and the rider reports a failed delivery as before.
Customer can't give the code: the office phones them and finishes the delivery from the order window ("Customer can't
give the code"). The reason is kept in the audit log with the administrator's name. An order that travels with other
sellers' parts is finished with all of them, as one payment; it is refused while a part isn't out with the rider.

Wrong codes: five in 15 minutes, counted per code. The parts of a trip share one code, so they share the five tries.

## The customer's receipt

| Payment | Straight away | Later |
| --- | --- | --- |
| Cash | "Payment received", and the receipt by email | |
| Mobile money | "Payment recorded": GreenFarm is checking it. No receipt yet | When the office taps "Money received": "Payment confirmed", and the receipt by email |

The receipt is at `/my-orders/:id/receipt`, where it can be printed or saved as a PDF. It is worked out from the order
(`backend/services/receipts.ts`) and never stored. Its number is the order number with "R-" in front. The receipt email is
always sent, also to customers who turned order updates off. Orders collected at the counter, and older paid orders, have a
receipt too. There are no text messages (SMS), because GreenFarm has no SMS provider.

If the office can't find the money, the customer still reads "being checked"; staff should call them. If it turns out to be
cash, or a confirmed payment is checked again, the customer is told.

## In the office (Admin > Finance > Rider Payments)

- **Cash with riders**: what each rider holds. "Count cash" lists the orders; a difference needs a reason. Riders can't
  confirm their own cash, and get a message with the amount counted.
- **Mobile money**: compare each transaction ID with GreenFarm's statement, then "Money received". "Something's wrong"
  moves it to "Not found", or to cash when that is how it was really paid.
- **Hand-ins**: every count, newest first. These can't be changed.
- **Missing cash**: when a count is short, the difference stays here until the rider repays it, or staff who handle
  finance let it go with a reason (see `FINANCE.md`). The rider sees it at the top of their dashboard,
  above the current stop, and "Cash with you" shows what they hold against the office's limit.
- **Settings**: GreenFarm's mobile money number and the cash limit (GH₵1,000 until changed). Only the Super Admin can change
  these, because customers send money to that number. Without a number, riders
  and customers are offered cash only.

This is Finance's work: looking needs `finance:read`, and counting or checking `finance:write`. Delivery staff see only that a
rider must hand in cash, not how much. Completing a delivery without the code is theirs (`delivery:write`).

## Rules

- Mobile money goes to GreenFarm's number, never the rider's. One transaction ID pays for one order.
- What a rider holds is added up from the orders each time, never kept as a separate total.
- At the cash limit, a rider gets another order only when staff write why (since 2026-12-25, security audit GF-07). The
  server refuses it otherwise, also in Give out orders, and the reason goes in the audit log with the staff member's name.
  Automatic suggestions never pick such a rider.
- Customers never see who holds the cash, the office's check or the reason for a missing code.

## Limits

- There is no payment provider, so GreenFarm can't see by itself that mobile money arrived. The office checks.
- One mobile money transfer for two orders isn't supported: each order needs its own transfer.
- Orders delivered before this have no payment record. They say "Paid" and count as nobody's cash. Nothing was migrated.
- A rider page opened before the release asks them to refresh it.
- Orders collected at the counter by the customer's own rider are still paid in cash there, and aren't in these figures.

## Files

| File | What it does |
| --- | --- |
| `backend/services/riderPayments.ts` | The rules: what counts as a payment, what a rider holds, counting a hand-in |
| `backend/controllers/riderPaymentController.ts` | The office's requests, and completing without the code |
| `backend/controllers/deliveryController.ts` | The rider's "Delivered and paid" |
| `backend/models/Order.ts` (`payment`) | How one order was paid, and its three indexes |
| `backend/models/RiderHandIn.ts`, `RiderPaymentSettings.ts` | Each count of cash; the number, limit and who changed them |
| `frontend/src/components/Delivery/DeliverDialog.tsx` | The rider's three steps |
| `frontend/src/components/Delivery/PayScreen.tsx` | The full-screen "where to pay" the rider shows |
| `backend/services/receipts.ts` | When an order has a receipt, and what the customer is told about the money |
| `backend/services/emailTemplates.ts` (`paymentReceiptEmail`), `orderEmails.ts` | The receipt email, and when it is sent |
| `frontend/src/pages/OrderReceipt.tsx` | The receipt page, and printing it |
| `frontend/src/components/OrderTracking/OrderOTP.tsx` | The customer's code, steps and the number to pay |
| `frontend/src/pages/admin/AdminRiderCash.tsx` | The Rider Payments page |
| `frontend/src/pages/admin/components/RiderCashDialogs.tsx` | Counting cash, and a payment that isn't right |
| `frontend/src/pages/admin/components/RiderPaymentSettingsPanel.tsx` | The settings |
| `frontend/src/pages/admin/components/CompleteDeliveryDialog.tsx` | Finishing a delivery without the code |
| `frontend/src/utils/doorPayment.ts`, `frontApisRoute/riderPayments.ts` | Shared wording and checks; the requests |

Tests: `backend/tests/rider-payments.test.ts`, `frontend/tests/door-payment.test.ts`.
