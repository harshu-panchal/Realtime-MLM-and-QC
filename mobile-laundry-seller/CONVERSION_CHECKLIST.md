# Conversion checklist — Laundry Seller app (web → Expo)

Statuses: **Verified** (ran it and saw it work) · **Built, not tested** (code written and bundled, needs a device / a login) · **Blocked** (cannot finish; reason given).

Checks run on 2026-12-21: `npx expo lint` → clean · `npx expo-doctor` → 20/20 · `npx expo export --platform android` → bundled (4066 modules). No Android device or emulator on this machine, EAS CLI not logged in, so nothing has run on a phone yet.

Device: v1.0.0 APK closed on open on the user's phone; v1.0.1 (R8 minify off + crash log) **opens** on the user's phone (user report, 2026-12-22). Screens beyond opening not yet reported.

## Discovered inputs

| Input | Value | Source |
|---|---|---|
| Target app | Laundry seller (laundry shop owner) | User's request: "laundaryseller ka apk", Firebase package `com.realtime.laundaryseller` |
| Web frontend | `frontend/` (React + Vite); seller module `frontend/src/modules/laundry-seller/` | repo |
| Web route | `/laundaryseller/*` (aliases `/laundryseller`, `/laundry-seller` redirect to it) | `frontend/src/core/routes/AppRouter.jsx:175-192` |
| Backend | `backend/` (Express + MongoDB); seller API `backend/app/laundry/routes/seller/` | repo |
| Gateway | `/api/laundry-seller/*` → laundry module `/api/seller/*` (own login, no main-app JWT) | `backend/app/routes/laundryGatewayRoutes.js:100-110`, `backend/index.js:189` |
| Flutter wrapper | **Not in the repository.** Its inputs were supplied by the user instead: package name, `google-services.json`, logo | see Assumption A1 |
| App name | `Realtime Laundry Seller` | Assumption A2 |
| Android package | `com.realtime.laundaryseller` | User message + `google-services.json` client entry |
| Version | `1.0.0`, versionCode `1` | Assumption A3 |
| API base URL | `https://myrealtime.in/api` (seller API at `/laundry-seller`) | User confirmed; `GET /api/health` → 200 |
| Maps key | Google Maps browser key (public) | `frontend/.env` `VITE_GOOGLE_MAPS_API_KEY` (Geocoding + Places REST answered `OK`) |
| Firebase (push) | `google-services.json`, project `realtime-f6af4` | user upload → `mobile-laundry-seller/google-services.json` |
| Logo / icon / splash | `frontend/public/rlogo.png` (user's choice) | user message |
| Expo | SDK 58.1.4, RN 0.88.2, React 19.3.0 | `npx create-expo-app@latest` |

### Test account
**Not created.** Registering needs `POST /auth/otp`. The backend only skips the real SMS when it runs in demo-OTP mode (`backend/app/laundry/config/env.js`), and that cannot be confirmed from outside without sending one. A wrong guess would text a real number and leave a fake shop in the live database, so no account was made.
To finish the API checks: either give a test seller login (phone + password, recorded here only), or confirm the live server has `USE_MOCK_OTP=true` and allow a test shop to be registered.

## 1. Screens (all under `/laundaryseller`; guard = seller token)

The web seller app is one route that switches screens by state; the native app keeps that with one Expo Router route (`app/index.js`).

| # | Web screen (file) | Shown when | Native file | Status |
|---|---|---|---|---|
| S1 | Loading / error + "Try again" (`SellerApp.jsx`) | token, `/me` not loaded | `app/index.js` | Built, not tested |
| S2 | Auth: Log in / Register shop + OTP (`Auth.jsx`) | no token | `src/screens/Auth.js` | Built, not tested |
| S3 | Onboarding: steps, status card, Documents, Shop details (`Onboarding.jsx`) | `shop.status` ≠ approved | `src/screens/Onboarding.js` | Built, not tested |
| S4 | Dashboard shell: top bar (avatar, name, open switch, bell), notch tab bar, banners (`Dashboard.jsx`) | approved | `src/screens/Dashboard.js`, `src/components/BottomNav.js` | Built, not tested |
| S5 | Services tab (`Dashboard.jsx` `ServicesCatalog`) | tab services | `src/screens/Services.js` | Built, not tested |
| S6 | Add / edit service (`ServiceForm.jsx`) | inside S5 | `src/screens/ServiceForm.js` | Built, not tested |
| S7 | Orders tab: Active/Completed, filters, groups, cards, bulk assign, notification prompt (`Orders.jsx`) | tab orders | `src/screens/Orders.js` | Built, not tested |
| S8 | Order dialogs: OTP/pieces, dispatch, reject, propose, bulk assign, pending change (`Orders.jsx`) | inside S7 | `src/screens/Orders.js` | Built, not tested |
| S9 | Driver assignment panel per leg (`Assignment.jsx`) | inside order card | `src/screens/Assignment.js` | Built, not tested |
| S10 | Drivers tab (`Drivers.jsx`) | tab drivers | `src/screens/Drivers.js` | Built, not tested |
| S11 | Earnings tab (`Earnings.jsx`) | tab earnings | `src/screens/Earnings.js` | Built, not tested |
| S12 | Profile tab (`Profile.jsx`) | tab profile | `src/screens/Profile.js` | Built, not tested |
| S13 | Shop details + map (`ShopForm.jsx`, `LocationPicker.jsx`) | Onboarding / Profile | `src/screens/ShopForm.js`, `src/components/LocationPicker.js` | Built, not tested |
| S14 | Documents (`Documents.jsx`) | Onboarding / Profile | `src/screens/Documents.js` | Built, not tested |
| S15 | Payment details (`PayTo.jsx`) | Profile | `src/screens/PayTo.js` | Built, not tested |
| S16 | Pickup & delivery preferences (`Preferences.jsx`) | Profile | `src/screens/Preferences.js` | Built, not tested |
| S17 | Notification bell + sheet (`SellerNotifications.jsx`) | top bar | `src/screens/Notifications.js` | Built, not tested |

## 2. API calls (base `https://myrealtime.in/api/laundry-seller`, `Authorization: Bearer <token>`)

Errors: JSON `{ error }`; 204 has no body; 401 → sign out. "Route live" = the deployed server answers 401 without a login (route exists, auth guard on). Calls with a login wait for a test account.

| # | Method & path | Body | Response | Used by | Status |
|---|---|---|---|---|---|
| A1 | POST `/auth/login` | `{ phone, password }` | `{ token, shop, … }` | Auth | Verified error path (wrong login → 401 `Wrong phone number or password`); success path not tested |
| A2 | POST `/auth/otp` | `{ phone }` | `{ sent, demoOtp? }` | Auth (register) | Built, not tested (not called: could send a real SMS) |
| A3 | POST `/auth/register` | `{ ownerName, phone, otp, password }` | 201 `{ token, shop, … }` | Auth | Built, not tested |
| A4 | POST `/auth/logout` | – | 204 | Logout | Built, not tested |
| A5 | GET `/me` | – | `{ shop, … }` | Gate | Built, not tested (route live) |
| A6 | PUT `/me` | `{ ownerName, name, address, gstin, location }` | `{ shop… }` | Shop details | Built, not tested |
| A7 | PUT `/me/documents/:type` | multipart `file` | `{ shop… }` | Documents | Built, not tested |
| A8 | PUT `/me/photo` | multipart `file` | `{ shop… }` | Profile | Built, not tested |
| A9 | PUT `/me/payto` | `{ method, account }` | `{ shop… }` | Payment details | Built, not tested |
| A10 | PATCH `/me/open` | `{ open }` | `{ shop… }` | Top bar, Profile | Built, not tested |
| A11 | GET `/photos/:id?v=` (public) | – | image | Avatar | Verified (unknown id → 404, public route) |
| A12 | GET `/services` | – | `{ services, legacyCategories }` | Services | Built, not tested (route live) |
| A13 | POST `/services` | `{ categoryId, subcategoryId, itemName, price }` | 201 `{ service, services }` | Service form | Built, not tested |
| A14 | PUT `/services/:id` | fields or `{ status }` | `{ service, services }` | Service form, pause | Built, not tested |
| A15 | GET `/categories` | – | `{ categories }` | Service form | Built, not tested (route live) |
| A16 | GET `/subcategories/:categoryId` | – | `{ subcategories }` | Service form | Built, not tested |
| A17 | GET `/orders` (15 s) | – | `{ commissionHold, orders }` | Orders, banners, badge | Built, not tested (route live) |
| A18 | POST `/orders/:code/advance` | `{ step, otp?, pieces? }` | 204 | Order actions | Built, not tested |
| A19 | POST `/orders/:code/reject` | `{ reason }` | 204 | Reject | Built, not tested |
| A20 | POST `/orders/:code/changes` | `{ leg, method, reason }` | 201 | Propose | Built, not tested |
| A21 | POST `/orders/:code/changes/:id/approve·reject·withdraw` | `{}` | 200 | Pending change | Built, not tested |
| A22 | GET `/orders/:code/assignment` · `/return-assignment` (10 s) | – | view | Assignment | Built, not tested |
| A23 | POST `…/estimate` | `{ minutes }` | view | Assignment | Built, not tested |
| A24 | POST `…/personal` | `{ linkId }` | view | Assignment | Built, not tested |
| A25 | POST `…/broadcast` · `…/broadcast/cancel` | `{}` | view | Assignment | Built, not tested |
| A26 | POST `/orders/assignment/bulk-personal` | `{ codes, linkId, leg }` | `{ results }` | Bulk assign | Built, not tested |
| A27 | POST `/orders/assignment/bulk-broadcast` | `{ codes, leg }` | `{ results }` | Bulk assign | Built, not tested |
| A28 | GET `/drivers` (20 s) | – | `{ drivers }` | Drivers, bulk | Built, not tested (route live) |
| A29 | POST `/drivers` | invite fields | 201 `{ drivers, message }` | Invite | Built, not tested |
| A30 | POST `/drivers/credentials` | `{ name, phone, password }` | 201 `{ drivers, password }` | Create login | Built, not tested |
| A31 | PUT `/drivers/:id/password` | `{ password }` | `{ drivers, password }` | Reset password | Built, not tested |
| A32 | DELETE `/drivers/:id` | – | `{ drivers }` | Remove | Built, not tested |
| A33 | GET / PUT `/drivers/pricing` | settings | settings | Driver settings | Built, not tested (route live) |
| A34 | GET `/earnings` | – | earnings | Earnings | Built, not tested (route live) |
| A35 | POST `/earnings/payout` | – | 201 | Request payout | Built, not tested |
| A36 | POST `/earnings/driver-payouts/:driverId/confirm` | – | `{ ok }` | Driver payouts | Built, not tested |
| A37 | GET `/earnings/deposits/settings` · `/earnings/deposits` | – | bank / list | Add Money | Built, not tested (routes live) |
| A38 | POST `/earnings/deposits` | multipart `amount, utr, file` | 201 | Add Money | Built, not tested |
| A39 | GET / PUT `/logistics` | preferences | `{ values, allowed, effective, shop, slots }` | Preferences | Built, not tested (route live) |
| A40 | GET `/notifications` (15 s) | – | `{ unread, notifications }` | Bell | Built, not tested (route live) |
| A41 | POST `/notifications/read` | `{}` · `{ id }` | 204 | Mark read | Built, not tested |
| A42 | POST / DELETE `/push` | `{ token }` | 204 | Push registration | Built, not tested |

## 3. Auth (backend)
- Login: phone + password. Register: name + phone + password → 4-digit OTP → `POST /auth/register`.
- Token: random 32 bytes; server keeps `sha256(token)` in `ShopSession`, lifetime 30 days, no refresh. Native stores it in SecureStore (`laundry-seller-token`). Any 401 signs out. Logout: `DELETE /push` → `POST /auth/logout` → clear token.

## 4. Design tokens and shared components
- Tokens from `seller.css` → `src/theme.js` (colours, gradients, radii, shadows as RN `boxShadow`).
- Font: system (Roboto on Android). Icons: `lucide-react-native` (same names as web).
- Shared: bottom-sheet Dialog (`src/components/Dialog.js` over `Portal`), Select, Avatar, Badge, Buttons, Toggle, Segment/Chips, UploadRow, Message (alert/info/note/success/newbar), Spinner, EmptyCard, TopBar, BottomNav.

## 5. Flutter wrapper capabilities (inferred from the web's bridge; wrapper source absent)
| Capability | Native | Status |
|---|---|---|
| FCM push token for the shop | expo-notifications raw FCM token → `POST /push`; removed on logout; re-posted on token change | Built, not tested |
| Notifications in foreground / background / tapped | handler shows banner; tap opens Orders tab (also from a killed app) | Built, not tested |
| Device location | expo-location in Shop details (asked on first use) | Built, not tested |
| File upload | expo-document-picker / expo-image-picker | Built, not tested |
| `tel:` link | `Linking.openURL` | Built, not tested |
| App icon / splash | from `rlogo.png` | Built, not tested |
| Back button | closes dropdown/sheet first, then Profile section; never logs out | Built, not tested |
| Deep links | none in web seller code | n/a |

## 6. Web-only APIs and their native replacements
| Web | Native |
|---|---|
| `localStorage` (token, seen orders, push token) | SecureStore (token), AsyncStorage (others, same keys) |
| `<dialog>` bottom sheets | `Sheet` rendered through `Portal` (+ keyboard-controller) |
| Google Maps JS + Places + Geocoder | react-native-maps (Google) + Places (New) / Geocoding REST, same key |
| `navigator.geolocation` | expo-location |
| `<input type=file>` + FormData | document / image picker + FormData `{ uri, name, type }` |
| `<input type=time>` | `DateTimePickerAndroid.open` |
| `AudioContext` beep + `navigator.vibrate` | expo-audio (bundled wav) + `Vibration` |
| `Notification` API + web push | expo-notifications (local notification when app is in background) |
| `window.confirm` | `Alert.alert` |
| visibilitychange / focus | `AppState` 'active' |

## 7. State and data fetching
Same as web: `useState` per screen, session context = SellerApp, polling intervals unchanged (orders 15 s, notifications 15 s + on foreground, assignment 10 s + 250 ms countdown, drivers 20 s).

## 8. Left out (not this app)
Laundry admin, laundry customer, laundry driver, and the main MLM/grocery modules. Only `LocationPicker` + `maps.js` logic from laundry-admin is ported, because ShopForm uses them.

## Assumptions
- **A1** Flutter wrapper is not in the repo; the user supplied its inputs (package, Firebase config, logo) and asked to continue.
- **A2** App name `Realtime Laundry Seller`.
- **A3** Version `1.0.0` / versionCode `1`.
- **A4** Push contract = backend sends FCM `notification`+`data` to tokens saved by `POST /push`.

## Known web behaviour kept as-is
- Drivers → "Create a driver login" and "Reset password": the shared Dialog closes right after submit, so the "login created / password reset" screen never shows and a server error is not shown either (same on the web). The password stays visible on the driver's card (Show). Change on request.

## Device test list (to run on a phone with the APK)
1. Install, open: splash with logo, then Log in screen.
2. Register a shop (name, phone, password, OTP) → Onboarding; log out and log in with phone + password.
3. Onboarding: upload each document (PDF and photo), fill shop details, drag map pin, search an address, "Use my current location" (allow + deny).
4. After admin approval: Dashboard opens; switch tabs, bubble slides; top-bar open/closed switch.
5. Services: add, edit, pause/activate, category filter chips; dropdowns close on outside tap and on back.
6. Orders (with a test customer order): new-order beep + vibration, tab badge, banners on other tabs, accept, OTP dialog (keyboard does not cover it), reject with reason, offer another option, bulk assign, call link.
7. Assignment: start estimate, countdown ticks, assign own driver, ask nearby drivers, stop asking.
8. Drivers: settings save, invite, create login, show/hide password, reset password, remove.
9. Earnings: request payout, Add Money with receipt (dialog shows server errors), driver payout "Received".
10. Profile: change photo, open switch, each section and back button, Preferences time pickers and save, log out.
11. Push: app in foreground, background and killed — notification arrives; tapping opens Orders.
12. Airplane mode: every screen shows "No connection…" and nothing spins forever; back online → recovers.
13. Rotate / small screen / large font: no clipped buttons.
