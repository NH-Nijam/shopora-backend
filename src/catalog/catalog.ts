import { BadRequestException, Body, Controller, Get, Injectable, NotFoundException, Param, Post, Query, UseGuards } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Model, Types } from 'mongoose';
import { AuthUser, CurrentUser, JwtAuthGuard, present, presentMany } from '../common/common';
import { Category, Plan, Product, Review, Shop } from '../models/schemas';

export class ReviewDto {
  @IsInt() @Min(1) @Max(5) rating: number;
  @IsOptional() @IsString() @MaxLength(1000) comment?: string;
}

@Injectable()
export class CatalogService {
  constructor(
    @InjectModel(Product.name) private products: Model<Product>,
    @InjectModel(Category.name) private categories: Model<Category>,
    @InjectModel(Shop.name) private shops: Model<Shop>,
    @InjectModel(Plan.name) private plans: Model<Plan>,
    @InjectModel(Review.name) private reviews: Model<Review>,
  ) {}

  async listProducts(q: Record<string, string>) {
    const page = Math.max(1, parseInt(q.page || '1', 10) || 1);
    const limit = Math.min(60, Math.max(1, parseInt(q.limit || '12', 10) || 12));
    const filter: any = { status: 'active' };
    if (q.search) filter.$or = [
      { title: { $regex: q.search, $options: 'i' } },
      { description: { $regex: q.search, $options: 'i' } },
      { tags: { $regex: q.search, $options: 'i' } },
    ];
    if (q.category) {
      const cat = Types.ObjectId.isValid(q.category)
        ? await this.categories.findById(q.category) : await this.categories.findOne({ slug: q.category });
      filter.category = cat ? cat._id : new Types.ObjectId();
    }
    if (q.shop) {
      const shop = Types.ObjectId.isValid(q.shop)
        ? await this.shops.findById(q.shop) : await this.shops.findOne({ slug: q.shop });
      filter.shop = shop ? shop._id : new Types.ObjectId();
    }
    if (q.featured === 'true') filter.isFeatured = true;
    if (q.minPrice || q.maxPrice) {
      filter.price = {};
      if (q.minPrice) filter.price.$gte = Number(q.minPrice);
      if (q.maxPrice) filter.price.$lte = Number(q.maxPrice);
    }
    if (q.sort === 'recommended') return this.recommended(filter, page, limit);
    const sortMap: Record<string, any> = {
      newest: { createdAt: -1 }, price_asc: { price: 1 }, price_desc: { price: -1 },
      rating: { rating: -1 }, popular: { soldCount: -1 },
      discount: { compareAtPrice: -1 },
    };
    const [items, total] = await Promise.all([
      this.products.find(filter).sort(sortMap[q.sort] ?? sortMap.newest)
        .skip((page - 1) * limit).limit(limit)
        .populate('category', 'name slug').populate('shop', 'name slug logo status isOfficial rating').lean(),
      this.products.countDocuments(filter),
    ]);
    const visible = items.filter((p: any) => !p.shop || p.shop.status === 'approved');
    return { items: presentMany(visible), total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  async product(idOrSlug: string) {
    const p = Types.ObjectId.isValid(idOrSlug)
      ? await this.products.findById(idOrSlug) : await this.products.findOne({ slug: idOrSlug });
    if (!p || p.status !== 'active') throw new NotFoundException('Product not found');
    await p.populate('category', 'name slug');
    await p.populate('shop', 'name slug logo description rating status isOfficial');
    const related = await this.products.find({ category: p.category, _id: { $ne: p._id }, status: 'active' })
      .limit(4).populate('category', 'name slug').populate('shop', 'name slug logo isOfficial').lean();
    return { ...present(p), related: presentMany(related) };
  }

  /**
   * Landing/app ranking. Score = admin pin (strongest) > featured > official
   * shop > sales + rating/reviews + discount + in-stock + shop rating +
   * freshness. Then vendor diversity: at most 2 products per shop in the
   * first pass so one vendor cannot fill the whole first screen.
   */
  async recommended(filter: any, page: number, limit: number) {
    const pool = Math.min(300, Math.max(limit * 6, 120));
    const rows = await this.products.aggregate([
      { $match: filter },
      { $lookup: { from: 'shops', localField: 'shop', foreignField: '_id', as: 'shopDoc' } },
      { $unwind: '$shopDoc' },
      { $match: { 'shopDoc.status': 'approved' } },
      { $lookup: { from: 'categories', localField: 'category', foreignField: '_id', as: 'catDoc' } },
      { $unwind: { path: '$catDoc', preserveNullAndEmptyArrays: true } },
      { $addFields: {
          score: { $add: [
            { $cond: [{ $gt: ['$pinRank', 0] }, { $subtract: [100000, { $multiply: ['$pinRank', 100] }] }, 0] },
            { $cond: ['$isFeatured', 500, 0] },
            { $cond: ['$shopDoc.isOfficial', 120, 0] },
            { $multiply: [{ $ln: { $add: ['$soldCount', 1] } }, 30] },
            { $multiply: ['$rating', 18] },
            { $multiply: [{ $ln: { $add: ['$reviewsCount', 1] } }, 10] },
            { $cond: [{ $gt: ['$compareAtPrice', '$price'] },
                { $multiply: [{ $divide: [{ $subtract: ['$compareAtPrice', '$price'] }, '$compareAtPrice'] }, 80] }, 0] },
            { $cond: [{ $gt: ['$stock', 0] }, 40, -200] },
            { $multiply: [{ $ifNull: ['$shopDoc.rating', 0] }, 8] },
            { $max: [0, { $subtract: [60, { $divide: [{ $subtract: [new Date(), '$createdAt'] }, 86400000] }] }] },
          ] },
      } },
      { $sort: { score: -1 } },
      { $limit: pool },
    ]);
    const total = await this.products.countDocuments(filter);
    // Vendor diversity pass
    const distinctShops = new Set(rows.map((r: any) => String(r.shop))).size;
    // At most 2 per shop on the first screen when there are enough shops;
    // with very few shops, spread the page evenly instead of leaving gaps.
    const cap = distinctShops >= 4 ? 2 : Math.max(2, Math.ceil(limit / Math.max(1, distinctShops)));
    const perShop = new Map<string, number>();
    const first: any[] = []; const rest: any[] = [];
    for (const r of rows) {
      const key = String(r.shop);
      const n = perShop.get(key) ?? 0;
      const pinned = (r.pinRank ?? 0) > 0;
      if (pinned || n < cap) { first.push(r); perShop.set(key, n + 1); } else rest.push(r);
    }
    const ranked = [...first, ...rest];
    const pageRows = ranked.slice((page - 1) * limit, page * limit);
    const items = pageRows.map((r: any) => {
      const { shopDoc, catDoc, score, ...rest2 } = r;
      return present({ ...rest2,
        shop: { id: String(shopDoc._id), name: shopDoc.name, slug: shopDoc.slug,
                logo: shopDoc.logo, status: shopDoc.status,
                isOfficial: !!shopDoc.isOfficial, rating: shopDoc.rating },
        category: catDoc ? { id: String(catDoc._id), name: catDoc.name, slug: catDoc.slug } : null,
      });
    });
    return { items, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  /** One fast call for landing page + app home sections. */
  async homeSections() {
    const [recommended, flashDeals, bestSelling, newArrivals, categories, shops] =
      await Promise.all([
        this.recommended({ status: 'active' }, 1, 12),
        this.listProducts({ sort: 'discount', limit: '8' }),
        this.listProducts({ sort: 'popular', limit: '8' }),
        this.listProducts({ sort: 'newest', limit: '8' }),
        this.listCategories(),
        this.listShops(),
      ]);
    const deals = flashDeals.items.filter((p: any) => p.compareAtPrice > p.price);
    return {
      recommended: recommended.items,
      flashDeals: deals.length ? deals : flashDeals.items,
      bestSelling: bestSelling.items,
      newArrivals: newArrivals.items,
      categories,
      topShops: [...shops].sort((a: any, b: any) =>
        (b.isOfficial ? 1 : 0) - (a.isOfficial ? 1 : 0) || b.rating - a.rating).slice(0, 8),
    };
  }

  async listCategories() { return presentMany(await this.categories.find({ isActive: true }).sort({ name: 1 }).lean()); }
  async listPlans() { return presentMany(await this.plans.find({ isActive: true }).sort({ priceMonthly: 1 }).lean()); }
  async listShops() {
    const shops = await this.shops.find({ status: 'approved' }).populate('plan', 'name slug').lean();
    const counts = await this.products.aggregate([{ $match: { status: 'active' } }, { $group: { _id: '$shop', n: { $sum: 1 } } }]);
    const map = new Map(counts.map((c: any) => [String(c._id), c.n]));
    return presentMany(shops).map((s: any) => ({ ...s, productCount: map.get(s.id) ?? 0 }));
  }
  async shop(slug: string) {
    const shop = Types.ObjectId.isValid(slug) ? await this.shops.findById(slug) : await this.shops.findOne({ slug });
    if (!shop || shop.status !== 'approved') throw new NotFoundException('Shop not found');
    await shop.populate('plan', 'name slug');
    const products = await this.products.find({ shop: shop._id, status: 'active' })
      .populate('category', 'name slug').populate('shop', 'name slug logo isOfficial').lean();
    return { ...present(shop), products: presentMany(products) };
  }

  async listReviews(productId: string) {
    return presentMany(await this.reviews.find({ product: new Types.ObjectId(productId) }).sort({ createdAt: -1 }).lean());
  }
  async addReview(user: AuthUser, productId: string, dto: ReviewDto) {
    const product = await this.products.findById(productId);
    if (!product) throw new NotFoundException('Product not found');
    try {
      await this.reviews.create({ product: product._id, customer: new Types.ObjectId(user.id), customerName: user.name, rating: dto.rating, comment: dto.comment ?? '' });
    } catch (e: any) {
      if (e?.code === 11000) throw new BadRequestException('You have already reviewed this product');
      throw e;
    }
    const agg = await this.reviews.aggregate([
      { $match: { product: product._id } },
      { $group: { _id: null, avg: { $avg: '$rating' }, n: { $sum: 1 } } },
    ]);
    product.rating = Math.round((agg[0]?.avg ?? 0) * 10) / 10;
    product.reviewsCount = agg[0]?.n ?? 0;
    await product.save();
    return { rating: product.rating, reviewsCount: product.reviewsCount };
  }
}

@Controller()
export class CatalogController {
  constructor(private catalog: CatalogService) {}
  @Get('products') products(@Query() q: Record<string, string>) { return this.catalog.listProducts(q); }
  @Get('products/:id') product(@Param('id') id: string) { return this.catalog.product(id); }
  @Get('products/:id/reviews') reviews(@Param('id') id: string) { return this.catalog.listReviews(id); }
  @UseGuards(JwtAuthGuard) @Post('products/:id/reviews')
  addReview(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: ReviewDto) {
    return this.catalog.addReview(u, id, dto);
  }
  @Get('home/sections') homeSections() { return this.catalog.homeSections(); }
  @Get('categories') categories() { return this.catalog.listCategories(); }
  @Get('plans') plans() { return this.catalog.listPlans(); }
  @Get('shops') shops() { return this.catalog.listShops(); }
  @Get('shops/:slug') shop(@Param('slug') slug: string) { return this.catalog.shop(slug); }
}
