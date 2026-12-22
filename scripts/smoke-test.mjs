// End-to-end smoke test: ephemeral MongoDB (mongodb-memory-server) + seed + real HTTP calls.
// Usage: npm run build && node scripts/smoke-test.mjs
import { spawn, spawnSync } from 'node:child_process';
import { MongoMemoryServer } from 'mongodb-memory-server';

const PORT = 4100;
const BASE = `http://127.0.0.1:${PORT}/api`;
let passed = 0, failed = 0;
const check = (name, cond, extra = '') => {
  if (cond) { passed++; console.log(`  PASS ${name}`); }
  else { failed++; console.log(`  FAIL ${name} ${extra}`); }
};
async function call(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

const mongo = process.env.SMOKE_MONGODB_URI ? null : await MongoMemoryServer.create();
const uri = process.env.SMOKE_MONGODB_URI || mongo.getUri('shopora-smoke');
const env = { ...process.env, MONGODB_URI: uri, JWT_SECRET: 'smoke-test-secret', PORT: String(PORT), CORS_ORIGINS: 'http://localhost:3000' };
console.log('Ephemeral MongoDB:', uri);

const seed = spawnSync('node', ['dist/seed.js'], { env, encoding: 'utf8' });
console.log(seed.stdout.trim());
check('seed runs', seed.status === 0, seed.stderr);

const server = spawn('node', ['dist/main.js'], { env });
let serverLog = '';
server.stdout.on('data', (d) => (serverLog += d));
server.stderr.on('data', (d) => (serverLog += d));

try {
  for (let i = 0; i < 60; i++) {
    try { const r = await call('/health'); if (r.status === 200) break; } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  const health = await call('/health');
  check('GET /health', health.status === 200 && health.data.status === 'ok');

  const products = await call('/products?limit=50');
  check('GET /products returns seeded catalog', products.status === 200 && products.data.total >= 18, `total=${products.data.total}`);
  const search = await call('/products?search=headphones');
  check('product search', search.data.items.length >= 1);
  const byCat = await call('/products?category=fashion');
  check('category filter (slug)', byCat.data.items.length >= 3);
  const cats = await call('/categories');
  check('GET /categories', cats.data.length === 5);
  const plans = await call('/plans');
  check('GET /plans (SaaS tiers)', plans.data.length === 3 && plans.data[0].commissionPercent === 12);
  const shops = await call('/shops');
  check('GET /shops (approved incl. official)', shops.data.length === 3 && shops.data.some((x) => x.isOfficial));

  const login = async (email, password) => (await call('/auth/login', { method: 'POST', body: { email, password } })).data;
  const admin = await login('admin@shopora.com', 'Admin@123');
  const vendor = await login('vendor@shopora.com', 'Vendor@123');
  const customer = await login('customer@shopora.com', 'Customer@123');
  check('login admin/vendor/customer', !!(admin.accessToken && vendor.accessToken && customer.accessToken));
  check('roles correct', admin.user.role === 'admin' && vendor.user.role === 'vendor' && customer.user.role === 'customer');
  const bad = await call('/auth/login', { method: 'POST', body: { email: 'admin@shopora.com', password: 'wrong' } });
  check('wrong password rejected', bad.status === 401);
  const noAuth = await call('/orders/my');
  check('protected route requires auth', noAuth.status === 401);
  const custAdmin = await call('/admin/stats', { token: customer.accessToken });
  check('customer blocked from admin API', custAdmin.status === 403);

  const coupon = await call('/coupons/validate', { method: 'POST', body: { code: 'WELCOME10', subtotal: 200 } });
  check('coupon WELCOME10 = $20 off $200', coupon.data.discount === 20, JSON.stringify(coupon.data));

  const items = products.data.items;
  const fromShop1 = items.find((p) => p.shop.slug === 'technova');
  const fromShop2 = items.find((p) => p.shop.slug === 'urbanstyle');
  const order = await call('/orders', {
    method: 'POST', token: customer.accessToken,
    body: {
      items: [{ productId: fromShop1.id, quantity: 1 }, { productId: fromShop2.id, quantity: 2 }],
      shippingAddress: { fullName: 'Demo Customer', phone: '+8801800000000', address: 'House 1, Road 2', city: 'Dhaka' },
      paymentMethod: 'cod', couponCode: 'WELCOME10',
    },
  });
  check('multi-vendor order created', order.status === 201 && !!order.data.orderNumber, JSON.stringify(order.data).slice(0, 200));
  check('order split into 2 vendor groups', order.data.vendorGroups?.length === 2);
  check('commission calculated per plan', order.data.vendorGroups?.every((g) => g.commissionAmount > 0 && g.vendorEarning > 0));
  check('discount applied', order.data.discount > 0);

  const myOrders = await call('/orders/my', { token: customer.accessToken });
  check('customer order history', myOrders.data.length === 1);

  const wish = await call(`/wishlist/${fromShop1.id}`, { method: 'POST', token: customer.accessToken });
  const wishList = await call('/wishlist', { token: customer.accessToken });
  check('wishlist add + list', wish.status === 201 && wishList.data.length === 1);

  const review = await call(`/products/${fromShop2.id}/reviews`, { method: 'POST', token: customer.accessToken, body: { rating: 5, comment: 'Great quality!' } });
  check('review created + rating updated', review.status === 201 && review.data.reviewsCount >= 1, JSON.stringify(review.data));

  const newProduct = await call('/vendors/me/products', {
    method: 'POST', token: vendor.accessToken,
    body: { title: 'Smoke Test Gadget', price: 49.99, compareAtPrice: 79.99, categoryId: cats.data[0].id, stock: 25, images: [], tags: ['test'] },
  });
  check('vendor creates product', newProduct.status === 201 && newProduct.data.slug === 'smoke-test-gadget', JSON.stringify(newProduct.data).slice(0, 200));

  const vendorOrders = await call('/vendors/me/orders', { token: vendor.accessToken });
  check('vendor sees their order group', vendorOrders.data.length === 1 && !!vendorOrders.data[0].myGroup);
  const statusUpdate = await call(`/vendors/me/orders/${order.data.id}/status`, { method: 'PATCH', token: vendor.accessToken, body: { status: 'shipped' } });
  check('vendor updates order status', statusUpdate.status === 200);

  const vendorStats = await call('/vendors/me/stats', { token: vendor.accessToken });
  check('vendor stats (earnings/commission)', vendorStats.data.earnings > 0 && vendorStats.data.commissionPaid > 0);

  const adminShops = await call('/admin/shops?status=pending', { token: admin.accessToken });
  check('admin sees pending vendor', adminShops.data.length === 1 && adminShops.data[0].name === 'FreshMart BD');
  const approve = await call(`/admin/shops/${adminShops.data[0].id}/status`, { method: 'PATCH', token: admin.accessToken, body: { status: 'approved' } });
  check('admin approves vendor', approve.status === 200 && approve.data.status === 'approved');
  const shopsAfter = await call('/shops');
  check('approved shop now public', shopsAfter.data.length === 4);

  const adminStats = await call('/admin/stats', { token: admin.accessToken });
  check('admin stats (GMV/commission/MRR)', adminStats.data.revenue > 0 && adminStats.data.commissionEarned > 0 && adminStats.data.monthlySubscriptionRevenue > 0,
    JSON.stringify({ r: adminStats.data.revenue, c: adminStats.data.commissionEarned, m: adminStats.data.monthlySubscriptionRevenue }));

  const reg = await call('/auth/register', { method: 'POST', body: { name: 'New Seller', email: 'seller@test.com', password: 'Seller@123', role: 'vendor' } });
  const apply = await call('/vendors/apply', { method: 'POST', token: reg.data.accessToken, body: { shopName: 'Test Store', planId: plans.data[0].id, description: 'Testing' } });
  check('new vendor onboarding apply', apply.status === 201 && apply.data.status === 'pending');

  // Ranking / landing sections / admin controls / Google auth
  const rec = await call('/products?sort=recommended&limit=8');
  check('recommended: admin-pinned official product first',
    rec.data.items[0]?.pinRank === 1 && rec.data.items[0]?.shop?.isOfficial === true,
    JSON.stringify(rec.data.items[0]).slice(0, 200));
  const shopCounts = {};
  rec.data.items.forEach((p) => { shopCounts[p.shop.slug] = (shopCounts[p.shop.slug] || 0) + 1; });
  check('recommended: vendor diversity (spread across shops, pins exempt)',
    Object.keys(shopCounts).length >= 3 && Object.entries(shopCounts).every(([slug, n]) => slug === 'shopora-official' || n <= 3),
    JSON.stringify(shopCounts));
  const sections = await call('/home/sections');
  check('GET /home/sections', sections.status === 200 &&
    sections.data.recommended.length > 0 && sections.data.flashDeals.length > 0 &&
    sections.data.bestSelling.length > 0 && sections.data.newArrivals.length > 0 &&
    sections.data.topShops[0]?.isOfficial === true);
  const googleBad = await call('/auth/google', { method: 'POST', body: { idToken: 'invalid-token-value' } });
  check('google login rejected when unconfigured/invalid', [401, 503].includes(googleBad.status),
    `status=${googleBad.status}`);
  const official = await call('/admin/products', {
    method: 'POST', token: admin.accessToken,
    body: { title: 'Admin Smoke Official Item', price: 19.99, categoryId: cats.data[0].id, stock: 10 },
  });
  check('admin creates official product', official.status === 201 && official.data.shop?.isOfficial === true,
    JSON.stringify(official.data).slice(0, 200));
  const pin = await call(`/admin/products/${fromShop1.id}`, {
    method: 'PATCH', token: admin.accessToken, body: { pinRank: 1, isFeatured: true },
  });
  check('admin pins + features product', pin.status === 200 && pin.data.pinRank === 1 && pin.data.isFeatured === true);
  const hide = await call(`/admin/products/${official.data.id}`, {
    method: 'PATCH', token: admin.accessToken, body: { status: 'draft' },
  });
  const hiddenCheck = await call(`/products/${official.data.id}`);
  check('admin hides product (404 public)', hide.status === 200 && hiddenCheck.status === 404);

  const settings = await call('/settings');
  check('GET /settings public (SEO defaults)', settings.status === 200 && !!settings.data.metaTitle);
  const settingsNoAuth = await call('/admin/settings', { method: 'PUT', body: { siteName: 'Hacked' } });
  check('PUT /admin/settings requires admin', settingsNoAuth.status === 401);
  const settingsCust = await call('/admin/settings', { method: 'PUT', token: customer.accessToken, body: { siteName: 'Hacked' } });
  check('customer blocked from SEO settings', settingsCust.status === 403);
  const settingsPut = await call('/admin/settings', {
    method: 'PUT', token: admin.accessToken,
    body: { siteName: 'Shopora', metaTitle: 'Shopora Smoke Title', ga4Id: 'G-TEST123' },
  });
  const settingsAfter = await call('/settings');
  check('admin updates SEO settings, public reads them',
    settingsPut.status === 200 && settingsAfter.data.metaTitle === 'Shopora Smoke Title' &&
    settingsAfter.data.ga4Id === 'G-TEST123');

  console.log(`\nSMOKE RESULT: ${passed} passed, ${failed} failed`);
} finally {
  server.kill();
  if (mongo) await mongo.stop();
  if (failed > 0) console.log('\n--- server log tail ---\n' + serverLog.slice(-2000));
}
process.exit(failed > 0 ? 1 : 0);
