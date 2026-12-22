import {
  CanActivate, createParamDecorator, ExecutionContext, ForbiddenException,
  Injectable, SetMetadata, UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { Role } from '../models/schemas';

export interface AuthUser { id: string; email: string; role: Role; name: string }

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {}

export const ROLES_KEY = 'roles';
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}
  canActivate(ctx: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!roles?.length) return true;
    const user = ctx.switchToHttp().getRequest().user as AuthUser | undefined;
    if (!user) throw new UnauthorizedException('Login required');
    if (!roles.includes(user.role)) throw new ForbiddenException('You do not have access to this resource');
    return true;
  }
}

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest().user;
});

/** Normalise a Mongoose document (or plain object) for API output: _id -> id, drop internals. */
export function present<T = any>(doc: any): T {
  if (!doc) return doc;
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  const walk = (v: any): any => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      if (v instanceof Date) return v.toISOString();
      if (v._bsontype === 'ObjectId' || (v.constructor && v.constructor.name === 'ObjectId')) return String(v);
      const out: any = {};
      for (const [k, val] of Object.entries(v)) {
        if (k === '__v' || k === 'passwordHash') continue;
        out[k === '_id' ? 'id' : k] = walk(val);
      }
      return out;
    }
    return v;
  };
  return walk(obj);
}
export const presentMany = (docs: any[]) => docs.map((d) => present(d));
