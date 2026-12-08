# Customer-selectable pickup and return

For partner-shop bookings, customers choose each direction separately:

| Clothes in (`pickupMethod`) | Clothes back (`returnMethod`) |
| --- | --- |
| `SELF_DROP_OFF`: the customer brings them to the shop | `SELF_COLLECTION`: the customer collects from the shop |
| `SELLER_PICKUP`: a driver collects from the customer | `SELLER_DELIVERY`: a driver delivers to the customer |

All four combinations work. Neither choice sets the other. A driver leg uses the existing hybrid assignment
(seller's personal drivers first, then a zone broadcast; see `DRIVER_ASSIGNMENT.md`), which now covers the
return trip as well as the pickup. A self-service leg never creates a job, an assignment or a broadcast.

General bookings (no partner shop) are unchanged: a driver both ways.

## Files

Backend, `laundry-backend/src/`:

| | New | Changed |
| --- | --- | --- |
| Models | `models/AppNotification.js` | `Order.js`, `Shop.js`, `Settings.js`, `Job.js`, `ZoneBroadcast.js` |
| Services | `logistics.js` (rules: options, fees, slots, statuses), `checkoutLogistics.js`, `logisticsConfig.js`, `logisticsChanges.js`, `logisticsSweep.js` | `assignment.js`, `broadcast.js` (both per leg), `orders.js`, `checkout.js`, `capacity.js`, `dispatch.js`, `driverCancel.js`, `driverEligibility.js`, `invoices.js`, `notifications.js`, `notifier.js`, `shops.js` |
| Routes | `routes/notificationsInbox.js`, `routes/seller/logistics.js`, `routes/seller/changes.js`, `routes/admin/logistics.js` | `routes/seller/index.js`, `routes/seller/assignment.js`, `routes/customer/orders.js`, `routes/driver/index.js`, `routes/admin/index.js`, `routes/admin/orders.js`, `routes/admin/assignments.js`, `middleware/errors.js` |
| Tests | `tests/logistics.test.js` (18 tests) | `package.json` scripts |

Frontend, `frontend/src/modules/`:

- `laundry-app`: new `pages/ScheduleLegs.jsx` (sections A and B), `pages/Notifications.jsx`, `components/ShopPlace.jsx`, `components/ChangeLegSheet.jsx`. Changed `pages/Schedule.jsx` (shop bookings use ScheduleLegs), `pages/Review.jsx`, `pages/OrderDetail.jsx`, `pages/Account.jsx`, `context/store.jsx`, `utils/utils.js`, `LaundryApp.jsx`, `styles/laundry.css`.
- `laundry-seller`: new `Preferences.jsx` (Profile → Pickup & delivery preferences). Changed `Orders.jsx` (method badges, legs, hand-over dialogs with codes and counted pieces, return driver panel, change requests), `Assignment.jsx` (`leg` prop), `Profile.jsx`, `Dashboard.jsx`, `seller.css`.
- `laundry-admin`: new `pages/LogisticsSettings.jsx`. Changed `navItems.js`, `LaundryAdmin.jsx`, `components/OrderPanel.jsx`.
- `laundry-driver`: changed `pages/Requests.jsx` (return requests), `pages/JobDetail.jsx` (trip type, booking ref, call shop, give back a return).

## Database

Every addition is optional. No existing document is rewritten.

**`orders`**
- `pickupMethod`, `returnMethod`. Absent on orders from before this feature, and on bookings from an app that does not send a choice; such orders are read as seller pickup and seller delivery and **keep the old flow exactly** (delivery is dispatched as before).
- `pickupDetails`, `returnDetails`: the leg as confirmed. `method`; the customer's `address`, `area`, `location` for a driver leg, or `shopAddress`, `shopLocation` for a self-service leg; `day`, `slotId`, `slotLabel`, `scheduledAt`, `windowEndAt`; `fee` (what the leg costs now, before GST); `handoverAt`, `handoverBy`, `countedPieces`, `note`, `sellerConfirmedAt`, `customerConfirmedAt`; `readyAt`, `prepMinutes`; reminder claims `reminderAt`, `missedAt`. The leg's *status* is not stored; it is worked out from these and the stage (`logistics.legStatus`).
- `returnSlot`; `returnAssignment` (same shape as `assignment`, for the return trip); `sellerAcceptedAt`; `qualityCheckedAt`.
- `changes[]`: every change request and its decision (the audit history). `adjustments[]`: fee differences after booking. `balanceDue`: cash owed (+) or credited (−) at the last hand-over.
- New indexes `{pickupMethod, stage, cancelled}` and `{returnMethod, stage, cancelled}` for the reminder sweep.

**`shops.logistics`**: `selfDropOff`, `sellerPickup`, `selfCollection`, `sellerDelivery`, `hours[]`, `dropOffSlots[]`, `collectionSlots[]`, `pickupZones[]`, `deliveryZones[]`, `pickupFee`, `returnFee` (null = platform fee), `pickupPrepMinutes`, `returnPrepMinutes`, `collectionInstructions`. Defaults offer everything at platform fees.

**`settings.logistics`**: the admin switches and numbers below. `settings.autoNotifications.logisticsUpdates` added.

**`zonebroadcasts`**: `tripType` may be `delivery`. The lock index is now `one_active_broadcast_per_trip` on `{orderCode, tripType}` (replaces `one_active_broadcast`).

**`appnotifications`** (new): in-app history per person, expires after 90 days.

## Admin settings (`settings.logistics`)

| Setting | Default |
| --- | --- |
| selfDropOffEnabled / sellerPickupEnabled / selfCollectionEnabled / sellerDeliveryEnabled | on |
| pickupChargesEnabled / returnChargesEnabled | on |
| sellerFeeOverride (sellers set own fees) / sellerZoneOverride (sellers serve extra zones) | on |
| customerChangesEnabled / returnChangeAfterHandover | on |
| minLeadMinutes | 0 |
| bookingDaysAhead | 4 |
| dropOffReminderMinutes / dropOffGraceMinutes | 60 / 120 |
| collectionReminderHours / uncollectedDays | 24 / 7 |
| maxChangesPerOrder | 3 |

The default fees are `billing.pickupFee` and `billing.deliveryFee`, the same fields as Fees, GST & Commission
(one source; a zone's own delivery fee still wins). Every change is written to `assignmentauditlogs`
(`logistics_updated`, `seller_logistics_updated`).

## Fees

Worked out only on the server (`logistics.legFees`, applied once through `billingWithFees` before `computeBill`):

```
pickupFee   = pickupMethod = SELLER_PICKUP   and pickupChargesEnabled ? (seller pickupFee if allowed) ?? platform pickupFee : 0
deliveryFee = returnMethod = SELLER_DELIVERY and returnChargesEnabled ? (seller returnFee if allowed) ?? zone fee ?? platform deliveryFee : 0
```

"Free delivery above" applies only when there is a delivery. Offers' pickup and delivery discounts, GST on fees,
wallet and rounding are unchanged. Fees an app sends are ignored.

Changing a method after booking never rewrites the booking's charges. The difference (with GST at the order's
own rate) is added to `adjustments`: a reduction is refunded to the wallet up to what was paid, the rest is
taken off the cash due; an increase must be confirmed by the customer for the exact amount and is collected at
the last hand-over (`balanceDue`, included in the driver's or shop's cash to collect). Invoices show the
original bill plus `adjustments`.

## API

Paths below are the laundry service's; through the main API they are `/api/laundry-app/*`,
`/api/laundry-seller/*`, `/api/laundry-admin/*`, `/api/laundry-driver/*`.

### Customer (`/api/customer`)

| | |
| --- | --- |
| `GET /logistics/options?shopId&addressId&returnAddressId` | The four methods with `enabled`, `reason`, `fee`, slots with `closedDays`, booking days, shop address, map pin, hours, collection instructions |
| `POST /quote` | Also takes `pickupMethod`, `returnMethod`, `returnAddressId`; returns `logistics` with the leg fees |
| `POST /orders`, `POST /payments/initiate` | Also take `pickupMethod`, `returnMethod`, `returnAddressId`, `returnSlot`. `pickupDay` and `slot` are the drop-off time for a self drop-off |
| `GET /orders/:code` | Adds `statusKey`, `statusLabel`, `pickupLeg`, `returnLeg`, `timeline`, `otp.type` (`pickup`, `dropoff`, `collection`, `delivery`), `cashDue`, `pendingChange`, `changeHistory`, `canChangePickup`, `canChangeReturn`, `canConfirmReceipt`, `shopNow` (the shop's current address if it moved) |
| `POST /orders/:code/confirm-receipt` | The customer confirms they have the clothes. Status becomes Completed |
| `POST /orders/:code/changes/preview` | `{leg, method, slot?, addressId?}`: new fee, amount, whether approval is needed |
| `POST /orders/:code/changes` | Same plus `confirmAmount` when it costs more (409 with `details.amount` otherwise) |
| `POST /orders/:code/changes/:id/approve`, `/reject`, `/withdraw` | Answer a shop's proposal, or withdraw one's own request |
| `GET /notifications`, `POST /notifications/read` | In-app history; `{ids}` or all |

### Seller (`/api/seller`)

| | |
| --- | --- |
| `GET /logistics`, `PUT /logistics` | Pickup & Delivery Preferences, with what the admin allows and what customers will actually see |
| `GET /orders` | Each order adds `pickupMethod`, `returnMethod`, `pickupLeg`, `returnLeg`, `statusLabel`, `returnAssignment`, `pendingChange`, `changeHistory`, `timeline`, `cashToCollect` (with balance), actions with `needsPieces` |
| `POST /orders/:code/advance` | New steps: `accept`, `dropoff` (customer's code + `pieces`), `quality`, `readyCollect`, `handback` (collection code). `receive` takes optional `pieces`. Hand-overs are claimed once: a repeat gets 409 |
| `/orders/:code/return-assignment` (`GET`, `/estimate`, `/personal`, `/broadcast`, `/broadcast/cancel`) | The hybrid assignment for the return trip, same as `/assignment` for the pickup |
| `GET /orders/:code/changes`, `POST /changes/preview`, `POST /changes` | Propose a change; always waits for the customer |
| `POST /orders/:code/changes/:id/approve`, `/reject`, `/withdraw` | |
| `GET /notifications`, `POST /notifications/read` | |

### Admin (`/api/admin`)

| | |
| --- | --- |
| `GET /logistics/settings`, `PUT /logistics/settings` | Global switches, default fees, timings, with the audit log |
| `GET /logistics/shops/:id`, `PUT /logistics/shops/:id` | One seller's preferences, under the same rules |
| `GET /orders/:code` | Adds legs, timeline, return assignment, changes, adjustments, balance |
| `GET /assignments/escalations` | Now also lists return trips no driver took (`trip: delivery`) |

### Driver (`/api/driver`)

| | |
| --- | --- |
| `GET /jobs/:id` etc. | Jobs add `tripType` (`PICKUP` / `RETURN`), `tripLabel`, `from`, `to`, `shop.phone` |
| `GET /requests` | Broadcasts add `tripType`, `tripLabel`; a return's distance is to the shop |
| `POST /jobs/:id/cancel` | Also gives back a seller-arranged return before the shop hands the clothes over |
| `GET /notifications`, `POST /notifications/read` | |

## Booking lifecycle

`order.stage` keeps its seven values, so every existing screen and report still works. The detailed status is
worked out from the stage, the methods and the assignment (`logistics.statusOf`). A status that does not apply
to the chosen methods never appears.

| Stage | Self drop-off / self collection shows | Seller pickup / seller delivery shows |
| --- | --- | --- |
| 0 Booked | Awaiting customer drop-off | Pickup driver assignment pending, or Pickup driver assigned |
| 1 Pickup assigned | (skipped) | Pickup driver assigned |
| 2 Picked up | Clothes received at store (drop-off confirmed with code) | Pickup in progress, then Clothes received at store |
| 3 Processing | Laundry processing, then Quality check | same |
| 4 Ready | Ready for collection (collection code issued now) | Return driver assignment pending, Return driver assigned |
| 5 Out for delivery | (skipped) | Out for delivery |
| 6 Delivered | Collected by customer, then Completed | Delivered, then Completed |

Scenario A: drop-off with code and counted pieces → wash → quality → ready for collection → hand-back with code.
Scenario B: pickup by the hybrid assignment → driver OTP → shop confirms receipt → ready → return by the hybrid assignment → shop hands over → driver OTP.
Scenario C: drop-off, then the return by the hybrid assignment, to the return address. Scenario D: pickup by the hybrid assignment, then hand-back at the counter.

Orders without methods keep the old seven labels.

## Changes, edge cases and reminders

- Before the shop acts (any seller step or assignment action), a customer's change applies at once. After that it is a request the shop approves. A shop's proposal (e.g. "our driver is on leave") always waits for the customer. Nothing is changed silently.
- The pickup method is fixed once the clothes are at the shop. The return can change, with approval, until a driver has the clothes (`returnChangeAfterHandover`).
- Switching a leg to self-service cancels its jobs, assignment tasks and broadcast. Switching to a driver opens the hybrid assignment. Moving a driver leg's time recalculates the seller window (`assignment.recalculate`, which nothing used to call).
- A seller disabling an option, or the admin disabling a method, affects new bookings only. Existing bookings keep their methods; the shop can propose an alternative.
- Missed drop-off and uncollected orders are flagged and announced once each (to customer and shop), never cancelled automatically. The shop can still reject a booking before the clothes arrive.
- A self drop-off does not count against pickup-slot capacity.
- A shop that moves keeps the booked address on the order; the customer's order screen shows the new address too.

Notifications, all through the existing notifier (database-driven, claimed once) and also saved to the in-app
history: status changes with the detailed words; driver assigned for either trip (customer); received at shop;
drop-off reminder and missed drop-off; collection reminder and uncollected; change requested, proposed,
answered, or made. Reminders follow the new admin switch `logisticsUpdates`.

## Migration

1. Deploy the laundry backend, then the frontend. No script is needed.
2. At start-up the index sync drops `one_active_broadcast` and creates `one_active_broadcast_per_trip`. Until it has run there is briefly no broadcast lock, so deploy when few broadcasts are running. Check the log for "Index sync failed".
3. Existing orders, and bookings from an app version that sends no methods, keep the old flow. Existing shops offer all four methods at platform fees until they change their preferences.
4. Review Admin → Logistics Settings. The default pickup and delivery fees are the same values as in Fees, GST & Commission.
5. Rolling back: old code ignores the new fields. New-flow orders in progress would lose their self-service steps in the seller app, so finish or cancel them first.

## Testing

`npm run test:assignment` runs 102 tests, all passing: the 84 existing assignment and flow tests, unchanged,
plus 18 in `tests/logistics.test.js`:

- the four combinations end to end (A to D), each checking fees, which jobs exist (none for a self-service leg), statuses, codes and the final state
- a return trip won through a zone broadcast by an independent driver; a driver giving a return back
- options and fees from the server whatever the app sends; addresses outside a shop's zones refused for driver legs only
- admin switch-off honoured at checkout and not overridable by the seller; seller fee and opening hours applied; a seller cannot remove every way back
- changes: applied before the shop acts with the fee settled; needing approval and confirmation afterwards; a shop's proposal waiting for the customer; pickup fixed after drop-off
- duplicate hand-over refused; missed drop-off announced once and not cancelled; in-app history; a method-less booking keeps the old flow

`npm test` (offers and content) has the same 3 failures as before this work, in `offers.test.js`.

The frontend builds (`vite build`). The screens have not been clicked through in a browser.

## Environment variables

Nothing new. `MONGODB_URI` needs a replica set (already required): applying a change that refunds to the wallet
uses a transaction.

## Known gaps

- An extra amount from a change is collected in cash at the last hand-over. There is no online top-up.
- A change request's address can only be one of the customer's saved addresses.
- Admins can read and set one seller's preferences through the API, but there is no admin screen for that yet.
- The seller and driver apps record notification history through the API, but only the customer app has a screen for it.
- "Seller delivery by the shop itself" (`dispatch` step) still exists alongside the hybrid assignment for returns.
