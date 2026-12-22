import {
  BadRequestException, Body, Controller, Delete, Get, Injectable, NotFoundException,
  Param, Patch, Post, Query, UseGuards,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { IsArray, IsBoolean, IsIn, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { Model, Types } from 'mongoose';
import { AuthUser, CurrentUser, JwtAuthGuard, present, presentMany, Roles, RolesGuard } from '../common/common';
import { Category, Coupon, Order, OrderStatus, Plan, Product, round2, Shop, slugify, User } from '../models/schemas';

export class ShopStatusDto { @IsIn(['pending', 'approved', 'rejected', 'suspended']) status: string; }
export class PlanDto {
  @IsString() name: string;
  @IsNumber() @Min(0) priceMonthly: number;
  @IsNumber() @Min(0) productLimit: number;
  @IsNumber() @Min(0) commissionPercent: number;
  @IsOptional() @IsArray() @IsString({ each: true }) features?: string[];
  @IsOptional() @IsBoolean() isPopular?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class CategoryDto {
  @IsString() name: string;
  @IsOptional() @IsString() image?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class CouponDto {
  @IsString() code: string;
  @IsIn(['percent', 'fixed']) type: string;
  @IsNumber() @Min(0) value: number;
  @IsOptional() @IsNumber() @Min(0) minSubtotal?: number;
  @IsOptional() @IsNumber() @Min(0) maxDiscount?: number;
  @IsOptional() @IsNumber() @Min(0) usageLimit?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
export class AdminOrderStatusDto {
  @IsIn(['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled']) status: OrderStatus;
  @IsOptional() @IsIn(['unpaid', 'paid', 'refunded']) paymentStatus?: string;
}
export class AdminProductUpdateDto {
  @IsOptional() @IsBoolean() isFeatured?: boolean;
  @IsOptional() @IsNumber() @Min(0) pinRank?: number; // 0 unpin, 1 first, 2 second...
  @IsOptional() @IsIn(['active', 'draft', 'archived']) status?: string;
  @IsOptional() @IsString() metaTitle?: string;
  @IsOptional() @IsString() metaDescription?: string;
}
export class AdminProductCreateDto {
  @IsString() title: string;
  @IsOptional() @IsString() description?: string;
  @IsNumber() @Min(0) price: number;
  @IsOptional() @IsNumber() @Min(0) compareAtPrice?: number;
  @IsOptional() @IsString() image?: string;
  @IsString() categoryId: string;
  @IsOptional() @IsNumber() @Min(0) stock?: number;
  @IsOptional() @IsBoolean() isFeatured?: boolean;
  @IsOptional() @IsNumber() @Min(0) pinRank?: number;
}
export class UserUpdateDto {
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsIn(['admin', 'vendor', 'customer']) role?: string;
}

@Injectable()
export class AdminService {
  constructor(
    @InjectModel(User.name) private users: Model<User>,
    @InjectModel(Shop.name) private shops: Model<Shop>,
    @InjectModel(Product.name) private products: Model<Product>,
    @InjectModel(Order.name) private orders: Model<Order>,
    @InjectModel(Plan.name) private plans: Model<Plan>,
    @InjectModel(Category.name) private categories: Model<Category>,
    @InjectModel(Coupon.name) private coupons: Model<Coupon>,
  ) {}

  async stats() {
    const [users, vendors, pendingVendors, products, orders] = await Promise.all([
      this.users.countDocuments(), this.shops.countDocuments({ status: 'approved' }),
      this.shops.countDocuments({ status: 'pending' }), this.products.countDocuments(),
      this.orders.find({ status: { $ne: 'cancelled' } }).lean(),
    ]);
    let revenue = 0, commission = 0, subscriptionRevenue = 0;
    for (const o of orders) {
      revenue += o.total;
      for (const g of o.vendorGroups as any[]) commission += g.commissionAmount;
    }
    const shops = await this.shops.find({ status: 'approved' }).populate('plan', 'priceMonthly').lean();
    for (const s of shops as any[]) subscriptionRevenue += s.plan?.priceMonthly ?? 0;
    const recentOrders = await this.orders.find().sort({ createdAt: -1 }).limit(8).populate('customer', 'name email').lean();
    return {
      users, vendors, pendingVendors, products, orders: orders.length,
      revenue: round2(revenue), commissionEarned: round2(commission),
      monthlySubscriptionRevenue: round2(subscriptionRevenue),
      recentOrders: presentMany(recentOrders),
    };
  }

  async listShops(status?: string) {
    const filter: any = status ? { status } : {};
    return presentMany(await this.shops.find(filter).sort({ createdAt: -1 })
      .populate('owner', 'name email phone').populate('plan', 'name slug priceMonthly commissionPercent productLimit').lean());
  }
  async setShopStatus(id: string, status: string) {
    const shop = await this.shops.findByIdAndUpdate(id, { status }, { new: true }).populate('plan');
    if (!shop) throw new NotFoundException('Shop not found');
    return present(shop);
  }
  async listUsers(q?: string) {
    const filter = q ? { $or: [{ name: { $regex: q, $options: 'i' } }, { email: { $regex: q, $options: 'i' } }] } : {};
    return presentMany(await this.users.find(filter).sort({ createdAt: -1 }).lean());
  }
  async updateUser(id: string, dto: UserUpdateDto) {
    const user = await this.users.findByIdAndUpdate(id, { $set: dto }, { new: true });
    if (!user) throw new NotFoundException('User not found');
    return present(user);
  }
  async listOrders(status?: string) {
    const filter: any = status ? { status } : {};
    return presentMany(await this.orders.find(filter).sort({ createdAt: -1 }).populate('customer', 'name email phone').lean());
  }
  async setOrderStatus(id: string, dto: AdminOrderStatusDto) {
    const order = await this.orders.findById(id);
    if (!order) throw new NotFoundException('Order not found');
    order.status = dto.status;
    if (dto.paymentStatus) order.paymentStatus = dto.paymentStatus;
    if (dto.status === 'delivered' && order.paymentMethod === 'cod') order.paymentStatus = 'paid';
    order.vendorGroups.forEach((g: any) => (g.status = dto.status));
    await order.save();
    return present(order);
  }
  async listProducts() {
    return presentMany(await this.products.find().sort({ createdAt: -1 })
      .populate('shop', 'name slug isOfficial').populate('category', 'name slug').lean());
  }
  async updateProduct(id: string, dto: AdminProductUpdateDto) {
    const p = await this.products.findByIdAndUpdate(id, { $set: dto }, { new: true })
      .populate('shop', 'name slug isOfficial').populate('category', 'name slug');
    if (!p) throw new NotFoundException('Product not found');
    return present(p);
  }
  /** Admin's own products live in the official shop, shown beside vendor products. */
  async officialShop(admin: AuthUser) {
    let shop = await this.shops.findOne({ isOfficial: true });
    if (!shop) {
      const plan = (await this.plans.findOne({ slug: 'pro' })) ?? (await this.plans.findOne());
      if (!plan) throw new BadRequestException('Create a subscription plan first');
      shop = await this.shops.create({
        owner: new Types.ObjectId(admin.id), name: 'Shopora Official',
        slug: 'shopora-official', status: 'approved', plan: plan._id,
        isOfficial: true, subscriptionStatus: 'active', rating: 5,
        description: 'Official products sold directly by Shopora.',
      });
    }
    return shop;
  }
  async createOfficialProduct(admin: AuthUser, dto: AdminProductCreateDto) {
    const shop = await this.officialShop(admin);
    const category = await this.categories.findById(dto.categoryId);
    if (!category) throw new BadRequestException('Category not found');
    let slug = slugify(dto.title);
    if (await this.products.exists({ slug })) slug = `${slug}-${Date.now().toString(36)}`;
    const p = await this.products.create({
      title: dto.title.trim(), slug, description: dto.description ?? '',
      price: dto.price, compareAtPrice: dto.compareAtPrice ?? 0,
      images: dto.image ? [dto.image] : [], category: category._id,
      shop: shop._id, vendor: new Types.ObjectId(admin.id),
      stock: dto.stock ?? 100, isFeatured: dto.isFeatured ?? false,
      pinRank: dto.pinRank ?? 0, status: 'active',
    });
    await p.populate('shop', 'name slug isOfficial');
    await p.populate('category', 'name slug');
    return present(p);
  }
  async deleteProduct(id: string) {
    const res = await this.products.deleteOne({ _id: id });
    if (!res.deletedCount) throw new NotFoundException('Product not found');
    return { ok: true };
  }

  async createPlan(dto: PlanDto) {
    let slug = slugify(dto.name);
    if (await this.plans.exists({ slug })) throw new BadRequestException('A plan with this name already exists');
    return present(await this.plans.create({ ...dto, slug, features: dto.features ?? [] }));
  }
  async updatePlan(id: string, dto: PlanDto) {
    const plan = await this.plans.findByIdAndUpdate(id, { $set: dto }, { new: true });
    if (!plan) throw new NotFoundException('Plan not found');
    return present(plan);
  }
  async deletePlan(id: string) {
    if (await this.shops.exists({ plan: new Types.ObjectId(id) })) throw new BadRequestException('Shops are using this plan; move them first');
    await this.plans.deleteOne({ _id: id });
    return { ok: true };
  }
  async createCategory(dto: CategoryDto) {
    const slug = slugify(dto.name);
    if (await this.categories.exists({ slug })) throw new BadRequestException('Category already exists');
    return present(await this.categories.create({ ...dto, slug }));
  }
  async updateCategory(id: string, dto: CategoryDto) {
    const cat = await this.categories.findByIdAndUpdate(id, { $set: dto }, { new: true });
    if (!cat) throw new NotFoundException('Category not found');
    return present(cat);
  }
  async deleteCategory(id: string) {
    if (await this.products.exists({ category: new Types.ObjectId(id) })) throw new BadRequestException('Products use this category');
    await this.categories.deleteOne({ _id: id });
    return { ok: true };
  }
  async listCoupons() { return presentMany(await this.coupons.find().sort({ createdAt: -1 }).lean()); }
  async createCoupon(dto: CouponDto) {
    const code = dto.code.toUpperCase().trim();
    if (await this.coupons.exists({ code })) throw new BadRequestException('Coupon code already exists');
    return present(await this.coupons.create({ ...dto, code }));
  }
  async updateCoupon(id: string, dto: CouponDto) {
    const c = await this.coupons.findByIdAndUpdate(id, { $set: { ...dto, code: dto.code.toUpperCase().trim() } }, { new: true });
    if (!c) throw new NotFoundException('Coupon not found');
    return present(c);
  }
  async deleteCoupon(id: string) { await this.coupons.deleteOne({ _id: id }); return { ok: true }; }
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
@Controller('admin')
export class AdminController {
  constructor(private admin: AdminService) {}
  @Get('stats') stats() { return this.admin.stats(); }
  @Get('shops') shops(@Query('status') status?: string) { return this.admin.listShops(status); }
  @Patch('shops/:id/status') shopStatus(@Param('id') id: string, @Body() dto: ShopStatusDto) { return this.admin.setShopStatus(id, dto.status); }
  @Get('users') users(@Query('q') q?: string) { return this.admin.listUsers(q); }
  @Patch('users/:id') updateUser(@Param('id') id: string, @Body() dto: UserUpdateDto) { return this.admin.updateUser(id, dto); }
  @Get('orders') orders(@Query('status') status?: string) { return this.admin.listOrders(status); }
  @Patch('orders/:id/status') orderStatus(@Param('id') id: string, @Body() dto: AdminOrderStatusDto) { return this.admin.setOrderStatus(id, dto); }
  @Get('products') products() { return this.admin.listProducts(); }
  @Patch('products/:id') updateProduct(@Param('id') id: string, @Body() dto: AdminProductUpdateDto) { return this.admin.updateProduct(id, dto); }
  @Post('products') createProduct(@CurrentUser() u: AuthUser, @Body() dto: AdminProductCreateDto) { return this.admin.createOfficialProduct(u, dto); }
  @Delete('products/:id') deleteProduct(@Param('id') id: string) { return this.admin.deleteProduct(id); }
  @Post('plans') createPlan(@Body() dto: PlanDto) { return this.admin.createPlan(dto); }
  @Patch('plans/:id') updatePlan(@Param('id') id: string, @Body() dto: PlanDto) { return this.admin.updatePlan(id, dto); }
  @Delete('plans/:id') deletePlan(@Param('id') id: string) { return this.admin.deletePlan(id); }
  @Post('categories') createCategory(@Body() dto: CategoryDto) { return this.admin.createCategory(dto); }
  @Patch('categories/:id') updateCategory(@Param('id') id: string, @Body() dto: CategoryDto) { return this.admin.updateCategory(id, dto); }
  @Delete('categories/:id') deleteCategory(@Param('id') id: string) { return this.admin.deleteCategory(id); }
  @Get('coupons') coupons() { return this.admin.listCoupons(); }
  @Post('coupons') createCoupon(@Body() dto: CouponDto) { return this.admin.createCoupon(dto); }
  @Patch('coupons/:id') updateCoupon(@Param('id') id: string, @Body() dto: CouponDto) { return this.admin.updateCoupon(id, dto); }
  @Delete('coupons/:id') deleteCoupon(@Param('id') id: string) { return this.admin.deleteCoupon(id); }
}
