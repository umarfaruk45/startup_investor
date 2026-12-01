import { z } from 'zod/v4';

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().default(4000),
    DATABASE_URL: z.string().default('postgres://postgres:postgres@localhost:5432/sip'),
    REDIS_URL: z.string().default('redis://localhost:6379'),
    /** inline: run jobs in-process right away (tests, small dev setups). queue: BullMQ + worker. */
    JOBS_MODE: z.enum(['inline', 'queue']).default('inline'),
    API_URL: z.string().default('http://localhost:4000'),
    WEB_URL: z.string().default('http://localhost:3000'),

    /** dev: HS256 tokens from POST /dev/login. oidc: tokens from the managed auth provider, checked with its JWKS (ADR-011). */
    AUTH_MODE: z.enum(['dev', 'oidc']).default('dev'),
    DEV_JWT_SECRET: z.string().min(32).default('dev-only-secret-change-me-0123456789abcdef'),
    OIDC_ISSUER: z.string().optional(),
    OIDC_AUDIENCE: z.string().optional(),
    OIDC_JWKS_URL: z.string().optional(),

    /** Signs one-click links and file URLs. Must be set in production. */
    LINK_SIGNING_SECRET: z.string().min(32).default('dev-only-link-secret-0123456789abcdef'),

    PAYMENTS_MODE: z.enum(['dev', 'paystack']).default('dev'),
    PAYSTACK_SECRET_KEY: z.string().default(''),
    READINESS_PRICE_NGN_KOBO: z.coerce.number().int().positive().default(7_500_000), // ₦75,000 placeholder (D-16 open)
    SUCCESS_FEE_BPS: z.coerce.number().int().default(200),

    /** fake: deterministic local stand-in. anthropic: Claude via the AI gateway. */
    AI_PROVIDER: z.enum(['fake', 'anthropic']).default('fake'),
    AI_MODEL: z.string().default('claude-opus-5-5'),
    EMBEDDING_PROVIDER: z.enum(['fake', 'voyage']).default('fake'),
    EMBEDDING_MODEL: z.string().default('voyage-3.5'),
    EMBEDDING_VERSION: z.string().default('fake-v1'),

    EMAIL_PROVIDER: z.enum(['log', 'postmark']).default('log'),
    EMAIL_FROM: z.string().default('Matches <matches@mail.example.com>'),
    POSTMARK_SERVER_TOKEN: z.string().default(''),

    STORAGE_DIR: z.string().default('./storage'),
    VIRUS_SCANNER: z.enum(['dev', 'clamav']).default('dev'),
    CLAMAV_HOST: z.string().default('localhost'),
    CLAMAV_PORT: z.coerce.number().default(3310),
    CORS_ORIGINS: z.string().default('http://localhost:3000'),
    DEV_SEED_ENABLED: bool.default(true),
  })
  .superRefine((c, ctx) => {
    if (c.NODE_ENV !== 'production') return;
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
    if (c.AUTH_MODE === 'dev') fail('AUTH_MODE=dev is not allowed in production');
    if (c.LINK_SIGNING_SECRET.startsWith('dev-only')) fail('set LINK_SIGNING_SECRET in production');
    if (c.PAYMENTS_MODE === 'dev') fail('PAYMENTS_MODE=dev is not allowed in production');
    if (c.AI_PROVIDER === 'fake' || c.EMBEDDING_PROVIDER === 'fake') fail('fake AI providers are not allowed in production');
    if (c.VIRUS_SCANNER === 'dev') fail('VIRUS_SCANNER=dev is not allowed in production');
    if (c.DEV_SEED_ENABLED) fail('DEV_SEED_ENABLED must be false in production');
  });

export type AppConfig = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return schema.parse(env);
}

export const CONFIG = Symbol('CONFIG');
