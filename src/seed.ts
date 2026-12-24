import 'reflect-metadata';
import * as dns from 'dns';
import * as bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import {
  CategorySchema, CouponSchema, OrderSchema, PlanSchema, ProductSchema,
  ReviewSchema, ShopSchema, slugify, UserSchema,
} from './models/schemas';

const img = (id: string) => `https://images.unsplash.com/${id}?w=900&q=80&auto=format&fit=crop`;

// The seed runs outside Nest, so ConfigModule doesn't load .env for us.
try { process.loadEnvFile(); } catch { /* no .env file: use the existing environment */ }
// Same resolvers as main.ts, needed for mongodb+srv:// URIs on some networks.
dns.setServers((process.env.DNS_SERVERS || '8.8.8.8,1.1.1.1').split(',').map((s) => s.trim()));

async function main() {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/shopora';
  await mongoose.connect(uri);
  const User = mongoose.model('User', UserSchema);
  const Plan = mongoose.model('Plan', PlanSchema);
  const Shop = mongoose.model('Shop', ShopSchema);
  const Category = mongoose.model('Category', CategorySchema);
  const Product = mongoose.model('Product', ProductSchema);
  const Order = mongoose.model('Order', OrderSchema);
  const Coupon = mongoose.model('Coupon', CouponSchema);
  const Review = mongoose.model('Review', ReviewSchema);

  // Seeding wipes these collections, so never do it to a database in use by accident.
  if (!process.argv.includes('--force') && (await User.exists({}))) {
    throw new Error('Database already has users. Run "npm run seed -- --force" to DELETE all data and re-seed.');
  }

  await Promise.all([User, Plan, Shop, Category, Product, Order, Coupon, Review].map((m) => m.deleteMany({} as any)));

  const plans = await Plan.insertMany([
    { name: 'Starter', slug: 'starter', priceMonthly: 0, productLimit: 20, commissionPercent: 12, features: ['Up to 20 products', '12% commission', 'Basic analytics', 'Email support'] },
    { name: 'Growth', slug: 'growth', priceMonthly: 19, productLimit: 200, commissionPercent: 8, isPopular: true, features: ['Up to 200 products', '8% commission', 'Advanced analytics', 'Coupons & promotions', 'Priority support'] },
    { name: 'Pro', slug: 'pro', priceMonthly: 49, productLimit: 0, commissionPercent: 5, features: ['Unlimited products', '5% commission', 'Advanced analytics', 'Featured shop placement', 'Dedicated support'] },
  ]);

  const categories = await Category.insertMany([
    { name: 'Electronics', slug: 'electronics', image: img('photo-1498049794561-7780e7231661'), description: 'Phones, laptops, audio and more' },
    { name: 'Fashion', slug: 'fashion', image: img('photo-1445205170230-053b83016050'), description: 'Clothing, shoes and accessories' },
    { name: 'Home & Living', slug: 'home-living', image: img('photo-1555041469-a586c61ea9bc'), description: 'Furniture and home essentials' },
    { name: 'Beauty', slug: 'beauty', image: img('photo-1596462502278-27bfdc403348'), description: 'Skincare, fragrance and care' },
    { name: 'Sports', slug: 'sports', image: img('photo-1461896836934-ffe607ba8211'), description: 'Fitness and outdoor gear' },
  ]);
  const cat = Object.fromEntries(categories.map((c: any) => [c.slug, c._id]));

  const hash = (pw: string) => bcrypt.hash(pw, 10);
  const admin = await User.create({ name: 'Shopora Admin', email: 'admin@shopora.com', passwordHash: await hash('Admin@123'), role: 'admin' });
  const vendor1 = await User.create({ name: 'Arif Rahman', email: 'vendor@shopora.com', passwordHash: await hash('Vendor@123'), role: 'vendor', phone: '+8801700000001' });
  const vendor2 = await User.create({ name: 'Nusrat Jahan', email: 'vendor2@shopora.com', passwordHash: await hash('Vendor@123'), role: 'vendor', phone: '+8801700000002' });
  const pendingVendor = await User.create({ name: 'Tanvir Hasan', email: 'pending@shopora.com', passwordHash: await hash('Vendor@123'), role: 'vendor' });
  const customer = await User.create({ name: 'Demo Customer', email: 'customer@shopora.com', passwordHash: await hash('Customer@123'), role: 'customer', phone: '+8801800000000' });
  void admin; void customer;

  const shop1 = await Shop.create({
    owner: vendor1._id, name: 'TechNova', slug: 'technova', status: 'approved', plan: plans[1]._id,
    description: 'Premium electronics and gadgets with official warranty and fast nationwide delivery.',
    logo: img('photo-1531297484001-80022131f5a1'), banner: img('photo-1498049794561-7780e7231661'),
    phone: '+8801700000001', address: 'Dhaka, Bangladesh', rating: 4.8, reviewsCount: 1240, subscriptionStatus: 'active',
  });
  const shop2 = await Shop.create({
    owner: vendor2._id, name: 'UrbanStyle', slug: 'urbanstyle', status: 'approved', plan: plans[2]._id,
    description: 'Contemporary fashion, home and beauty essentials curated for everyday living.',
    logo: img('photo-1441986300917-64674bd600d8'), banner: img('photo-1445205170230-053b83016050'),
    phone: '+8801700000002', address: 'Chattogram, Bangladesh', rating: 4.7, reviewsCount: 860, subscriptionStatus: 'active',
  });
  const officialShop = await Shop.create({
    owner: admin._id, name: 'Shopora Official', slug: 'shopora-official', status: 'approved',
    plan: plans[2]._id, isOfficial: true, subscriptionStatus: 'active', rating: 5, reviewsCount: 2100,
    description: 'Official products sold directly by Shopora with buyer protection.',
    logo: img('photo-1472851294608-062f824d29cc'), banner: img('photo-1441986300917-64674bd600d8'),
    phone: '+8801900000000', address: 'Dhaka, Bangladesh',
  });
  await Shop.create({
    owner: pendingVendor._id, name: 'FreshMart BD', slug: 'freshmart-bd', status: 'pending', plan: plans[0]._id,
    description: 'Fresh groceries and daily essentials.', subscriptionStatus: 'trialing',
  });

  const P = (shop: any, vendor: any, title: string, price: number, compareAtPrice: number, image: string, category: string, stock: number, featured: boolean, rating: number, reviewsCount: number, description: string, tags: string[]) => ({
    title, slug: slugify(title), price, compareAtPrice, images: [img(image)], category: cat[category],
    shop: shop._id, vendor: vendor._id, stock, isFeatured: featured, rating, reviewsCount,
    description, tags, sku: slugify(title).slice(0, 12).toUpperCase(), soldCount: Math.floor(reviewsCount * 1.7), status: 'active',
  });

  const products = await Product.insertMany([
    P(shop1, vendor1, 'Aurora Wireless Noise-Cancelling Headphones', 129.99, 179.99, 'photo-1505740420928-5e560c06d30e', 'electronics', 48, true, 4.8, 412, 'Studio-grade sound, adaptive noise cancellation, 40-hour battery and plush memory-foam earcups.', ['audio', 'headphones', 'wireless']),
    P(shop1, vendor1, 'Nebula Smart Watch Series 5', 199.0, 249.0, 'photo-1523275335684-37898b6baf30', 'electronics', 35, true, 4.7, 286, 'AMOLED display, health and sleep tracking, ECG, and 14-day battery life.', ['watch', 'wearable']),
    P(shop1, vendor1, 'Vortex Mechanical Keyboard RGB', 89.5, 119.0, 'photo-1587829741301-dc798b83add3', 'electronics', 62, false, 4.6, 154, 'Hot-swappable switches, aluminium frame and per-key RGB lighting.', ['keyboard', 'gaming']),
    P(shop1, vendor1, 'Lumen 4K Action Camera', 249.99, 329.99, 'photo-1526170375885-4d8ecf77b99f', 'electronics', 21, true, 4.9, 198, '4K60 video, gimbal-grade stabilisation and 10m waterproof body.', ['camera', '4k']),
    P(shop1, vendor1, 'SlimBook Pro 14 Laptop', 1099.0, 1299.0, 'photo-1496181133206-80ce9b88a853', 'electronics', 12, true, 4.8, 97, '14-inch 2.8K display, 16GB RAM, 512GB SSD and all-day battery in a 1.3kg body.', ['laptop', 'computer']),
    P(shop1, vendor1, 'Pulse True-Wireless Earbuds', 59.99, 89.99, 'photo-1590658268037-6bf12165a8df', 'electronics', 120, false, 4.5, 530, 'Deep bass, crystal calls and wireless charging case with 32 hours total playtime.', ['audio', 'earbuds']),
    P(shop1, vendor1, 'Orbit Smartphone X2', 699.0, 799.0, 'photo-1511707171634-5f897ff02aa9', 'electronics', 27, false, 4.6, 143, '6.7-inch 120Hz display, 108MP camera and 5,000mAh battery.', ['phone', 'smartphone']),
    P(shop1, vendor1, 'ErgoFlow Wireless Mouse', 39.99, 54.99, 'photo-1527864550417-7fd91fc51a46', 'electronics', 88, false, 4.4, 211, 'Ergonomic sculpted design, silent clicks and 18-month battery.', ['mouse', 'office']),
    P(shop2, vendor2, 'Velocity Running Shoes', 94.0, 130.0, 'photo-1542291026-7eec264c27ff', 'fashion', 54, true, 4.7, 324, 'Responsive foam midsole and breathable knit upper for daily miles.', ['shoes', 'running']),
    P(shop2, vendor2, 'Milano Leather Jacket', 179.0, 240.0, 'photo-1551028719-00167b16eac5', 'fashion', 18, true, 4.9, 88, 'Full-grain leather, quilted lining and a tailored modern fit.', ['jacket', 'leather']),
    P(shop2, vendor2, 'Solstice Polarised Sunglasses', 49.0, 75.0, 'photo-1572635196237-14b3f281503f', 'fashion', 76, false, 4.5, 167, 'Polarised UV400 lenses in a lightweight hand-finished frame.', ['sunglasses', 'accessories']),
    P(shop2, vendor2, 'Voyager Canvas Backpack', 69.0, 95.0, 'photo-1553062407-98eeb64c6a62', 'fashion', 43, false, 4.6, 239, 'Water-resistant canvas, padded 16-inch laptop sleeve and anti-theft pocket.', ['backpack', 'bag']),
    P(shop2, vendor2, 'Haven Lounge Chair', 289.0, 379.0, 'photo-1592078615290-033ee584e267', 'home-living', 9, true, 4.8, 64, 'Sculpted comfort with solid oak legs and premium bouclé upholstery.', ['chair', 'furniture']),
    P(shop2, vendor2, 'Glow Ceramic Table Lamp', 54.0, 72.0, 'photo-1507473885765-e6ed057f782c', 'home-living', 37, false, 4.4, 92, 'Hand-glazed ceramic base with warm dimmable light.', ['lamp', 'decor']),
    P(shop2, vendor2, 'Botanic Vitamin C Serum', 34.0, 46.0, 'photo-1620916566398-39f1143ab7be', 'beauty', 95, true, 4.7, 441, '15% vitamin C brightening serum for a visibly even glow in 4 weeks.', ['skincare', 'serum']),
    P(shop2, vendor2, 'Noir Essence Perfume 50ml', 79.0, 105.0, 'photo-1541643600914-78b084683601', 'beauty', 29, false, 4.6, 118, 'Notes of bergamot, cedar and amber — long-lasting eau de parfum.', ['perfume', 'fragrance']),
    P(shop2, vendor2, 'CoreFlex Adjustable Dumbbell', 119.0, 159.0, 'photo-1571019613454-1cb2f99b2d8b', 'sports', 16, false, 4.7, 76, 'One dumbbell, five weights (2.5–12.5kg) with one-hand adjustment.', ['fitness', 'dumbbell']),
    P(shop2, vendor2, 'Terra Stoneware Mug Set of 4', 42.0, 58.0, 'photo-1514228742587-6b1558fcca3d', 'home-living', 58, false, 4.5, 133, 'Hand-finished stoneware mugs, dishwasher and microwave safe.', ['mug', 'kitchen']),
  ]);

  await Product.insertMany([
    { ...P(officialShop, admin, 'Shopora Official Gift Card $50', 45, 50, 'photo-1549465220-1a8b9238cd48', 'electronics', 500, true, 5, 320, 'Official Shopora gift card — delivered instantly, usable on any shop.', ['gift card', 'official']), pinRank: 1 },
    { ...P(officialShop, admin, 'Shopora Premium Membership (1 Year)', 29, 49, 'photo-1556742049-0cfed4f6a45d', 'electronics', 999, true, 4.9, 510, 'Free shipping, member-only deals and priority support for a year.', ['membership', 'official']), pinRank: 2 },
  ]);

  await Coupon.insertMany([
    { code: 'WELCOME10', type: 'percent', value: 10, minSubtotal: 50, maxDiscount: 30, isActive: true },
    { code: 'SAVE20', type: 'fixed', value: 20, minSubtotal: 150, isActive: true },
  ]);

  const reviewers = ['Sarah K.', 'Imran H.', 'Priya D.', 'Michael T.'];
  await Review.insertMany(products.slice(0, 6).map((p: any, i: number) => ({
    product: p._id, customer: customer._id, customerName: reviewers[i % reviewers.length],
    rating: 5 - (i % 2), comment: ['Excellent quality, exactly as described. Fast delivery too!', 'Very happy with this purchase. Great value for money.', 'Premium feel and works perfectly. Highly recommended.'][i % 3],
  })).filter((_: any, i: number) => i !== 1)); // unique (product,customer) pairs

  console.log('Seed complete:');
  console.log('  Admin:    admin@shopora.com / Admin@123');
  console.log('  Vendor:   vendor@shopora.com / Vendor@123  (TechNova, Growth plan)');
  console.log('  Vendor 2: vendor2@shopora.com / Vendor@123 (UrbanStyle, Pro plan)');
  console.log('  Pending:  pending@shopora.com / Vendor@123 (shop awaiting approval)');
  console.log('  Customer: customer@shopora.com / Customer@123');
  console.log(`  ${products.length} products, ${categories.length} categories, ${plans.length} plans, coupons WELCOME10 / SAVE20`);
  await mongoose.disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
