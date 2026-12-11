# Laundry module

Laundry used to be a separate service (`laundry-backend/`: CommonJS, port 5001, its own
`Laundary` database) that this API proxied to over HTTP. It is now part of this backend:
one process, one port (7000), one database (`quickcom`). The old `Laundary` database held
only test data and was not migrated: laundry starts empty.

## Where things are

| What | Where |
|---|---|
| Code (ES modules) | `app/laundry/` (models, routes, services, middleware, utils, scripts, tests) |
| Entry | `app/laundry/index.js`: `laundryRouter` and `startLaundryBackground()` |
| Public API | `app/routes/laundryGatewayRoutes.js`, mounted in `index.js` |
| Data | `quickcom`, collections `laundry_*`; models are named `Laundry*` (e.g. `LaundryOrder`) |
| Uploads | `public/uploads/laundry`; `/uploads/laundry` is blocked from the static file server |

## Shared with the rest of the API

Laundry has no settings of its own; it uses the main app's:

| Need | Uses |
|---|---|
| Database | `MONGO_URI` (main mongoose connection) |
| Driver and shop OTP | `USE_MOCK_OTP` / `USE_REAL_SMS`; SMS through `app/services/smsIndiaHubService.js` (`SMS_INDIA_HUB_*`). Mock code `1234`, never in production. Laundry codes are 4 digits |
| Push notifications | the main Firebase app, `app/config/firebaseAdmin.js` |
| Payments | `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` |
| Road distances | `GOOGLE_MAPS_API_KEY`. It needs the **Routes API** enabled; otherwise distances fall back to straight-line |
| Uploads | `public/uploads`, the main local media folder |
| Admin and customer login | main-app JWT (see below) |

## Public paths

The frontend calls the same paths as before:

| Path | Laundry API | Login |
|---|---|---|
| `/api/laundry-admin/*` | `/api/admin/*` | main-app admin JWT |
| `/api/laundry-app/*` | `/api/customer/*` | main-app customer JWT, matched to a laundry account by verified phone |
| `/api/laundry-driver/*` | `/api/driver/*` | laundry driver token (OTP login) |
| `/api/laundry-seller/*` | `/api/seller/*` | laundry shop token (OTP login) |
| `/api/laundry-media/*` | banners, content, images | public |

After checking an admin or customer login, the gateway sets `req.laundryGateway`.
The laundry auth middleware trusts that field only. Client headers are never trusted.

## Background loops

Dispatch, assignment windows, notifications and the offer sweep start in the
**scheduler** role (`startScheduler()` in `index.js`). They assume a single instance.

## Scripts

```
npm run test:laundry                 # laundry tests, in-memory MongoDB
npm run laundry:seed                 # demo data (refuses in production)
npm run laundry:create-admin
npm run laundry:approve-driver
```

## After the first deploy

Laundry starts with an empty database. Before it can take orders:
1. An admin creates zones, categories, subcategories and services.
2. Shops and drivers sign up, and an admin approves them.
