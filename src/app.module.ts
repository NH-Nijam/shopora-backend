import { Controller, Get, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';
import { PassportModule } from '@nestjs/passport';
import { AdminController, AdminService } from './admin/admin';
import { AuthController, AuthService, JwtStrategy } from './auth/auth';
import { CatalogController, CatalogService } from './catalog/catalog';
import { CommerceController, CommerceService } from './commerce/commerce';
import { RolesGuard } from './common/common';
import { ALL_SCHEMAS } from './models/schemas';
import { VendorController, VendorService } from './vendor/vendor';
import { AdminSettingsController, SettingsController, SettingsService } from './settings/settings';

@Controller()
class HealthController {
  @Get('health') health() {
    return { status: 'ok', service: 'shopora-api', time: new Date().toISOString() };
  }
}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    MongooseModule.forRoot(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/shopora'),
    MongooseModule.forFeature(ALL_SCHEMAS),
    PassportModule,
    JwtModule.register({
      secret: process.env.JWT_SECRET || 'dev-only-secret-change-me',
      signOptions: { expiresIn: (process.env.JWT_EXPIRES_IN || '7d') as any },
    }),
  ],
  controllers: [HealthController, AuthController, CatalogController, CommerceController, VendorController, AdminController, SettingsController, AdminSettingsController],
  providers: [AuthService, JwtStrategy, CatalogService, CommerceService, VendorService, AdminService, SettingsService, RolesGuard],
})
export class AppModule {}
