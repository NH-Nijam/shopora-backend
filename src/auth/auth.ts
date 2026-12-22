import {
  BadRequestException, Body, Controller, Get, Injectable, Post, ServiceUnavailableException, UnauthorizedException, UseGuards,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import { PassportStrategy } from '@nestjs/passport';
import * as bcrypt from 'bcryptjs';
import { OAuth2Client } from 'google-auth-library';
import { randomBytes } from 'crypto';
import { IsEmail, IsIn, IsOptional, IsString, MinLength } from 'class-validator';
import { Model } from 'mongoose';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { AuthUser, CurrentUser, JwtAuthGuard, present } from '../common/common';
import { User } from '../models/schemas';

export class RegisterDto {
  @IsString() @MinLength(2) name: string;
  @IsEmail() email: string;
  @IsString() @MinLength(8) password: string;
  @IsOptional() @IsIn(['customer', 'vendor']) role?: 'customer' | 'vendor';
  @IsOptional() @IsString() phone?: string;
}
export class LoginDto {
  @IsEmail() email: string;
  @IsString() @MinLength(1) password: string;
}
export class GoogleLoginDto {
  @IsString() @MinLength(10) idToken: string;
}
export class UpdateProfileDto {
  @IsOptional() @IsString() @MinLength(2) name?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() avatar?: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(@InjectModel(User.name) private users: Model<User>) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: process.env.JWT_SECRET || 'dev-only-secret-change-me',
    });
  }
  async validate(payload: any): Promise<AuthUser> {
    const user = await this.users.findById(payload.sub).lean();
    if (!user || !user.isActive) throw new UnauthorizedException('Account is not active');
    return { id: String(user._id), email: user.email, role: user.role, name: user.name };
  }
}

@Injectable()
export class AuthService {
  constructor(
    @InjectModel(User.name) private users: Model<User>,
    private jwt: JwtService,
  ) {}

  private async issue(user: User) {
    const accessToken = await this.jwt.signAsync({ sub: String(user._id), email: user.email, role: user.role });
    return { accessToken, user: present(user) };
  }

  async register(dto: RegisterDto) {
    const email = dto.email.toLowerCase().trim();
    if (await this.users.exists({ email })) throw new BadRequestException('An account with this email already exists');
    const user = await this.users.create({
      name: dto.name.trim(), email,
      passwordHash: await bcrypt.hash(dto.password, 10),
      role: dto.role ?? 'customer', phone: dto.phone ?? '',
    });
    return this.issue(user);
  }

  async login(dto: LoginDto) {
    const user = await this.users.findOne({ email: dto.email.toLowerCase().trim() });
    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid email or password');
    }
    if (!user.isActive) throw new UnauthorizedException('Account is disabled. Contact support.');
    return this.issue(user);
  }

  /** Verify a Google ID token (from the Flutter app's google_sign_in) and
   *  find-or-create the customer account, returning the normal JWT shape. */
  async googleLogin(dto: GoogleLoginDto) {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    if (!clientId) {
      throw new ServiceUnavailableException(
        'Google login is not configured on the server yet. Set GOOGLE_CLIENT_ID in apps/api/.env (Web OAuth client ID from Google Cloud Console).',
      );
    }
    let payload: any;
    try {
      const client = new OAuth2Client(clientId);
      const ticket = await client.verifyIdToken({ idToken: dto.idToken, audience: clientId });
      payload = ticket.getPayload();
    } catch {
      throw new UnauthorizedException('Invalid Google ID token');
    }
    if (!payload?.email || payload.email_verified === false) {
      throw new UnauthorizedException('Google account email is not verified');
    }
    const email = String(payload.email).toLowerCase().trim();
    let user = await this.users.findOne({ email });
    if (!user) {
      user = await this.users.create({
        name: payload.name?.trim() || email.split('@')[0],
        email,
        // Random unusable password: Google users sign in with Google.
        passwordHash: await bcrypt.hash(randomBytes(32).toString('hex'), 10),
        role: 'customer',
        avatar: payload.picture ?? '',
        googleId: payload.sub ?? '',
      });
    } else {
      if (!user.isActive) throw new UnauthorizedException('Account is disabled. Contact support.');
      let changed = false;
      if (!user.googleId && payload.sub) { user.googleId = payload.sub; changed = true; }
      if (!user.avatar && payload.picture) { user.avatar = payload.picture; changed = true; }
      if (changed) await user.save();
    }
    return this.issue(user);
  }

  async me(id: string) {
    const user = await this.users.findById(id);
    if (!user) throw new UnauthorizedException();
    return present(user);
  }

  async updateProfile(id: string, dto: UpdateProfileDto) {
    const user = await this.users.findByIdAndUpdate(id, { $set: dto }, { new: true });
    return present(user);
  }
}

@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}
  @Post('register') register(@Body() dto: RegisterDto) { return this.auth.register(dto); }
  @Post('login') login(@Body() dto: LoginDto) { return this.auth.login(dto); }
  @Post('google') google(@Body() dto: GoogleLoginDto) { return this.auth.googleLogin(dto); }
  @UseGuards(JwtAuthGuard) @Get('me') me(@CurrentUser() u: AuthUser) { return this.auth.me(u.id); }
  @UseGuards(JwtAuthGuard) @Post('profile') profile(@CurrentUser() u: AuthUser, @Body() dto: UpdateProfileDto) {
    return this.auth.updateProfile(u.id, dto);
  }
}
