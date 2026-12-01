import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { eq } from 'drizzle-orm';
import { createRemoteJWKSet, jwtVerify, JWTPayload, SignJWT } from 'jose';
import { can, Permission, requiresTwoFactor, Role, ROLES } from '@sip/domain';
import { AppConfig, CONFIG } from '../config';
import { DB, Db, schema } from '../db/db.module';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  roles: Role[];
  verificationStatus: string;
  mfa: boolean;
}

const IS_PUBLIC = 'isPublic';
const PERMISSIONS = 'permissions';

/** No login needed (webhooks, one-click links, health). */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** The caller needs at least one of these permissions (ADR-011: checked on the backend for every request). */
export const RequirePermission = (...permissions: Permission[]) => SetMetadata(PERMISSIONS, permissions);

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest().user;
});

/** Token check, user lookup, 2FA and permissions in one guard, applied to every route. */
@Injectable()
export class AuthGuard implements CanActivate {
  private jwks?: ReturnType<typeof createRemoteJWKSet>;

  constructor(
    private readonly reflector: Reflector,
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(DB) private readonly db: Db,
  ) {
    if (config.AUTH_MODE === 'oidc' && config.OIDC_JWKS_URL) this.jwks = createRemoteJWKSet(new URL(config.OIDC_JWKS_URL));
  }

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = ctx.switchToHttp().getRequest();
    const header: string | undefined = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException('missing bearer token');
    const claims = await this.verify(header.slice(7));

    const sub = claims.sub!;
    let [row] = await this.db.select().from(schema.users).where(eq(schema.users.authSubject, sub));
    if (!row) {
      // First login through the managed provider: create the account with no roles.
      const email = String(claims.email ?? '');
      if (!email) throw new UnauthorizedException('token has no email claim');
      [row] = await this.db
        .insert(schema.users)
        .values({ authSubject: sub, email, name: String(claims.name ?? email) })
        .returning();
    }
    const amr = Array.isArray(claims.amr) ? (claims.amr as string[]) : [];
    const user: AuthUser = {
      id: row!.id,
      email: row!.email,
      name: row!.name,
      roles: row!.roles.filter((r): r is Role => (ROLES as readonly string[]).includes(r)),
      verificationStatus: row!.verificationStatus,
      mfa: amr.some((m) => ['mfa', 'otp', 'totp', 'hwk', 'swk'].includes(m)),
    };
    req.user = user;

    if (requiresTwoFactor(user.roles) && !user.mfa) {
      throw new ForbiddenException({ code: 'two_factor_required', message: 'Two-factor authentication is required for this account' });
    }
    const needed = this.reflector.getAllAndOverride<Permission[] | undefined>(PERMISSIONS, targets);
    if (needed && !needed.some((p) => can(user.roles, p))) {
      throw new ForbiddenException({ code: 'forbidden', message: `requires ${needed.join(' or ')}` });
    }
    return true;
  }

  private async verify(token: string): Promise<JWTPayload> {
    try {
      if (this.config.AUTH_MODE === 'dev') {
        const { payload } = await jwtVerify(token, new TextEncoder().encode(this.config.DEV_JWT_SECRET), { issuer: 'sip-dev' });
        return payload;
      }
      if (!this.jwks) throw new Error('OIDC_JWKS_URL is not set');
      const { payload } = await jwtVerify(token, this.jwks, {
        issuer: this.config.OIDC_ISSUER,
        audience: this.config.OIDC_AUDIENCE,
      });
      return payload;
    } catch {
      throw new UnauthorizedException('invalid token');
    }
  }
}

/** Dev-only token, shaped like a managed provider's token (sub, email, amr). */
export async function signDevToken(config: AppConfig, user: { authSubject: string; email: string; name: string }, mfa = true) {
  return new SignJWT({ email: user.email, name: user.name, amr: mfa ? ['pwd', 'mfa'] : ['pwd'] })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.authSubject)
    .setIssuer('sip-dev')
    .setIssuedAt()
    .setExpirationTime('12h')
    .sign(new TextEncoder().encode(config.DEV_JWT_SECRET));
}
