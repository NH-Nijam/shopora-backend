import {
  BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Injectable,
  NotFoundException, Param, Patch, Post, Query, UseGuards,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import {
  IsArray, IsBoolean, IsIn, IsNumber, IsOptional, IsString, Min, MinLength,
} from 'class-validator';
import { Model, Types } from 'mongoose';
import { AuthUser, CurrentUser, JwtAuthGuard, present, presentMany, Roles, RolesGuard } from '../common/common';
import { Category, Order, OrderStatus, Plan, Product, round2, Shop, slugify, User } from '../models/schemas';

export class ApplyVendorDto {
  @IsString() @MinLength(2) shopName: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() address?: string;
  @IsString() planId: string;
}
export class UpdateShopDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsString() logo?: string;
  @IsOptional() @IsString() banner?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() planId?: string;
}
export class ProductDto {
  @IsString() @MinLength(2) title: string;
  @IsOptional() @IsString() description?: string;
  @IsNumber() @Min(0) price: number;
  @IsOptional() @IsNumber() @Min(0) compareAtPrice?: number;
  @IsOptional() @IsArray() @IsString({ each: true }) images?: string[];
  @IsString() categoryId: string;
  @IsNumber() @Min(0) stock: number;
  @IsOptional() @IsString() sku?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) tags?: string[];
  @IsOptional() @IsBoolean() isFeatured?: boolean;
  @IsOptional() @IsIn(['active', 'draft', 'archived']) status?: string;
  @IsOptional() @IsString() metaTitle?: string;
  @IsOptional() @IsString() metaDescription?: string;
}
export class OrderStatusDto {
  @IsIn(['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled']) status: OrderStatus;
}

@Injectable()
export class VendorService {
  constructor(
    @InjectModel(Shop.name) private shops: Model<Shop>,
    @InjectModel(Product.name) private products: Model<Product>,
    @InjectModel(Order.name) private orders: Model<Order>,
    @InjectModel(Plan.name) private plans: Model<Plan>,
    @InjectModel(Category.name) private categories: Model<Category>,
    @InjectModel(User.name) private users: Model<User>,
  ) {}

  async myShop(userId: string) {
    const shop = await this.shops.findOne({ owner: new Types.ObjectId(userId) }).populate('plan');
    return shop ? present(shop) : null;
  }
  private async requireShop(userId: string) {
    const shop = await this.shops.findOne({ owner: new Types.ObjectId(userId) }).populate('plan');
    if (!shop) throw new NotFoundException('You do not have a shop yet. Apply to become a vendor first.');
    return shop;
  }

  async apply(user: AuthUser, dto: ApplyVendorDto) {
    if (await this.shops.exists({ owner: new Types.ObjectId(user.id) })) throw new BadRequestException('You already have a shop');
    const plan = await this.plans.findById(dto.planId);
    if (!plan || !plan.isActive) throw new BadRequestException('Please choose a valid subscription plan');
    let slug = slugify(dto.shopName);
    if (await this.shops.exists({ slug })) slug = `${slug}-${Math.floor(Math.random() * 9000 + 1000)}`;
    const shop = await this.shops.create({
      owner: new Types.ObjectId(user.id), name: dto.shopName.trim(), slug, description: dto.description ?? '',
      phone: dto.phone ?? '', address: dto.address ?? '', plan: plan._id, status: 'pending',
    });
    await this.users.updateOne({ _id: user.id }, { role: 'vendor' });
    await shop.populate('plan');
    return present(shop);
  }

  async updateShop(user: AuthUser, dto: UpdateShopDto) {
    const shop = await this.requireShop(user.id);
    const { planId, ...rest } = dto;
    Object.assign(shop, rest);
    if (planId) {
      const plan = await this.plans.findById(planId);
      if (!plan) throw new BadRequestException('Invalid plan');
      shop.plan = plan._id as any;
      shop.subscriptionStatus = 'active';
      shop.subscriptionRenewsAt = new Date(Date.now() + 30 * 24 * 3600 * 1000);
    }
    await shop.save();
    await shop.populate('plan');
    return present(shop);
  }

  async stats(user: AuthUser) {
    const shop = await this.requireShop(user.id);
    const [productCount, orders] = await Promise.all([
      this.products.countDocuments({ shop: shop._id }),
      this.orders.find({ 'vendorGroups.shop': shop._id }).lean(),
    ]);
    let revenue = 0, earnings = 0, commission = 0, pending = 0;
    for (const o of orders) {
      const g: any = (o.vendorGroups as any[]).find((x) => String(x.shop) === String(shop._id));
      if (!g || g.status === 'cancelled') continue;
      revenue += g.subtotal; earnings += g.vendorEarning; commission += g.commissionAmount;
      if (['pending', 'confirmed', 'processing'].includes(g.status)) pending += 1;
    }
    const lowStock = await this.products.countDocuments({ shop: shop._id, stock: { $lte: 5 }, status: 'active' });
    return {
      shop: present(shop), productCount, orderCount: orders.length, pendingOrders: pending,
      revenue: round2(revenue), earnings: round2(earnings), commissionPaid: round2(commission), lowStock,
    };
  }

  async listProducts(user: AuthUser) {
    const shop = await this.requireShop(user.id);
    return presentMany(await this.products.find({ shop: shop._id }).sort({ createdAt: -1 })
      .populate('category', 'name slug').lean());
  }

  async createProduct(user: AuthUser, dto: ProductDto) {
    const shop = await this.requireShop(user.id);
    if (shop.status !== 'approved') throw new ForbiddenException('Your shop is awaiting admin approval');
    const plan: any = shop.plan;
    if (plan?.productLimit > 0) {
      const count = await this.products.countDocuments({ shop: shop._id });
      if (count >= plan.productLimit) {
        throw new BadRequestException(`Your ${plan.name} plan allows ${plan.productLimit} products. Upgrade your plan to add more.`);
      }
    }
    if (!(await this.categories.exists({ _id: dto.categoryId }))) throw new BadRequestException('Invalid category');
    let slug = slugify(dto.title);
    if (await this.products.exists({ slug })) slug = `${slug}-${Math.floor(Math.random() * 9000 + 1000)}`;
    const product = await this.products.create({
      title: dto.title.trim(), slug, description: dto.description ?? '', price: dto.price,
      compareAtPrice: dto.compareAtPrice ?? 0, images: dto.images?.length ? dto.images : ['https://images.unsplash.com/photo-1441986300917-64674bd600d8?w=900&q=80'],
      category: new Types.ObjectId(dto.categoryId), shop: shop._id, vendor: new Types.ObjectId(user.id), stock: dto.stock,
      sku: dto.sku ?? '', tags: dto.tags ?? [], isFeatured: dto.isFeatured ?? false, status: dto.status ?? 'active',
    });
    return present(product);
  }

  async updateProduct(user: AuthUser, id: string, dto: ProductDto) {
    const shop = await this.requireShop(user.id);
    const product = await this.products.findOne({ _id: id, shop: shop._id });
    if (!product) throw new NotFoundException('Product not found');
    const { categoryId, ...rest } = dto as any;
    Object.assign(product, rest);
    if (categoryId) product.category = new Types.ObjectId(categoryId) as any;
    await product.save();
    return present(product);
  }

  async deleteProduct(user: AuthUser, id: string) {
    const shop = await this.requireShop(user.id);
    const res = await this.products.deleteOne({ _id: id, shop: shop._id });
    if (!res.deletedCount) throw new NotFoundException('Product not found');
    return { ok: true };
  }

  async listOrders(user: AuthUser, status?: string) {
    const shop = await this.requireShop(user.id);
    const orders = await this.orders.find({ 'vendorGroups.shop': shop._id }).sort({ createdAt: -1 })
      .populate('customer', 'name email phone').lean();
    const mapped = orders.map((o: any) => {
      const group = (o.vendorGroups as any[]).find((g) => String(g.shop) === String(shop._id));
      return { ...present(o), myGroup: present(group), myItems: presentMany((o.items as any[]).filter((i) => String(i.shop) === String(shop._id))) };
    });
    return status ? mapped.filter((o) => o.myGroup?.status === status) : mapped;
  }

  async updateOrderStatus(user: AuthUser, orderId: string, status: OrderStatus) {
    const shop = await this.requireShop(user.id);
    const order = await this.orders.findById(orderId);
    if (!order) throw new NotFoundException('Order not found');
    const group: any = (order.vendorGroups as any[]).find((g) => String(g.shop) === String(shop._id));
    if (!group) throw new NotFoundException('Order not found for your shop');
    group.status = status;
    const statuses = (order.vendorGroups as any[]).map((g) => g.status);
    if (statuses.every((s) => s === 'delivered')) { order.status = 'delivered'; if (order.paymentMethod === 'cod') order.paymentStatus = 'paid'; }
    else if (statuses.every((s) => s === 'cancelled')) order.status = 'cancelled';
    else if (statuses.includes('shipped')) order.status = 'shipped';
    else if (statuses.includes('processing')) order.status = 'processing';
    else if (statuses.includes('confirmed')) order.status = 'confirmed';
    await order.save();
    return present(order);
  }
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('vendors')
export class VendorController {
  constructor(private vendor: VendorService) {}
  @Roles('customer', 'vendor') @Post('apply') apply(@CurrentUser() u: AuthUser, @Body() dto: ApplyVendorDto) { return this.vendor.apply(u, dto); }
  @Roles('vendor', 'admin') @Get('me') me(@CurrentUser() u: AuthUser) { return this.vendor.myShop(u.id); }
  @Roles('vendor') @Patch('me') update(@CurrentUser() u: AuthUser, @Body() dto: UpdateShopDto) { return this.vendor.updateShop(u, dto); }
  @Roles('vendor') @Get('me/stats') stats(@CurrentUser() u: AuthUser) { return this.vendor.stats(u); }
  @Roles('vendor') @Get('me/products') products(@CurrentUser() u: AuthUser) { return this.vendor.listProducts(u); }
  @Roles('vendor') @Post('me/products') create(@CurrentUser() u: AuthUser, @Body() dto: ProductDto) { return this.vendor.createProduct(u, dto); }
  @Roles('vendor') @Patch('me/products/:id') updateProduct(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: ProductDto) { return this.vendor.updateProduct(u, id, dto); }
  @Roles('vendor') @Delete('me/products/:id') deleteProduct(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.vendor.deleteProduct(u, id); }
  @Roles('vendor') @Get('me/orders') orders(@CurrentUser() u: AuthUser, @Query('status') status?: string) { return this.vendor.listOrders(u, status); }
  @Roles('vendor') @Patch('me/orders/:id/status') orderStatus(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: OrderStatusDto) { return this.vendor.updateOrderStatus(u, id, dto.status); }
}
