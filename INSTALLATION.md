# Shopora — Installation & Buyer Setup Guide

Multi-vendor e-commerce SaaS: Next.js web storefront + admin/vendor/customer
dashboards, NestJS + MongoDB API, Flutter customer app (Android APK) and a
native Android app. This guide takes a buyer from zip file to live store.

## 1. What you need

- Node.js 20+ and npm
- A MongoDB database — free [MongoDB Atlas](https://www.mongodb.com/atlas) cluster
  or your own MongoDB server
- For the mobile app: Flutter SDK (stable) + Android Studio / Android SDK
- Optional: Google Cloud/Firebase project for Google login, a payment gateway
  account (Stripe/bKash/SSLCommerz), domain + hosting (Vercel/Render/Railway/VPS)

## 2. Project layout

```
apps/web             Next.js storefront + dashboards (TanStack Query)
apps/api             NestJS REST API + MongoDB (Mongoose) + seed + smoke test
apps/mobile-flutter  Flutter customer app (onboarding, Google login, shop)
apps/mobile          Native Android customer app (alternative)
```

## 3. Backend (API) setup

```bash
cd apps/api
npm install
cp .env.example .env
```

Edit `.env`:

| Variable | Value |
|---|---|
| `PORT` | API port (default 4000) |
| `MONGODB_URI` | Your Atlas connection string, e.g. `mongodb+srv://user:pass@cluster.mongodb.net/shopora` |
| `JWT_SECRET` | Long random secret (change it!) |
| `JWT_EXPIRES_IN` | Token lifetime, e.g. `7d` |
| `CORS_ORIGINS` | Your website URL(s), comma separated |
| `GOOGLE_CLIENT_ID` | Web OAuth client ID for Google login (optional, see §7) |

Then choose demo data or a clean start:

```bash
npm run seed     # DEMO: plans, categories, shops, products, demo accounts
# — or skip seeding for a clean store; create plans/categories in Admin Panel.
#   Note: the first admin account comes from the seed. For a clean start,
#   seed once, log in as admin, change the password/email, delete demo data.
npm run build
npm run start    # API at http://localhost:4000/api  (GET /api/health to check)
```

Demo accounts (seed only — **change passwords before going live**):
admin `admin@shopora.com / Admin@123`, vendor `vendor@shopora.com / Vendor@123`,
customer `customer@shopora.com / Customer@123`.

## 4. Website (frontend) setup

```bash
cd apps/web
npm install
cp .env.example .env.local
```

`.env.local`:

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_API_URL` | API base URL incl. `/api`, e.g. `https://api.your-domain.com/api` |
| `NEXT_PUBLIC_SITE_URL` | Public website URL for SEO canonical/sitemap, e.g. `https://your-domain.com` |

```bash
npm run build
npm run start    # website on port 3000
```

## 5. Branding & SEO — no code needed

Log in as admin → **Admin dashboard → SEO & Branding** tab. There you can set:
site name, tagline, logo URL, favicon URL, brand color, canonical site URL,
meta title/description/keywords, social share (OG) image, Twitter handle,
Google Search Console verification code, GA4 ID, Facebook Pixel ID,
search-engine indexing on/off and sitemap on/off — with live Google and
social previews. Changes apply to the website within about a minute.

Then submit `https://your-domain.com/sitemap.xml` in Google Search Console.
Product/shop/category pages generate their own SEO titles automatically;
individual products can override meta title/description.

Still in code (one-time buyer rebrand): app display name and package name in
the mobile app (see `apps/mobile-flutter/README.md`), and any hard-coded
"Shopora" text you want to replace — search the codebase for `Shopora`.

## 6. How products are ranked (landing + app home)

Unlimited vendors can sell. Landing/app sections are ranked server-side:
admin-pinned products first (Admin → Catalog → pin icon), then featured,
Shopora Official products, then a score from sales, rating/reviews, discount,
stock, shop rating and freshness — with vendor diversity (max 2 products per
shop on the first screen) so no single vendor fills the page. Admin can also
feature/unfeature and hide/show any product, and add their own products via
**Admin → Catalog & plans → Add your own product (Shopora Official)**; they
appear beside vendor products with an ★ Official badge. The shop page
paginates the full catalog (20 per page, infinite scroll in the app).

## 7. Google login setup

1. Google Cloud Console (or Firebase) → create project.
2. OAuth consent screen → External, add your app name/domain.
3. Credentials → Create OAuth client ID → **Android**: package
   `com.shopora.app` + your signing keystore SHA-1 fingerprint
   (`keytool -list -v -keystore your.keystore`).
4. Credentials → Create OAuth client ID → **Web application** — this is the
   server client ID.
5. Backend `.env`: `GOOGLE_CLIENT_ID=<web client id>`.
6. Build the app with the same ID:
   `flutter build apk --release --dart-define=GOOGLE_SERVER_CLIENT_ID=<web client id>`

Until this is configured, tapping "Continue with Google" shows a setup
message in the app (it never fakes a login).

## 8. Flutter app build

```bash
cd apps/mobile-flutter
flutter pub get
flutter build apk --release \
  --dart-define=API_BASE_URL=https://api.your-domain.com/api \
  --dart-define=GOOGLE_SERVER_CLIENT_ID=<web client id>
# APK: build/app/outputs/flutter-apk/app-release.apk
```

The API URL can also be changed inside the app (Profile → Server settings),
which is handy for testing on the same Wi-Fi as your PC
(`http://192.168.x.x:4000/api`). For Play Store, replace the debug signing
key with your own release keystore — see `apps/mobile-flutter/README.md`.

## 9. Going live checklist

- [ ] Change demo passwords / remove demo data
- [ ] Strong `JWT_SECRET`, production `MONGODB_URI`, correct `CORS_ORIGINS`
- [ ] Set branding + SEO in Admin Panel; submit sitemap to Search Console
- [ ] Host API (Render/Railway/VPS) + website (Vercel or same VPS) over HTTPS
- [ ] Configure Google login (§7) if wanted
- [ ] Connect a real payment gateway (COD + manual payment work out of the box;
      online payments need your gateway keys and integration)
- [ ] Own Android release keystore before Play Store upload
- [ ] Backups for MongoDB Atlas enabled

## 10. Verify your install

```bash
cd apps/api && npm run build && node scripts/smoke-test.mjs   # end-to-end API checks
cd apps/web && npm run build                                  # website build
cd apps/mobile-flutter && flutter analyze && flutter test     # app checks
```
