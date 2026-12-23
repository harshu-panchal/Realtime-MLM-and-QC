# Conversion checklist: Laundry Driver app

Status words: **Verified** (ran it and saw it work), **Built, not tested** (code written, needs a device test), **Blocked** (cannot be finished; reason given).

## 0. Discovered inputs

| Item | Value | Source |
|---|---|---|
| Target app | Laundry driver (pickup/delivery partner of the laundry module) | User message: "laundarydriver … https://myrealtime.in/driver" |
| Web route | `/driver/*` | `frontend/src/core/routes/AppRouter.jsx:170`, `frontend/src/modules/laundry-driver/routes/router.jsx:7` |
| Web source | `frontend/src/modules/laundry-driver/` (+ shared `laundry-app/api/geo.js`, `laundry-app/api/maps.js`, `laundry-app/hooks/useLiveShare.js`, `laundry-app/components/LiveMapCore.jsx`, `LeafletMap.jsx`, `core/firebase/useLaundryPush.js`) | repo |
| Backend | `backend/app/laundry/routes/driver/*` reached through `backend/app/routes/laundryGatewayRoutes.js` (`/api/laundry-driver/*` → `/api/driver/*`) | repo |
| Flutter wrapper | None in the repo | Searched the whole repo. The user's request and `google-services.json` stand in for it. |
| App name | Realtime Laundry Driver | Web logo text "Realtime" + tag "Driver"; same naming as the seller app ("Realtime Laundry Seller") |
| Android package | `com.realtime.laundarydelivery` | User's choice (AskUserQuestion answer) + `google-services.json` client entry |
| Version | 1.0.0 (versionCode 1) | New app; no wrapper version exists |
| API base URL | `https://myrealtime.in/api` (driver API `…/laundry-driver`, policies `…/laundry-media/content/driver`) | User message; `frontend/src/core/api/resolveApiBaseUrl.js` |
| Icon / splash | `frontend/public/rlogo.png` | User message (same as the seller app) |
| Maps key | `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` in `.env` / `eas.json` (public browser key, same as the web's `VITE_GOOGLE_MAPS_API_KEY`) | `frontend/.env` |
| Firebase | `google-services.json` (client `com.realtime.laundarydelivery`) | User upload |
| Test login | **None created** (see §3) | — |

## 1. Screens (guard: driver token; public = no token)

| Web path | Web file | Guard | Native | Status |
|---|---|---|---|---|
| `/` Login (OTP, or password from shop) | `components/AuthScreen.jsx` | public | `src/screens/AuthScreen.js` | Built, not tested |
| `/register` | `components/AuthScreen.jsx` (register) | public | same | Built, not tested |
| `/jobs` (awaiting approval / dashboard, online switch, stats, onboarding fee + Add Money, invitations, alerts, pickups/deliveries tabs, overview map, job cards, offer sheet, zone-request sheet) | `pages/Jobs.jsx`, `OfferSheet`, `ZoneRequestSheet`, `SellerInviteCard` | token | `src/screens/Jobs.js` | Built, not tested |
| `/jobs/:id` (trip steps, contact, booked items, add-ons sheet, counts, cash, photo, OTP, give back, missed) | `pages/JobDetail.jsx`, `AddExtraItemsSheet` | token | `src/screens/JobDetail.js` | Built, not tested |
| `/jobs/:id/navigate[?to=shop]` | `pages/Navigate.jsx` | token | `src/screens/Navigate.js` | Built, not tested |
| `/requests`, `/requests/:id` | `pages/Requests.jsx` | token | `src/screens/Requests.js` | Built, not tested |
| `/history` | `pages/History.jsx` | token | `src/screens/History.js` | Built, not tested |
| `/profile` | `pages/Profile.jsx` | token | `src/screens/Profile.js` | Built, not tested |
| `/verification` | `pages/Verification.jsx` | token | `src/screens/Verification.js` | Built, not tested |
| `/verification/:step` (personal, selfie, identity, licence, registration) | `pages/VerificationStep.jsx`, `DocumentPhoto` | token | `src/screens/VerificationStep.js` | Built, not tested |
| `/support?tab=support\|terms` | `pages/Support.jsx` | token | `src/screens/Support.js` | Built, not tested |
| Terms / helpline sheet on login | `DriverPolicies.jsx` (`DriverAuthLegalBar`) | public | `src/components/DriverPolicies.js` | Built, not tested |
| Tab bar (Jobs, Requests + badge, History, Profile) | `components/TabBar.jsx` | token | `src/components/TabBar.js` | Built, not tested |

## 2. APIs (all under `https://myrealtime.in/api/laundry-driver` unless noted; Bearer token)

| Method + path | Payload → response | Used by | Status |
|---|---|---|---|
| POST `/auth/otp` | `{phone}` → `{sent, demoOtp?}` | Login/Register | Built, not tested (real SMS on live server) |
| POST `/auth/login` | `{phone, otp, name}` → `{token, driver}` | Login | Built, not tested |
| POST `/auth/password-login` | `{phone, password}` → `{token, driver}` | Login (shop-created driver) | Built, not tested |
| POST `/auth/register` | `{phone, otp, name}` → 201 `{token, driver}` | Register | Built, not tested |
| POST `/auth/logout` | – → 204 | Profile | Built, not tested |
| GET `/me` | → `{driver}` | session, Jobs, Profile, Verification | Built, not tested (route live: 401 without token) |
| PATCH `/me/online` | `{online}` | Jobs | Built, not tested |
| POST `/me/location` | `{lat,lng,accuracy}` | live share (every 15 s while online) | Built, not tested |
| POST `/me/current-location` | `{location, address, area, city, pincode}` | account location | Built, not tested |
| PUT `/me/personal` | `{dob,address,city,pincode,emergencyPhone}` | Verification step | Built, not tested |
| GET `/me/documents/:type/:side` | → file | DocumentPhoto preview | Built, not tested |
| POST `/me/documents/:type` | FormData `front`, `back`, fields | Verification step | Built, not tested |
| POST `/me/submit` | `{consent}` | Verification | Built, not tested |
| GET `/me/onboarding-fee/deposits/settings`, GET `/me/onboarding-fee/deposits`, POST `/me/onboarding-fee/deposits` (FormData `amount, utr, file`) | | Jobs (Add Money) | Built, not tested |
| GET `/jobs/dashboard` | → `{driver,today,stats,offer,pickups,deliveries}` | Jobs (10 s refresh) | Built, not tested |
| GET `/jobs/:id` | → `{job, items, customerLive, canAddOns, cashDue, total, addOns}` | JobDetail, Navigate, OfferSheet | Built, not tested |
| POST `/jobs/:id/accept`, `/decline`, `/trip` `{status}`, `/complete` (FormData `otp, photo, bags, pieces, weightKg` or `cashStatus, collected`), `/cancel` `{reason}`, `/missed` `{reason}` | | Jobs, JobDetail | Built, not tested |
| GET `/jobs/:id/addons/catalog`, POST `/jobs/:id/addons` `{items}` | | AddExtraItemsSheet | Built, not tested |
| GET `/requests`, POST `/requests/:id/accept`, `/reject` | | requests context (5 s refresh while online) | Built, not tested |
| GET `/sellers`, POST `/sellers/:id/accept`, `/decline`, DELETE `/sellers/:id` | | requests context (10 s refresh) | Built, not tested |
| GET `/history` | | History | Built, not tested |
| GET/POST `/payout` | | History (15 s refresh) | Built, not tested |
| GET/POST `/remittance` `{reference}` | | History (15 s refresh) | Built, not tested |
| POST/DELETE `/push` `{token}` | | push registration | Built, not tested |
| GET `/api/laundry-media/content/driver` | → policies + helpline | DriverPolicies, Support | Verified (GET returns the admin content) |

## 3. Auth (backend)

- OTP login: `/auth/otp` then `/auth/login` or `/auth/register` with a 4-digit code. On the live server (`NODE_ENV=production`) the OTP is a real SMS (`backend/app/laundry/config/env.js`); demo OTP 1234 only outside production.
- Password login: only for drivers a shop created (`loginMethod: 'password'`); password stored with **bcrypt** (salt 10) in a pre-save hook (`backend/app/laundry/models/Driver.js:122-127`), compared with `bcrypt.compare`.
- Session: opaque random token (32 bytes) sent as `Authorization: Bearer`; stored hashed in `Session`, lives 30 days. No refresh. 401 = signed out. Logout deletes the session and takes the driver offline.
- Web stores the token in localStorage `freshfold-driver-token` → native SecureStore, same key.
- **Test account not created:** creating one needs a real SMS OTP to a real phone and would add a fake driver to the live database. Only unauthenticated checks were run. To test fully, give a test driver number (or a shop-created driver with a password).

## 4. Design tokens (web `styles/index.css`, `pages.css`)

Blue #0a55f0 / dark #0433c2 / light #4a86ff / soft #e8f0ff; ink #101012; muted #7c7f87; subtle #62656d; fill #f4f4f6; fill-strong #ececee; border #e3e3e7; card-border #ececef; green #0b6b52; success bg #def5ec / ink #0b5a47; amber bg #fdf0d3 / ink #7a4d05; error #c62828 / bg #fde8e8. Radius 18 (fields, buttons), cards 22. Hero gradient 150° #0433c2→#0a55f0→#2f7bff; auth hero fade 180° to white. System font. App column max 420 px, page padding 20. Note: later `.button--soft` rule wins (blue-soft background, blue text); `--hair`/`--bg` are undefined in the driver app, so those borders/backgrounds do not render on the web either.

## 5. Native capabilities (no Flutter wrapper; taken from the web)

| Capability | Web | Native | Status |
|---|---|---|---|
| Push | `useLaundryPush('driver')`, FCM token → `/push`, removed on logout | expo-notifications device (FCM) token, same API; tap opens `link` (`/driver/jobs/:id`, `/driver/requests/:id`) | Built, not tested |
| Live location while online | `useLiveShare` (watchPosition, send every 15 s) | expo-location foreground watch, same timing | Built, not tested |
| Current location + address | `getPosition` + Google Geocoder | expo-location + Geocoding REST | Built, not tested |
| Camera / files | `<input type=file capture>` | expo-image-picker (camera, front camera for selfie, gallery) + expo-document-picker (PDF) | Built, not tested |
| Maps | Google Maps JS (fallback Leaflet/OSM) | react-native-maps (Google), markers + polylines (dashed) | Built, not tested |
| In-app navigation route | Google Routes library | Routes API REST, straight-line fallback | Built, not tested |
| Call / WhatsApp / email / Google Maps links | `tel:`, `wa.me`, `mailto:`, maps URL | `Linking.openURL` | Built, not tested |
| Back button | browser history | in-app history; sheets close first; never logs out | Built, not tested |

## 6. Web-only code replaced

View Transitions → Animated slide/fade; `<dialog>` sheet → Portal bottom sheet; localStorage → SecureStore/AsyncStorage; `document.visibilitychange` → AppState; `Intl` date formatting kept (Hermes supports it); Leaflet → react-native-maps; iframe map embed → map fallback card; `URL.createObjectURL` previews → file URI / base64 data URI.

## 7. State and data fetching (same as the web)

Session context (token, driver, request; any response carrying `driver` updates it), Location context (live share + account location), Requests context (5 s requests poll while online, 10 s sellers poll), `useResource(path, {interval})` with latest-response-wins and "keep last data on refresh error". Polls pause when the app is in the background, like the web's `visibilityState` checks.

## 8. Left out

Nothing from `/driver` is left out. Other apps (customer laundry app, seller, admin) are not part of this app.

## 9. Checks run on the code

| Check | Result |
|---|---|
| `npx expo lint` (eslint, React Compiler rules) | Verified: 0 errors, 0 warnings |
| `npx expo-doctor` | Verified: 20/20 checks passed (after `npx expo install --fix`) |
| `npx expo export --platform android` | Verified: Hermes bundle builds (7.1 MB) |
| Web `vite build` after the AuthScreen.jsx change | Verified: builds |
| Release APK `assembleRelease` | Verified (built): `backend/release/realtime-laundry-driver-v1.0.0.apk`, 56.3 MB; aapt2: `com.realtime.laundarydelivery`, 1.0.0 / 1, minSdk 24, targetSdk 36, arm64-v8a + armeabi-v7a. Not yet run on a device (§11). |

## 10. Known differences from the web (on purpose)

- Support page: the web's tab pill always sits on the left and both labels are grey (CSS quirk). The app does the same. The app page scrolls; on the web the page is fixed height. It scrolls natively so long terms text can be read.
- MapPreview (address only, no coordinates): the web shows a Google iframe. The app geocodes the address and shows a pin on the native map, with "Open in Google Maps". If geocoding fails, it shows the web's own fallback card.
- `--hair` / `--bg` borders and backgrounds are undefined on the web, so they are not drawn in the app either.

## 11. Device test list (status: Built, not tested)

1. Install the APK, open it: the splash shows, then the login screen with the logo and van.
2. Login: the phone field takes 10 digits only; OTP is sent on focus; the eye icon shows and hides the password (shop-created driver).
3. Register: back button, OTP, name, then Verification.
4. Verification: each step, camera (front for selfie), gallery, PDF, date pickers, GPS address fill, submit with consent.
5. Jobs: online switch, live location permission asked on first use, offer sheet, zone request sheet, accept/decline, map, Navigate, Call.
6. Job detail: trip steps, add-ons, counts, cash, photo, OTP complete, give back, missed.
7. Navigate: route line, turn banner, re-centre, Open in Google Maps.
8. Requests, History (payout, remittance), Profile, Support tabs, Log out.
9. Push: a notification tap opens the right job/request.
10. Back button: closes sheets first, goes back through screens, exits at the root, never logs out.
11. Google map tiles show (needs Maps SDK for Android allowed for this package + SHA-1).
