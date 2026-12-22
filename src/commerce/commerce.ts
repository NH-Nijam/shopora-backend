import {
  BadRequestException, Body, Controller, Delete, Get, Injectable, NotFoundException,
  Param, Patch, Post, UseGuards,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { IsArray, IsIn, IsInt, IsNumber, IsOptional, IsString, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { Model, Types } from 'mongoose';
import { AuthUser, CurrentUser, JwtAuthGuard, present, presentMany, Roles, RolesGuard } from '../common/common';
import { Coupon, Order, Plan, Product, round2, Shop, User } from '../models/schemas';

export class CouponValidateDto {
  @IsString() code: string;
  @IsNumber() @Min(0) subtotal: number;
}
export class OrderItemDto {
  @IsString() productId: string;
  @IsInt() @Min(1) quantity: number;
}
export class ShippingDto {
  @IsString() fullName: string;
  @IsString() phone: string;
  @IsString() address: string;
  @IsString() city: string;
  @IsOptional() @IsString() postalCode?: string;
  @IsOptional() @IsString() country?: string;
}
export class CreateOrderDto {
  @IsArray() @ValidateNested({ each: true }) @Type(() => OrderItemDto) items: OrderItemDto[];
  @ValidateNested() @Type(() => ShippingDto) shippingAddress: ShippingDto;
  @IsIn(['cod', 'manual']) paymentMethod: 'cod' | 'manual';
  @IsOptional() @IsString() couponCode?: string;
  @IsOptional() @IsString() note?: string;
}

@Injectable()
export class CommerceService {
  constructor(
    @InjectModel(Product.name) private products: Model<Product>,
    @InjectModel(Order.name) private orders: Model<Order>,
    @InjectModel(Coupon.name) private coupons: Model<Coupon>,
    @InjectModel(Shop.name) private shops: Model<Shop>,
    @InjectModel(Plan.name) private plans: Model<Plan>,
    @InjectModel(User.name) private users: Model<User>,
  ) {}

  async validateCoupon(code: string, subtotal: number) {
    const coupon = await this.coupons.findOne({ code: code.toUpperCase().trim(), isActive: true });
    if (!coupon) throw new BadRequestException('Invalid coupon code');
    if (coupon.expiresAt && coupon.expiresAt < new Date()) throw new BadRequestException('This coupon has expired');
    if (coupon.usageLimit > 0 && coupon.usedCount >= coupon.usageLimit) throw new BadRequestException('This coupon has reached its usage limit');
    if (subtotal < coupon.minSubtotal) throw new BadRequestException(`Minimum order value for this coupon is $${coupon.minSubtotal}`);
    let discount = coupon.type === 'percent' ? (subtotal * coupon.value) / 100 : coupon.value;
    if (coupon.maxDiscount > 0) discount = Math.min(discount, coupon.maxDiscount);
    discount = round2(Math.min(discount, subtotal));
    return { code: coupon.code, type: coupon.type, value: coupon.value, discount };
  }

  async createOrder(user: AuthUser, dto: CreateOrderDto) {
    if (!dto.items?.length) throw new BadRequestException('Cart is empty');
    const items: any[] = [];
    const groupMap = new Map<string, any>();
    let subtotal = 0;
    for (const line of dto.items) {
      const product = await this.products.findById(line.productId).populate('shop', 'name status plan');
      if (!product || product.status !== 'active') throw new BadRequestException('One of the products is no longer available');
      const shop: any = product.shop;
      if (!shop || shop.status !== 'approved') throw new BadRequestException(`"${product.title}" is from a shop that is not currently selling`);
      if (product.stock < line.quantity) throw new BadRequestException(`Only ${product.stock} left in stock for "${product.title}"`);
      const lineTotal = round2(product.price * line.quantity);
      subtotal = round2(subtotal + lineTotal);
      items.push({
        product: product._id, title: product.title, image: product.images[0] ?? '',
        price: product.price, quantity: line.quantity, shop: shop._id, shopName: shop.name, subtotal: lineTotal,
      });
      const key = String(shop._id);
      if (!groupMap.has(key)) {
        const plan = await this.plans.findById(shop.plan);
        groupMap.set(key, { shop: shop._id, shopName: shop.name, subtotal: 0, commissionPercent: plan?.commissionPercent ?? 10, status: 'pending' });
      }
      groupMap.get(key).subtotal = round2(groupMap.get(key).subtotal + lineTotal);
      product.stock -= line.quantity;
      product.soldCount += line.quantity;
      await product.save();
    }
    let discount = 0;
    let couponCode = '';
    if (dto.couponCode) {
      const v = await this.validateCoupon(dto.couponCode, subtotal);
      discount = v.discount; couponCode = v.code;
      await this.coupons.updateOne({ code: couponCode }, { $inc: { usedCount: 1 } });
    }
    const shippingFee = subtotal - discount >= 100 ? 0 : 6.99;
    const vendorGroups = [...groupMap.values()].map((g) => {
      const share = subtotal > 0 ? g.subtotal / subtotal : 0;
      const net = round2(g.subtotal - discount * share);
      const commissionAmount = round2((net * g.commissionPercent) / 100);
      return { ...g, commissionAmount, vendorEarning: round2(net - commissionAmount) };
    });
    const order = await this.orders.create({
      orderNumber: `SHP-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`,
      customer: new Types.ObjectId(user.id), items, vendorGroups, subtotal, discount, shippingFee,
      total: round2(subtotal - discount + shippingFee), couponCode,
      paymentMethod: dto.paymentMethod, paymentStatus: 'unpaid', status: 'pending',
      shippingAddress: { ...dto.shippingAddress }, note: dto.note ?? '',
    });
    for (const g of vendorGroups) await this.shops.updateOne({ _id: g.shop }, { $inc: { totalSales: g.subtotal } });
    return present(order);
  }

  async myOrders(user: AuthUser) {
    return presentMany(await this.orders.find({ customer: new Types.ObjectId(user.id) }).sort({ createdAt: -1 }).lean());
  }
  async orderById(user: AuthUser, id: string) {
    const order = await this.orders.findById(id).lean();
    if (!order) throw new NotFoundException('Order not found');
    if (user.role !== 'admin' && String(order.customer) !== user.id) throw new NotFoundException('Order not found');
    return present(order);
  }
  async cancelOrder(user: AuthUser, id: string) {
    const order = await this.orders.findById(id);
    if (!order || String(order.customer) !== user.id) throw new NotFoundException('Order not found');
    if (!['pending', 'confirmed'].includes(order.status)) throw new BadRequestException('This order can no longer be cancelled');
    order.status = 'cancelled';
    order.vendorGroups.forEach((g: any) => (g.status = 'cancelled'));
    for (const item of order.items as any[]) {
      await this.products.updateOne({ _id: item.product }, { $inc: { stock: item.quantity, soldCount: -item.quantity } });
    }
    await order.save();
    return present(order);
  }

  async wishlist(user: AuthUser) {
    const u = await this.users.findById(user.id).populate({
      path: 'wishlist', populate: [{ path: 'category', select: 'name slug' }, { path: 'shop', select: 'name slug logo' }],
    });
    return presentMany((u?.wishlist ?? []) as any[]);
  }
  async addWishlist(user: AuthUser, productId: string) {
    if (!(await this.products.exists({ _id: productId }))) throw new NotFoundException('Product not found');
    await this.users.updateOne({ _id: user.id }, { $addToSet: { wishlist: new Types.ObjectId(productId) } });
    return { ok: true };
  }
  async removeWishlist(user: AuthUser, productId: string) {
    await this.users.updateOne({ _id: user.id }, { $pull: { wishlist: new Types.ObjectId(productId) } });
    return { ok: true };
  }
}

@Controller()
export class CommerceController {
  constructor(private commerce: CommerceService) {}
  @Post('coupons/validate') validate(@Body() dto: CouponValidateDto) { return this.commerce.validateCoupon(dto.code, dto.subtotal); }
  @UseGuards(JwtAuthGuard, RolesGuard) @Roles('customer', 'vendor', 'admin')
  @Post('orders') create(@CurrentUser() u: AuthUser, @Body() dto: CreateOrderDto) { return this.commerce.createOrder(u, dto); }
  @UseGuards(JwtAuthGuard) @Get('orders/my') my(@CurrentUser() u: AuthUser) { return this.commerce.myOrders(u); }
  @UseGuards(JwtAuthGuard) @Get('orders/:id') one(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.commerce.orderById(u, id); }
  @UseGuards(JwtAuthGuard) @Patch('orders/:id/cancel') cancel(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.commerce.cancelOrder(u, id); }
  @UseGuards(JwtAuthGuard) @Get('wishlist') wishlist(@CurrentUser() u: AuthUser) { return this.commerce.wishlist(u); }
  @UseGuards(JwtAuthGuard) @Post('wishlist/:productId') add(@CurrentUser() u: AuthUser, @Param('productId') id: string) { return this.commerce.addWishlist(u, id); }
  @UseGuards(JwtAuthGuard) @Delete('wishlist/:productId') remove(@CurrentUser() u: AuthUser, @Param('productId') id: string) { return this.commerce.removeWishlist(u, id); }
}
