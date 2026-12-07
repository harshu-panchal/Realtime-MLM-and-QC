# Hybrid driver assignment: seller personal drivers and zone broadcast

How a partner-shop pickup finds a driver.

1. The booking arrives and waits for the seller's **estimate** (`AWAITING_ESTIMATE`).
2. The seller enters how long they need to find their own driver. The server turns that into a deadline
   (`PERSONAL_WINDOW`). The seller may assign one of their **personal drivers**; the driver accepts or declines.
3. When the deadline passes with no driver, the window closes (`PERSONAL_ASSIGNMENT_EXPIRED`). Only now can the seller
   **broadcast** the booking to eligible online independent drivers in the zone (`BROADCASTING`). The first valid
   acceptance wins. If nobody takes it the seller may retry, up to the admin's limit (`BROADCAST_FAILED`), then an admin is alerted.
4. A driver who accepted may give the pickup back. The booking returns to the seller's workflow.

Nothing here applies to orders without a partner shop, or to orders placed before this feature. They are dispatched as before.

## Files

New, under `laundry-backend/src/`:

| Area | Files |
| --- | --- |
| Models | `models/SellerDriverLink.js`, `models/ZoneBroadcast.js` (also `ZoneBroadcastResponse`), `models/AssignmentTask.js`, `models/AssignmentAuditLog.js` |
| Services | `services/sellerDrivers.js`, `services/assignment.js`, `services/broadcast.js`, `services/driverEligibility.js`, `services/driverCancel.js`, `services/assignmentSettings.js`, `services/trips.js`, `services/notifications.js` |
| Routes | `routes/seller/drivers.js`, `routes/seller/assignment.js`, `routes/driver/sellers.js`, `routes/driver/requests.js` |
| Tests | `tests/assignmentModels`, `sellerDrivers`, `assignmentWindow`, `zoneBroadcast`, `trips`, `driverCancel`, `adminDrivers` (`.test.js`) |

Changed: `models/Driver.js`, `Job.js`, `JobEvent.js`, `Order.js`, `Settings.js`; `routes/admin/{assignments,drivers,index,notifications,orders}.js`,
`routes/driver/{auth,index,jobs}.js`, `routes/seller/index.js`, `routes/customer/orders.js`; `services/{orders,dispatch,notifier,push}.js`; `index.js`; `tests/flow.test.js`.

Frontend, under `frontend/src/modules/`:

- `laundry-admin`: new `pages/DriverManagement.jsx` and `pages/AssignmentSettings.jsx`; `navItems.js` and `LaundryAdmin.jsx` link them.
- `laundry-seller`: new `Drivers.jsx` (a Drivers tab) and `Assignment.jsx` (the panel inside each booking); `Dashboard.jsx`, `Orders.jsx`, `seller.css` changed.
- `laundry-driver`: new `pages/Requests.jsx` (New requests tab, invitations); `App.jsx`, `components/TabBar.jsx`, `pages/JobDetail.jsx` ("Give it back"), `styles/pages.css` changed.

## Database changes

All additions are optional fields or new collections. No existing document is rewritten.

- **`sellerdriverlinks`** (new). `shop`, `driver`, `phone`, `name`, `status` (invited, active, declined, removed). A seller never creates a driver; this is only a link by phone number. Unique per live `(shop, phone)`.
- **`zonebroadcasts`** and **`zonebroadcastresponses`** (new). One row per attempt. Unique partial index `one_active_broadcast` on `orderCode` where `status: active` is the lock. Responses are unique per `(broadcast, driver)`.
- **`assignmenttasks`** (new). Persistent scheduler queue, `key` unique, lease fields, expires 7 days after finishing.
- **`assignmentauditlogs`** (new). Who changed which setting, from what to what.
- **`orders.assignment`** (new optional subdocument): `state`, `estimatedMinutes`, `personalDeadlineAt`, `driverType`, `broadcastCount`, `escalated`. Set on new partner-shop orders only.
- **`jobs`**: `assignmentType` (admin, auto, personal, broadcast), `shopRef`, `broadcast`, and the trip status fields from `trips.js`.
- **`jobevents`**: append-only audit rows; `leg`, `location` added.
- **`drivers`**: `serviceZones[]`, `laundryEnabled`, `blockedReason`.
- **`settings.assignment`**: see the table below. `settings.autoNotifications.tripUpdates` added.

## Admin settings (`settings.assignment`)

Edited in Admin, Driver Management, Assignment Settings. Every value is validated on the server (whole numbers, inside the range shown) and each change is written to `assignmentauditlogs` with the admin's email.

| Setting | Default | Range |
| --- | --- | --- |
| personalDriversEnabled | on | |
| driverSelfRegistration | on | |
| independentDriversEnabled | on | |
| zoneMatching | on | |
| adjacentZones | off | |
| autoBroadcast | off | |
| personalMinutesDefault / personalMinutesMax | 60 / 240 | 5 to 1440 |
| pickupBufferMinutes | 30 | 0 to 720 |
| personalOfferMinutes | 15 | 1 to 240 |
| broadcastSeconds | 300 | 30 to 3600 |
| maxBroadcastRetries | 3 | 0 to 20 |
| maxActiveBookings | 5 | 1 to 50 |
| maxBroadcastRadiusKm | 10 | 1 to 100 |
| escalationMinutes | 30 | 1 to 1440 |
| driverCancelLimitPerDay | 3 | 0 to 50 (0 switches giving back off) |

`requireAdminVerification` exists in the schema but is **not** a control: no code reads it, so the admin page does not show it. Drivers always need admin approval.

## API

All paths are served by the laundry service and reach the browser through the main API's gateway: `/api/laundry-seller/*`, `/api/laundry-driver/*`, `/api/laundry-admin/*`.

### Seller (`/api/seller`)

| Method and path | What it does |
| --- | --- |
| `GET /drivers` | My drivers and pending invitations |
| `POST /drivers` | Invite by `{name, phone, email?, vehicleType?, vehiclePlate?, zones?}` |
| `DELETE /drivers/:id` | Remove a driver link (the driver account and past trips stay) |
| `GET /orders/:code/assignment` | State, deadline, drivers, broadcast preview. Times come from the server. |
| `POST /orders/:code/assignment/estimate` | `{minutes}` starts the window |
| `POST /orders/:code/assignment/personal` | `{linkId}` offers the pickup to one of my drivers |
| `POST /orders/:code/assignment/broadcast` | Starts a zone broadcast (only after the window ends) |
| `POST /orders/:code/assignment/broadcast/cancel` | Stops the running broadcast |

### Driver (`/api/driver`)

| Method and path | What it does |
| --- | --- |
| `GET /sellers` | Invitations and shops I work for |
| `POST /sellers/:id/accept` and `/decline` | Answer an invitation |
| `DELETE /sellers/:id` | Leave a shop |
| `GET /requests` | Open zone broadcasts for me (no customer details) |
| `POST /requests/:id/accept` | Atomic first-accept-wins. Losers get 409. |
| `POST /requests/:id/reject` | Decline (204). A declined booking is not offered to me again |
| `POST /jobs/:id/cancel` | `{reason}` gives an accepted, not yet collected pickup back |

### Admin (`/api/admin/assignments`)

| Method and path | What it does |
| --- | --- |
| `GET /settings`, `PUT /settings` | Read and change the rules; returns the audit log |
| `GET /drivers` | All drivers with review state, kind (personal or independent), zones, bookings |
| `POST /drivers/:id/service` | `{serviceZones?, laundryEnabled?}` where a driver works |
| `GET /zone-availability` | Drivers able to work in each zone, and how many are online |
| `GET /broadcasts?status=&limit=` | Broadcast history |
| `GET /escalations` | Bookings no driver took |
| `GET /history/:code` | The audit trail of one booking |

Approve, reject and suspend a driver with the existing `/api/admin/drivers/:id/...` routes.

## Background scheduler

`startAssignmentScheduler()` runs from `index.js` after the dispatcher. It does not depend on one process staying up.

- Every deadline is a row in `assignmenttasks` (`personal_deadline:<code>`, `broadcast_expiry:<code>`, `escalate:<code>`), keyed so scheduling twice is one task.
- A tick every **10 s** claims due tasks with a 60 s lease. A worker that dies leaves its lease to lapse, and the next tick takes the task. Handlers are idempotent: running one twice changes nothing.
- The same tick **reconciles** state that lost its task: a window past its deadline, a broadcast past its expiry, a broadcast won but never turned into a trip (after 60 s), a broadcasting booking with no live broadcast.
- All times are computed on the server and stored in UTC. The apps show the server's clock, not the phone's.
- Cancelling a booking cancels its tasks and any running broadcast.

## Notifications (FCM)

Sent by the notifier (checks every 5 s) from database state, with a "pushed" flag claimed first, so a retry or a second server does not send twice. Without Firebase credentials nothing is sent and the apps still work by polling.

| Type | To | Deep link |
| --- | --- | --- |
| `order.new` | seller | `/laundaryseller/orders/:code` |
| `assignment.window_ended` | seller | `/laundaryseller/orders/:code` |
| `assignment.driver_accepted` | seller | `/laundaryseller/orders/:code` |
| `assignment.driver_released` | seller | `/laundaryseller/orders/:code` |
| `assignment.broadcast_failed` | seller | `/laundaryseller/orders/:code` |
| `trip.offered` | driver | `/driver/jobs/:id` |
| `trip.request` (zone broadcast) | driver | `/driver/requests/:id` |
| `trip.cancelled` | driver | `/driver/jobs/:id` |
| `order.status`, `trip.driver_on_the_way`, `trip.driver_arrived`, `trip.driver_heading_to_shop`, `trip.driver_at_shop` | customer or seller | order pages |

A push never carries a customer's name, phone or address. Broadcast requests show locality, zone, pickup slot, distance and estimated earning only.
Screens refresh by polling (seller 10 s, driver 5 s, admin 15 to 20 s), so a missed push only delays an update.

## Environment variables

Nothing new is required.

| Variable | Used for |
| --- | --- |
| `MONGODB_URI` | database. A replica set is needed for order cancellation transactions |
| `ADMIN_GATEWAY_KEY` (laundry) = `LAUNDRY_GATEWAY_KEY` (main API), 32+ characters | admin requests through the gateway |
| `FIREBASE_SERVICE_ACCOUNT` or `FIREBASE_SERVICE_ACCOUNT_FILE` | push notifications. Optional |
| `GOOGLE_MAPS_SERVER_KEY` | road distance for earnings. Without it, straight-line estimates are used |
| `LAUNDRY_API_URL` (main API) | where the gateway finds the laundry service |

A broadcast also needs the **pickup rate per km** (Admin, Fees, GST & commission) and a shop location, because the winner's earning comes from them.

## Migration

1. Deploy the laundry backend, then the frontend. No script is needed: new fields are optional and new collections are created on first use.
2. At start-up the service builds the new indexes (`ZoneBroadcast`, `ZoneBroadcastResponse`, `SellerDriverLink`, `AssignmentTask`, and `Job` as before). The unique active-broadcast index is the broadcast lock, so wait for "Index sync failed" **not** to appear in the log before relying on it.
3. Orders created before the deploy have no `assignment` and keep the old auto-dispatch. Only new partner-shop orders start in `AWAITING_ESTIMATE`.
4. In Admin, Fees, GST & commission set the pickup rate per km. Then review Admin, Assignment Settings. `autoBroadcast` is off by default; leave it off until sellers are used to the flow.
5. Optionally set each driver's zones in Driver Management. A driver with no zones can work in any zone.
6. Rolling back: ignore the new fields. Old code never reads them. Orders already in `BROADCASTING` would stop being managed, so switch `independentDriversEnabled` off and let broadcasts end first.

## Test results

`npm run test:assignment` runs 84 tests, all passing. The whole laundry suite runs 107 tests; the only failures are 3 in `offers.test.js` (discount amounts), which fail the same way without any of this work.

### The 24 scenarios

| # | Scenario | Covered by |
| --- | --- | --- |
| 1 | Seller adds a driver | sellerDrivers: invites a number that has no account yet |
| 2 | Existing driver accepts the invitation | sellerDrivers: only lets the invited number answer, and only once |
| 3 | Independent driver registers | sellerDrivers: limits registration to invited numbers when self-registration is off. The OTP registration itself is existing code |
| 4 | Admin approves the driver | sellerDrivers: stays unusable until an admin approves. Approval uses the existing admin route |
| 5 | Seller receives a booking | assignmentWindow: starts every partner-shop booking waiting for the estimate |
| 6 | Seller enters the estimate | assignmentWindow: works out the deadline on the server |
| 7, 8 | Assigns a personal driver, who accepts | assignmentWindow: assigns a personal driver, who then answers |
| 9 | Deadline passes | assignmentWindow: expires the window when the deadline passes, once |
| 10 | Broadcast becomes available | zoneBroadcast: cannot start before the seller's own-driver time has ended |
| 11, 12 | Seller broadcasts, drivers get it | zoneBroadcast: asks only drivers who are verified, online, live, near and free; pushes the request |
| 13, 14 | First accepts, others cannot | zoneBroadcast: gives the booking to the first driver to accept, even when many accept at once |
| 15 | Nobody accepts, retry | zoneBroadcast: expires on its own, retries, stops at the retry limit, then flags an admin |
| 16, 17 | Driver gives it back, seller reassigns | driverCancel: returns the booking to the seller, who assigns someone else |
| 18 | Slot changes | assignmentWindow: shortens the deadline when the pickup slot moves closer. See the gap below |
| 19 | Existing bookings unaffected | assignmentWindow: leaves older bookings and general bookings alone; flow.test |
| 20 | Server restarts with tasks pending | assignmentWindow: recovers a window whose task was lost; picks up a task whose worker died |
| 21 | Driver loses internet | driverCancel: answers a repeated accept without a second job; zoneBroadcast: repairs a win that never became a trip |
| 22 | Driver online but occupied | assignmentWindow: only offers drivers who are verified, online and free at that time |
| 23 | Driver removed by the seller | driverCancel: keeps the booking and its history when a seller removes the driver |
| 24 | Booking cancelled during a broadcast | zoneBroadcast: cancels the broadcast and tells drivers it is gone |

### The 15 security and edge cases

1 assignmentWindow: keeps one seller out of another seller's bookings and drivers; zoneBroadcast: keeps one seller from broadcasting another's booking.
2 driverCancel: repeated accept. 3 zoneBroadcast: simultaneous accepts, one winner.
4 zoneBroadcast: re-checks the driver at the moment of accepting. 5 sellerDrivers: keeps unapproved drivers offline.
6 zoneBroadcast: matches drivers to the zone. 7 assignmentWindow: free at that time.
8 assignmentWindow and zoneBroadcast: cancelling the booking ends the task, the request and the broadcast.
9 driverCancel. 10 assignmentWindow: shortens the deadline. 11 driverCancel: never offers a booking already picked up.
12 driverCancel and sellerDrivers: removing a link keeps history. 13 flow.test and assignmentWindow: older bookings.
14 zoneBroadcast: pushes once per driver; the accept claim is atomic. 15 assignmentWindow and zoneBroadcast: recovery tests.

## Known gaps

- **Slot change.** `assignment.recalculate()` shortens the deadline when a pickup slot moves, and is tested, but no customer or admin action changes a pickup slot today, so nothing calls it. When a reschedule feature is added it must call `recalculate(order)`.
- **Real-time** is polling plus FCM, not websockets.
- **Screens** are built and compile, but have not been clicked through in a browser by me. The API behind them is tested.
- **Driver cancel** covers pickups before the clothes are collected. Giving back a delivery goes through the helpline.
- **`offers.test.js`**: 3 failing tests that were failing before this work.
