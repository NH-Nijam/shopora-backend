import {
  Body, Controller, Get, Injectable, Put, UseGuards,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import {
  IsBoolean, IsOptional, IsString, MaxLength,
} from 'class-validator';
import { Model } from 'mongoose';
import { JwtAuthGuard, present, Roles, RolesGuard } from '../common/common';
import { SiteSettings } from '../models/schemas';

export const DEFAULT_SETTINGS = {
  key: 'site',
  siteName: 'Shopora',
  tagline: 'Multi-Vendor Marketplace',
  logoUrl: '',
  faviconUrl: '',
  primaryColor: '#047857',
  metaTitle: 'Shopora — Multi-Vendor Marketplace | Shop from Trusted Sellers',
  metaDescription:
    'Shop electronics, fashion, home essentials and more from independent verified sellers and Shopora Official — one cart, buyer protection, cash on delivery and fast nationwide delivery.',
  metaKeywords:
    'online shopping, multi-vendor marketplace, ecommerce, electronics, fashion, cash on delivery',
  ogImageUrl:
    'https://images.unsplash.com/photo-1441986300917-64674bd600d8?w=1200&q=80&auto=format&fit=crop',
  twitterHandle: '',
  siteUrl: '',
  googleVerification: '',
  ga4Id: '',
  facebookPixelId: '',
  allowIndexing: true,
  sitemapEnabled: true,
};

export class UpdateSettingsDto {
  @IsOptional() @IsString() @MaxLength(80) siteName?: string;
  @IsOptional() @IsString() @MaxLength(160) tagline?: string;
  @IsOptional() @IsString() @MaxLength(500) logoUrl?: string;
  @IsOptional() @IsString() @MaxLength(500) faviconUrl?: string;
  @IsOptional() @IsString() @MaxLength(20) primaryColor?: string;
  @IsOptional() @IsString() @MaxLength(160) metaTitle?: string;
  @IsOptional() @IsString() @MaxLength(320) metaDescription?: string;
  @IsOptional() @IsString() @MaxLength(500) metaKeywords?: string;
  @IsOptional() @IsString() @MaxLength(500) ogImageUrl?: string;
  @IsOptional() @IsString() @MaxLength(80) twitterHandle?: string;
  @IsOptional() @IsString() @MaxLength(300) siteUrl?: string;
  @IsOptional() @IsString() @MaxLength(200) googleVerification?: string;
  @IsOptional() @IsString() @MaxLength(40) ga4Id?: string;
  @IsOptional() @IsString() @MaxLength(40) facebookPixelId?: string;
  @IsOptional() @IsBoolean() allowIndexing?: boolean;
  @IsOptional() @IsBoolean() sitemapEnabled?: boolean;
}

@Injectable()
export class SettingsService {
  constructor(
    @InjectModel(SiteSettings.name) private settings: Model<SiteSettings>,
  ) {}

  async get() {
    let doc = await this.settings.findOne({ key: 'site' });
    if (!doc) doc = await this.settings.create(DEFAULT_SETTINGS);
    return present(doc);
  }

  async update(dto: UpdateSettingsDto) {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(dto)) {
      if (v !== undefined) clean[k] = typeof v === 'string' ? v.trim() : v;
    }
    if (typeof clean.siteUrl === 'string') {
      clean.siteUrl = (clean.siteUrl as string).replace(/\/$/, '');
    }
    const onInsert: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
      if (!(k in clean)) onInsert[k] = v;
    }
    const doc = await this.settings.findOneAndUpdate(
      { key: 'site' },
      { $set: clean, $setOnInsert: onInsert },
      { new: true, upsert: true },
    );
    return present(doc);
  }
}

@Controller('settings')
export class SettingsController {
  constructor(private settings: SettingsService) {}
  /** Public: website + app read branding/SEO from here. */
  @Get() get() { return this.settings.get(); }
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
@Controller('admin/settings')
export class AdminSettingsController {
  constructor(private settings: SettingsService) {}
  @Get() get() { return this.settings.get(); }
  @Put() update(@Body() dto: UpdateSettingsDto) { return this.settings.update(dto); }
}
