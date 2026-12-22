import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type Role = 'admin' | 'vendor' | 'customer';
export type ShopStatus = 'pending' | 'approved' | 'rejected' | 'suspended';
export type OrderStatus = 'pending' | 'confirmed' | 'processing' | 'shipped' | 'delivered' | 'cancelled';

@Schema({ timestamps: true })
export class User extends Document {
  @Prop({ required: true, trim: true }) name: string;
  @Prop({ required: true, unique: true, lowercase: true, trim: true, index: true }) email: string;
  @Prop({ required: true }) passwordHash: string;
  @Prop({ required: true, enum: ['admin', 'vendor', 'customer'], default: 'customer' }) role: Role;
  @Prop({ default: '' }) phone: string;
  @Prop({ default: '' }) avatar: string;
  @Prop({ default: '', index: true }) googleId: string;
  @Prop({ type: [{ type: Types.ObjectId, ref: 'Product' }], default: [] }) wishlist: Types.ObjectId[];
  @Prop({ default: true }) isActive: boolean;
}
export const UserSchema = SchemaFactory.createForClass(User);

@Schema({ timestamps: true })
export class Plan extends Document {
  @Prop({ required: true, trim: true }) name: string;
  @Prop({ required: true, unique: true, lowercase: true }) slug: string;
  @Prop({ required: true, min: 0 }) priceMonthly: number;
  @Prop({ required: true, min: 0 }) productLimit: number; // 0 = unlimited
  @Prop({ required: true, min: 0, max: 100 }) commissionPercent: number;
  @Prop({ type: [String], default: [] }) features: string[];
  @Prop({ default: false }) isPopular: boolean;
  @Prop({ default: true }) isActive: boolean;
}
export const PlanSchema = SchemaFactory.createForClass(Plan);

@Schema({ timestamps: true })
export class Shop extends Document {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, unique: true, index: true }) owner: Types.ObjectId;
  @Prop({ required: true, trim: true }) name: string;
  @Prop({ required: true, unique: true, lowercase: true, index: true }) slug: string;
  @Prop({ default: '' }) description: string;
  @Prop({ default: '' }) logo: string;
  @Prop({ default: '' }) banner: string;
  @Prop({ default: '' }) phone: string;
  @Prop({ default: '' }) address: string;
  @Prop({ required: true, enum: ['pending', 'approved', 'rejected', 'suspended'], default: 'pending' }) status: ShopStatus;
  @Prop({ type: Types.ObjectId, ref: 'Plan', required: true }) plan: Types.ObjectId;
  @Prop({ enum: ['trialing', 'active', 'past_due', 'cancelled'], default: 'trialing' }) subscriptionStatus: string;
  @Prop({ type: Date, default: () => new Date(Date.now() + 30 * 24 * 3600 * 1000) }) subscriptionRenewsAt: Date;
  @Prop({ default: 0 }) rating: number;
  @Prop({ default: 0 }) reviewsCount: number;
  @Prop({ default: 0 }) totalSales: number;
  @Prop({ default: false, index: true }) isOfficial: boolean; // admin-owned shop
}
export const ShopSchema = SchemaFactory.createForClass(Shop);

@Schema({ timestamps: true })
export class Category extends Document {
  @Prop({ required: true, trim: true }) name: string;
  @Prop({ required: true, unique: true, lowercase: true }) slug: string;
  @Prop({ default: '' }) image: string;
  @Prop({ default: '' }) description: string;
  @Prop({ default: true }) isActive: boolean;
}
export const CategorySchema = SchemaFactory.createForClass(Category);

@Schema({ timestamps: true })
export class Product extends Document {
  @Prop({ required: true, trim: true, index: true }) title: string;
  @Prop({ required: true, unique: true, lowercase: true }) slug: string;
  @Prop({ default: '' }) description: string;
  @Prop({ required: true, min: 0 }) price: number;
  @Prop({ min: 0, default: 0 }) compareAtPrice: number;
  @Prop({ type: [String], default: [] }) images: string[];
  @Prop({ type: Types.ObjectId, ref: 'Category', required: true, index: true }) category: Types.ObjectId;
  @Prop({ type: Types.ObjectId, ref: 'Shop', required: true, index: true }) shop: Types.ObjectId;
  @Prop({ type: Types.ObjectId, ref: 'User', required: true }) vendor: Types.ObjectId;
  @Prop({ required: true, min: 0, default: 0 }) stock: number;
  @Prop({ default: '' }) sku: string;
  @Prop({ type: [String], default: [] }) tags: string[];
  @Prop({ default: '' }) metaTitle: string;
  @Prop({ default: '' }) metaDescription: string;
  @Prop({ default: false, index: true }) isFeatured: boolean;
  @Prop({ default: 0, index: true }) pinRank: number; // 0 = unpinned; 1 = pinned first, 2 = second, ...
  @Prop({ enum: ['active', 'draft', 'archived'], default: 'active' }) status: string;
  @Prop({ default: 0 }) rating: number;
  @Prop({ default: 0 }) reviewsCount: number;
  @Prop({ default: 0 }) soldCount: number;
}
export const ProductSchema = SchemaFactory.createForClass(Product);
ProductSchema.index({ title: 'text', description: 'text', tags: 'text' });
// Fast catalog queries at unlimited-vendor scale:
ProductSchema.index({ status: 1, pinRank: 1, isFeatured: -1, soldCount: -1 });
ProductSchema.index({ status: 1, category: 1, createdAt: -1 });
ProductSchema.index({ status: 1, shop: 1, createdAt: -1 });
ProductSchema.index({ status: 1, soldCount: -1 });
ProductSchema.index({ status: 1, rating: -1, reviewsCount: -1 });
ProductSchema.index({ status: 1, createdAt: -1 });
ProductSchema.index({ status: 1, price: 1 });

@Schema({ _id: false })
export class OrderItem {
  @Prop({ type: Types.ObjectId, ref: 'Product', required: true }) product: Types.ObjectId;
  @Prop({ required: true }) title: string;
  @Prop({ default: '' }) image: string;
  @Prop({ required: true }) price: number;
  @Prop({ required: true, min: 1 }) quantity: number;
  @Prop({ type: Types.ObjectId, ref: 'Shop', required: true }) shop: Types.ObjectId;
  @Prop({ default: '' }) shopName: string;
  @Prop({ required: true }) subtotal: number;
}
export const OrderItemSchema = SchemaFactory.createForClass(OrderItem);

@Schema({ _id: false })
export class VendorGroup {
  @Prop({ type: Types.ObjectId, ref: 'Shop', required: true }) shop: Types.ObjectId;
  @Prop({ default: '' }) shopName: string;
  @Prop({ required: true }) subtotal: number;
  @Prop({ required: true }) commissionPercent: number;
  @Prop({ required: true }) commissionAmount: number;
  @Prop({ required: true }) vendorEarning: number;
  @Prop({ enum: ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'], default: 'pending' }) status: OrderStatus;
}
export const VendorGroupSchema = SchemaFactory.createForClass(VendorGroup);

@Schema({ timestamps: true })
export class Order extends Document {
  @Prop({ required: true, unique: true, index: true }) orderNumber: string;
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true }) customer: Types.ObjectId;
  @Prop({ type: [OrderItemSchema], default: [] }) items: OrderItem[];
  @Prop({ type: [VendorGroupSchema], default: [] }) vendorGroups: VendorGroup[];
  @Prop({ required: true }) subtotal: number;
  @Prop({ default: 0 }) discount: number;
  @Prop({ default: 0 }) shippingFee: number;
  @Prop({ required: true }) total: number;
  @Prop({ default: '' }) couponCode: string;
  @Prop({ enum: ['cod', 'manual'], default: 'cod' }) paymentMethod: string;
  @Prop({ enum: ['unpaid', 'paid', 'refunded'], default: 'unpaid' }) paymentStatus: string;
  @Prop({ enum: ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'], default: 'pending' }) status: OrderStatus;
  @Prop({ type: Object, required: true }) shippingAddress: Record<string, string>;
  @Prop({ default: '' }) note: string;
}
export const OrderSchema = SchemaFactory.createForClass(Order);

@Schema({ timestamps: true })
export class Coupon extends Document {
  @Prop({ required: true, unique: true, uppercase: true, trim: true }) code: string;
  @Prop({ enum: ['percent', 'fixed'], default: 'percent' }) type: string;
  @Prop({ required: true, min: 0 }) value: number;
  @Prop({ default: 0 }) minSubtotal: number;
  @Prop({ default: 0 }) maxDiscount: number; // 0 = no cap
  @Prop({ type: Date }) expiresAt?: Date;
  @Prop({ default: 0 }) usageLimit: number; // 0 = unlimited
  @Prop({ default: 0 }) usedCount: number;
  @Prop({ default: true }) isActive: boolean;
}
export const CouponSchema = SchemaFactory.createForClass(Coupon);

@Schema({ timestamps: true })
export class Review extends Document {
  @Prop({ type: Types.ObjectId, ref: 'Product', required: true, index: true }) product: Types.ObjectId;
  @Prop({ type: Types.ObjectId, ref: 'User', required: true }) customer: Types.ObjectId;
  @Prop({ default: '' }) customerName: string;
  @Prop({ required: true, min: 1, max: 5 }) rating: number;
  @Prop({ default: '' }) comment: string;
}
export const ReviewSchema = SchemaFactory.createForClass(Review);
ReviewSchema.index({ product: 1, customer: 1 }, { unique: true });

@Schema({ timestamps: true })
export class SiteSettings extends Document {
  @Prop({ required: true, unique: true, default: 'site' }) key: string;
  @Prop({ default: 'Shopora' }) siteName: string;
  @Prop({ default: '' }) tagline: string;
  @Prop({ default: '' }) logoUrl: string;
  @Prop({ default: '' }) faviconUrl: string;
  @Prop({ default: '#047857' }) primaryColor: string;
  @Prop({ default: '' }) metaTitle: string;
  @Prop({ default: '' }) metaDescription: string;
  @Prop({ default: '' }) metaKeywords: string;
  @Prop({ default: '' }) ogImageUrl: string;
  @Prop({ default: '' }) twitterHandle: string;
  @Prop({ default: '' }) siteUrl: string;
  @Prop({ default: '' }) googleVerification: string;
  @Prop({ default: '' }) ga4Id: string;
  @Prop({ default: '' }) facebookPixelId: string;
  @Prop({ default: true }) allowIndexing: boolean;
  @Prop({ default: true }) sitemapEnabled: boolean;
}
export const SiteSettingsSchema = SchemaFactory.createForClass(SiteSettings);

export const ALL_SCHEMAS = [
  { name: User.name, schema: UserSchema },
  { name: Plan.name, schema: PlanSchema },
  { name: Shop.name, schema: ShopSchema },
  { name: Category.name, schema: CategorySchema },
  { name: Product.name, schema: ProductSchema },
  { name: Order.name, schema: OrderSchema },
  { name: Coupon.name, schema: CouponSchema },
  { name: Review.name, schema: ReviewSchema },
  { name: SiteSettings.name, schema: SiteSettingsSchema },
];

export function slugify(input: string): string {
  return input.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'item';
}
export const round2 = (n: number) => Math.round(n * 100) / 100;
