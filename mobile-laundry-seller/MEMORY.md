# MEMORY — Realtime Laundry Seller (Expo)

Long-term notes for anyone continuing this app. Per-screen and per-API status lives in `CONVERSION_CHECKLIST.md`.

## 1. What this app is
Native Android app for **laundry shop owners** (the "laundry seller" role). It replaces the web seller app at `/laundaryseller`.
- Converted from: `../frontend/src/modules/laundry-seller/` (React web), backend `../backend/app/laundry/routes/seller/` (Express, reached via `/api/laundry-seller/*`).
- Flutter wrapper: not in the repo; its inputs (package, `google-services.json`, logo) came from the user.

## 2. Discovered inputs
| Item | Value | From |
|---|---|---|
| Name | Realtime Laundry Seller | assumption (no wrapper label) |
| Package | `com.realtime.laundaryseller` | user + `google-services.json` |
| Version | 1.0.0 (versionCode 1) | assumption (no pubspec) |
| API base | `https://myrealtime.in/api` | user |
| Maps key | `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` in `.env` and in `eas.json` (`build.production.env`) | copy of the web's public browser key, `frontend/.env` `VITE_GOOGLE_MAPS_API_KEY` |
| Firebase | `google-services.json` (project realtime-f6af4) | user upload |
| Logo | `assets/rlogo.png` | `frontend/public/rlogo.png` |
| Test login | none yet — see CONVERSION_CHECKLIST "Test account" | — |

## 3. Stack
Expo SDK 58.1.4 · React Native 0.88.2 · React 19.3.0 · Node 22.13+ (built with 24.18) · JavaScript only · New Architecture (mandatory).
- expo-router — single route `app/index.js`; screens switch by state like the web.
- expo-secure-store (token) · @react-native-async-storage/async-storage (seen orders, push token).
- lucide-react-native + react-native-svg — same icons as web; nav notch SVG; page glows.
- expo-linear-gradient — hero/top bar/primary button gradients.
- react-native-maps (Google) + expo-location — shop location picker; Places (New) + Geocoding REST with the same key.
- expo-image-picker (photo), expo-document-picker (documents, receipt; PDF allowed).
- expo-notifications — raw FCM token, foreground banner, tap → Orders tab.
- expo-audio (+ its peer expo-asset) — new-order beep `assets/new-order.wav`.
- @react-native-community/datetimepicker — opening hours (`DateTimePickerAndroid.open`, `onValueChange`; `onChange` is deprecated in 9.x).
- react-native-keyboard-controller (needs react-native-reanimated + react-native-worklets) — keeps inputs above the keyboard in pages and sheets.
- `.npmrc` has `legacy-peer-deps=true`: react-dom 19.3.1 (pulled by expo-router) vs react 19.3.0 peer clash otherwise blocks installs.

## 4. Folder structure and conventions
```
app/_layout.js        root: providers, error boundary, splash, notification handler, channel
app/index.js          the one route: loading/error → Auth | Onboarding | Dashboard
src/config.js         API base + maps key from EXPO_PUBLIC_* env
src/api/client.js     the only fetch wrapper; src/api/maps.js Places/Geocoding REST
src/session/          SessionContext (token, shop payload, request/act/reload/logout, push, openOrders)
src/push.js           channel, permission, FCM token register/remove
src/touch.js          app-wide touch bus (outside-tap for Select, first-touch push register)
src/theme.js          every colour, radius, shadow, type size (from seller.css)
src/components/       shared UI; Portal.js renders sheets above everything (no RN Modal)
src/screens/          one file per web component (Orders.js ↔ Orders.jsx …)
src/hooks/            useOrders (15 s poll + beep), useBackHandler
src/utils/            format (₹, dates, IST today), location, pick
assets/               icon, adaptive icon, splash, notification icon, beep, rlogo
```
- Names mirror the web files so a web change maps to one native file.
- Styles: `StyleSheet.create` per file, values from `src/theme.js`.
- New screen: add `src/screens/X.js` and render it from its parent's state (the web seller app has no inner URLs).

## 5. Auth
- Login phone+password; register name+phone+password → 4-digit OTP → register. Same endpoints as web.
- Token (opaque, 30-day server session, no refresh) in SecureStore key `laundry-seller-token`.
- Every request sends `Authorization: Bearer`. Any 401 clears the token and shows login.
- Logout: `DELETE /push` (this device) → `POST /auth/logout` → clear token. Back button never logs out.

## 6. API layer
- `src/api/client.js` `api(path, { method, body, token, timeoutMs })`: base `${API_BASE}/laundry-seller`, 20 s timeout (uploads 60 s), errors carry `.status` and the server's `error` text; no network → status 0 "No connection…"; 204 → null.
- Screens call `request()` / `act()` from `useSession()`; never `fetch` directly (maps REST excepted).
- No automatic retry of writes. GET polling just runs again on its interval.

## 7. Web → native decisions
- `<dialog>` → `Sheet` in `components/Dialog.js`, drawn through `Portal` (a View layer at the root) so the keyboard controller and touch bus keep working; back button closes it.
- Web `Select` → same inline dropdown; closes on outside tap (touch bus + `measureInWindow`) and on back.
- Maps JS picker → react-native-maps, fixed centre pin, Places (New) search, reverse geocode on drag end.
- `<input type=file>` → document picker / image picker; FormData parts `{ uri, name, type }`.
- `<input type=time>` → Android time picker dialog.
- Web push / Notification API → expo-notifications; background new-order alert = local notification on channel `default`.
- visibilitychange → `AppState` 'active'.
- Animated values are created with `useState(() => new Animated.Value())` (React Compiler lint forbids reading refs in render).
- RN 0.88 has no `StyleSheet.absoluteFillObject`; use `StyleSheet.absoluteFill` (a plain object).
- A few `react-hooks/set-state-in-effect` lint hits are disabled line-by-line: they are fetches/polls whose state is set after the request resolves.

## 8. Backend changes
None.

## 9. Commands
```
npm install
npx expo run:android              # dev build on a device/emulator (native modules: Expo Go is not enough)
npx expo lint
npx expo-doctor
npx expo export --platform android
npx eas-cli@latest login
npx eas-cli@latest build --platform android --profile production --non-interactive   # APK
```

## 10. Known issues
- Not yet run on a device (no emulator/phone here). EAS not logged in.
- v1.0.0 APK closed on open on the user's phone (no log available). v1.0.1 (versionCode 2): R8 minify off via expo-build-properties, plus a crash log (`plugins/withCrashLog.js` native + JS fatal handler in `index.js`) shown on next launch by `src/CrashReport.js`. Remove the crash screen once the app is stable. User confirmed v1.0.1 opens on their phone (2026-12-22), so R8 minify was the likely cause: keep it off.
- First APK built locally (2026-12-22) → `backend/release/realtime-laundry-seller-v1.0.0.apk` (arm64-v8a + armeabi-v7a, signed with the debug key: fine for sideloading, not for Play Store).
  Local Windows build needs: short path (a copy at `C:\lsb`, `npm ci`, `npx expo prebuild`), Windows `LongPathsEnabled=1`, and `cmake.dir=…\cmake\3.31.6` in `android/local.properties`; otherwise the C++ step fails on 260-char paths.
- Play Store AAB (2026-12-30) → `backend/release/realtime-laundry-seller-v1.0.2.aab` (versionCode 3, arm64-v8a + armeabi-v7a), signed with an upload key (alias `laundry-seller-upload`). Keystore + passwords live outside the repo in `C:\Users\admin\realtime-keys\` (`laundry-seller-upload.jks`, `laundry-seller-upload-credentials.txt`, `lsb-signing.properties`): back them up, never commit. The release signing block was added by hand to the generated `C:\lsb\android\app\build.gradle` (reads `lsb-signing.properties`); a fresh `expo prebuild --clean` drops it, so re-add it (or move it to a config plugin) before the next AAB. Build: `gradlew bundleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a`. `backend/.gitignore` keeps `release/*.aab` out of git.
- File uploads (documents, shop photo, deposit proof) failed on the phone with "No connection" up to v1.0.2: in SDK 58 the global `fetch` is `expo/fetch`, which rejects React Native `{ uri, name, type }` FormData parts (expo/src/winter/fetch/convertFormData.ts). Fixed in v1.0.3 (versionCode 4, 2026-12-30) with `EXPO_PUBLIC_USE_RN_FETCH=1` in `.env` and `eas.json`, which keeps React Native's fetch. Keep it. Checked in an unminified export: `var useRnFetch = true`. Clear the Metro cache after changing it. Sideload APK is built with `-PsideloadDebugSigning=true` (debug key, updates the installed app); the AAB uses the upload key.
- No test seller login yet → authenticated API calls unchecked (see checklist).
- Drivers "Create login" / "Reset password" dialogs close straight after submit (same as web), so their result screen and errors never show.
- Google Maps on Android needs the key to allow the Android Maps SDK for package `com.realtime.laundaryseller` + the build's SHA-1 (only the REST APIs were tested). Same SHA-1 should be added in Firebase for FCM if required.
- The maps key in `eas.json`/`.env` is the web's public browser key; restrict it in Google Cloud.

## 11. Assumptions
- Wrapper missing → inputs from user (A1). App name and version assumed (A2, A3). Push contract = raw FCM token to `POST /push` (A4).
