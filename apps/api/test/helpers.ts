import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { getTableName, is, sql } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { createApp } from '../src/main';
import { loadConfig, AppConfig } from '../src/config';
import { signDevToken } from '../src/common/auth';
import { DB, Db, schema } from '../src/db/db.module';
import { runMigrations } from '../scripts/migrate';

export const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/sip_test';

export interface TestCtx {
  app: INestApplication;
  db: Db;
  config: AppConfig;
  http: () => ReturnType<typeof request>;
}

export async function setup(): Promise<TestCtx> {
  await runMigrations(TEST_DB);
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: TEST_DB,
    JOBS_MODE: 'inline',
    STORAGE_DIR: `/tmp/sip-test-storage-${process.pid}`,
  } as NodeJS.ProcessEnv);
  const app = await createApp(config);
  await app.init();
  const db = app.get<Db>(DB);
  return { app, db, config, http: () => request(app.getHttpServer()) };
}

/** TRUNCATE does not fire the row-level append-only triggers, so tests can reset everything. */
export async function reset(db: Db) {
  const tables = Object.values(schema)
    .filter((t) => is(t, PgTable))
    .map((t) => getTableName(t as PgTable));
  await db.execute(sql.raw(`TRUNCATE ${tables.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`));
}

let n = 0;
export async function makeUser(ctx: TestCtx, roles: string[], opts: { verified?: boolean } = {}) {
  n++;
  const email = `${roles[0] ?? 'user'}${n}@test.dev`;
  const [u] = await ctx.db
    .insert(schema.users)
    .values({
      authSubject: `test|${email}`,
      email,
      name: `User ${n}`,
      roles,
      verificationStatus: opts.verified === false ? 'unverified' : 'verified',
    })
    .returning();
  const token = await signDevToken(ctx.config, u!);
  const noMfa = await signDevToken(ctx.config, u!, false);
  return { ...u!, token, noMfa, auth: { Authorization: `Bearer ${token}` } };
}

export async function makeStartup(ctx: TestCtx, over: Partial<typeof schema.startups.$inferInsert> = {}, ownerOpts: { verified?: boolean } = {}) {
  const owner = await makeUser(ctx, ['startup_owner'], ownerOpts);
  const [s] = await ctx.db
    .insert(schema.startups)
    .values({
      ownerUserId: owner.id,
      name: `Startup ${owner.id.slice(0, 4)}`,
      country: 'NG',
      sectors: ['fintech'],
      stage: 'pre_seed',
      raiseAmountUsd: 300_000,
      description: 'Payments for retailers',
      ...over,
    })
    .returning();
  return { owner, startup: s! };
}

export async function makeInvestor(ctx: TestCtx, over: Partial<typeof schema.investors.$inferInsert> = {}) {
  const user = await makeUser(ctx, ['investor']);
  const [inv] = await ctx.db
    .insert(schema.investors)
    .values({
      userId: user.id,
      displayName: `Investor ${user.id.slice(0, 4)}`,
      sectors: ['fintech'],
      regions: ['WEST_AFRICA'],
      stages: ['pre_seed', 'seed'],
      ticketMinUsd: 25_000,
      ticketMaxUsd: 100_000,
      ...over,
    })
    .returning();
  return { user, investor: inv! };
}

export const pdf = (text = 'hello') => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`);
