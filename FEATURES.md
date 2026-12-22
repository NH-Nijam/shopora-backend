# Shopora — Feature List (for buyers)

## Storefront (Next.js, latest versions, TanStack Query)
- Professional responsive design (mobile + desktop), loading skeletons
- Ranked landing sections: Recommended, Flash deals, Best selling,
  New arrivals, Top shops, categories — one fast API call, cached
- Shop page: search, category/price filters, sorting (recommended, popular,
  newest, rating, discount, price), pagination
- Product pages with reviews, related products, discount/stock badges,
  ★ Official badge for admin products
- Cart grouped by shop, coupon validation, checkout (COD + manual payment)
- Wishlist, customer account, order history + cancellation, profile
- SEO-first: admin-managed meta/OG/Twitter, canonical URLs, robots.txt,
  sitemap.xml (products/shops/categories), JSON-LD (Organization, WebSite,
  Product), server-generated product/shop metadata, GA4 + Facebook Pixel +
  Search Console verification from Admin Panel

## Multi-vendor SaaS
- Unlimited vendors; subscription plans (Starter/Growth/Pro) with product
  limits + commission %, vendor onboarding with admin approval
- Vendor dashboard: revenue/earnings/commission stats, product CRUD,
  per-vendor order status flow, shop settings, plan switching
- Orders split per vendor; commission + vendor earning calculated per plan
- Admin dashboard: GMV/commission/MRR stats, vendor approvals, users,
  orders, categories, coupons, plans, product moderation
- Landing control: pin/feature/hide any product; admin sells own products
  via the Shopora Official shop beside vendor products
- Fair ranking with vendor diversity — no vendor can flood the first screen

## Backend (NestJS + MongoDB)
- JWT auth with admin/vendor/customer roles, bcrypt hashing, DTO validation
- Google Sign-In endpoint (ID-token verification, find-or-create customer)
- REST API: auth, products (recommended ranking), home sections, categories,
  shops, plans, coupons, orders, wishlist, reviews, vendor, admin, settings
- MongoDB indexes for catalog scale, gzip compression, pagination everywhere

## Customer app (Flutter + APK)
- Splash → onboarding banners (Next/Skip) → login (email + Google) → home
- Promo carousel, categories, flash deals, recommended/best-selling/new
  sections, top shops, bottom navigation with cart/wishlist badges
- Shop with search/filter/sort + infinite-scroll pagination, product detail
  with reviews, cart, coupon, checkout, orders, wishlist, profile
- Cached images, configurable API URL in-app, labelled demo preview mode
- Native Android (Java) app also included as an alternative

## Needs buyer's own accounts/keys
- MongoDB Atlas (or own MongoDB), hosting/domain
- Google OAuth client ID for live Google login
- Payment gateway for online payments (COD/manual included)
- Play Store developer account + own signing key for publishing
