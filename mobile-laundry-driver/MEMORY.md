# MEMORY: Realtime Laundry Driver (native Android app)

## 1. What this app is
Native Android app for the **laundry driver** role (pickup / delivery partner). It replaces the web app at `/driver`.
Converted from `frontend/src/modules/laundry-driver/` (plus the shared pieces it imports from `laundry-app` and `core/firebase/useLaundryPush.js`). Backend: `backend/app/laundry/routes/driver/*` through the gateway `backend/app/routes/laundryGatewayRoutes.js`. There is no Flutter wrapper in the repo.
Sister app: `mobile-laundry-seller/` (same stack, same build recipe, same crash reporter). Infra files were copied from it.

## 2. Discovered inputs
| | Value | From |
|---|---|---|
| Name | Realtime Laundry Driver | web logo "Realtime" + tag "Driver", seller naming |
| Package | `com.realtime.laundarydelivery` | user's choice + `google-services.json` |
| Version | 1.0.0 / versionCode 1 | new app |
| API | `https://myrealtime.in/api` → driver API `/laundry-driver`, policies `/laundry-media/content/driver` | user; `.env`, `eas.json` |
| Maps key | `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` in `.env` and `eas.json` (public browser key) | `frontend/.env` |
| Firebase | `google-services.json` | user upload |
| Logo | `assets/rlogo.png` (= `frontend/public/rlogo.png`) | user |

## 3. Stack
Expo SDK 58.1.5, React Native 0.88.2, React 19.3, Hermes, New Architecture, Node 24.18. JavaScript only.
- expo-router: one route `app/index.js`; screens are picked by the in-app router `src/router.js` (same paths as the web).
- expo-secure-store: token. AsyncStorage: last phone, push token.
- expo-notifications: FCM device token → `/push`; taps open the payload `link`.
- expo-location: live share while online (foreground only, like the web), current location.
- expo-image-picker (camera / gallery) + expo-document-picker (PDF): photos and documents.
- react-native-maps (Google): order maps, jobs overview map, navigation map. Routes and geocoding through Google REST (`src/api/maps.js`).
- react-native-svg: delivery van art, tab bar notch. expo-linear-gradient: hero / buttons. lucide-react-native: icons (web uses lucide-react).
- react-native-keyboard-controller: keyboard never covers inputs.
- @react-native-community/datetimepicker: date of birth, licence expiry (web `<input type=date>`).
- expo-build-properties: R8 minify OFF (it crashed the first seller APK). expo-file-system + `plugins/withCrashLog.js`: crash report screen on next launch.

## 4. Folder structure and conventions
- `app/_layout.js` providers; `app/index.js` = web `App.jsx` (route table, guards, tab bar).
- `src/router.js` web `routes/router.jsx`: `navigate(to, {replace, transition})`, `back(fallback)`, `pathname`, `query`. Android back = `back()`; sheets register their own back handler (`useBackHandler`, newest wins).
- `src/context/` session, location, requests (same names/logic as the web contexts).
- `src/screens/` one file per web page; `src/components/` one per web component plus native basics (Button, Field, Select, DateField, Sheet, Portal, Txt).
- `src/theme.js` every token from `styles/index.css` + `pages.css`. Styles use only theme values.
- `src/utils/utils.js`, `verification.js` are copies of the web utils.
- New screen: add the file in `src/screens/`, then a path in `app/index.js` (PRIVATE_ROUTES / detail regex).

## 5. Auth
Same contract as the web: OTP login/register (`/auth/otp`, `/auth/login`, `/auth/register`) or password login for shop-created drivers (`/auth/password-login`). The response `{token, driver}` is kept; the token goes to SecureStore key `freshfold-driver-token`. Every call sends `Authorization: Bearer`. No refresh (30-day server session). Any 401 clears the token → login. Logout: DELETE `/push`, POST `/auth/logout`, clear. Phone field takes only 10 digits.

## 6. API layer
`src/api/client.js` `api(path, {method, body, token, file})`: JSON or FormData, 20 s timeout (60 s uploads), throws `Error` with the server's `error` text and `.status`; never retries. Screens call `request()` from the session (adds the token, updates `driver` when a response carries one, signs out on 401). `useResource(path, {interval})` = web hook (latest wins, keeps last data on error, polls only while the app is active).

## 7. Web → native decisions
- View Transitions → `Animated` slide (forward/back) and fade (tabs).
- `<dialog>` sheet → Portal bottom sheet, back button closes it.
- Leaflet fallback → not needed; react-native-maps draws the same markers/polylines. Routes failure → straight-line fallback like the web.
- iframe map embed (MapPreview without pins) → the web's own fallback card (pin + "Open map").
- `<input type=file capture>` → camera (front for selfie); documents/receipts offer Camera / Gallery / PDF.
- `document.visibilitychange` → `AppState` (polls and location sends pause in background, like a hidden tab).

## 8. Backend changes
None.

## 9. Commands
- Install: `npm install` (`.npmrc` has legacy-peer-deps)
- Run: `npx expo run:android` (dev build) / `npx expo start`
- Lint: `npx expo lint`; checks: `npx expo-doctor`, `npx expo export --platform android`
- Release (cloud): `eas build --platform android --profile production --non-interactive`
- Release (local, Windows): copy the project to a short path (e.g. `C:\ldb`), `npx expo prebuild --platform android`, write `android/local.properties` with `sdk.dir` and `cmake.dir=…\cmake\3.31.6`, then `android\gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a` (JDK 17, LongPathsEnabled=1). ~40 min. APK goes to `backend/release/`.

## 10. Known issues
- Not tested on a device; no test driver login (live OTP is a real SMS). See CONVERSION_CHECKLIST.md.
- Google Maps on Android needs the key to allow "Maps SDK for Android" for `com.realtime.laundarydelivery` + the build's SHA-1. Routes/Geocoding REST were tested with the key and work.
- Local APK is signed with the debug key; for Play Store use EAS (managed keystore).
- File uploads failed on the phone with "No connection" in v1.0.0: in SDK 58 the global `fetch` is `expo/fetch`, which rejects React Native `{ uri, name, type }` FormData parts. Fixed in v1.0.1 (versionCode 2, 2026-12-30) with `EXPO_PUBLIC_USE_RN_FETCH=1` in `.env` and `eas.json` (keeps React Native's fetch). Keep it. Checked in an unminified export: `var useRnFetch = true`. Clear the Metro cache after changing it. Sideload APK is built with `-PsideloadDebugSigning=true` (debug key, updates the installed app); `bundleRelease` signs with the upload key. The v1.0.0 AAB has the upload bug: rebuild the AAB before a Play Store upload.
- Play Store AAB (2026-12-30) → `backend/release/realtime-laundry-driver-v1.0.0.aab` (versionCode 1, arm64-v8a + armeabi-v7a), signed with an upload key (alias `laundry-driver-upload`). Keystore + passwords live outside the repo in `C:\Users\admin\realtime-keys\` (`laundry-driver-upload.jks`, `laundry-driver-upload-credentials.txt`, `ldb-signing.properties`): back them up, never commit. The release signing block was added by hand to the generated `C:\ldb\android\app\build.gradle`; a fresh `expo prebuild --clean` drops it, so re-add it before the next AAB. Build: `gradlew bundleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a`. `backend/.gitignore` keeps `release/*.aab` out of git.
- In PowerShell, quote or `cmd /c` the gradle line: the comma in `-PreactNativeArchitectures=arm64-v8a,armeabi-v7a` is read as an array otherwise.
- Support page scrolls (web is fixed height) and MapPreview uses a geocoded pin instead of the web iframe; see CONVERSION_CHECKLIST.md §10.

## 12. Web change made with this app
`frontend/src/modules/laundry-driver/components/AuthScreen.jsx`: phone field takes exactly 10 digits (`tenDigits`, `maxLength=10`). The password eye already existed. Nothing else in the frontend changed.

## 11. Assumptions
- App name "Realtime Laundry Driver" (no wrapper to read it from).
- Version starts at 1.0.0.
- Route instructions requested in English (`languageCode: 'en'`), as the web shows them in the browser's (English) language.
