/**
 * Development seed: one user per role, a few startups and investors, an
 * accelerator with a cohort. Log in from the web app's dev login page.
 * Refuses to run when DEV_SEED_ENABLED is false (production).
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { eq } from 'drizzle-orm';
import { Pool } from 'pg';
import * as schema from '../src/db/schema';

const url = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/sip';

const people = [
  { email: 'admin@example.com', name: 'Ada Admin', roles: ['admin'] },
  { email: 'finance@example.com', name: 'Femi Finance', roles: ['finance'] },
  { email: 'reviewer@example.com', name: 'Rita Reviewer', roles: ['reviewer'] },
  { email: 'amaka@example.com', name: 'Amaka Founder', roles: ['startup_owner'] },
  { email: 'tunde@example.com', name: 'Tunde Founder', roles: ['startup_owner'] },
  { email: 'wanjiru@example.com', name: 'Wanjiru Founder', roles: ['startup_owner'] },
  { email: 'david@example.com', name: 'David Angel', roles: ['investor'] },
  { email: 'ngozi@example.com', name: 'Ngozi Angel', roles: ['investor'] },
  { email: 'hub@example.com', name: 'Hassan Hub', roles: ['accelerator_admin'] },
];

async function main() {
  if (process.env.DEV_SEED_ENABLED === 'false' || process.env.NODE_ENV === 'production') {
    throw new Error('seeding is disabled in this environment');
  }
  const pool = new Pool({ connectionString: url });
  const db = drizzle(pool, { schema });
  const ids: Record<string, string> = {};
  for (const p of people) {
    const [u] = await db
      .insert(schema.users)
      .values({ ...p, authSubject: `dev|${p.email}`, verificationStatus: 'verified', verifiedAt: new Date() })
      .onConflictDoUpdate({ target: schema.users.email, set: { roles: p.roles } })
      .returning();
    ids[p.email] = u!.id;
  }
  await db.insert(schema.reviewers).values({ userId: ids['reviewer@example.com']! }).onConflictDoNothing();

  const startups = [
    { owner: 'amaka@example.com', name: 'PayLite', country: 'NG', sectors: ['fintech'], stage: 'pre_seed', raiseAmountUsd: 300_000, description: 'Payments and working-capital loans for informal retailers in Lagos markets.', tractionSummary: '4,000 merchants, ₦120m monthly volume, 18% month-on-month growth.' },
    { owner: 'tunde@example.com', name: 'ClinicOS', country: 'NG', sectors: ['health_tech'], stage: 'seed', raiseAmountUsd: 1_200_000, description: 'Practice management and claims software for private clinics.', tractionSummary: '85 paying clinics in Lagos and Abuja.' },
    { owner: 'wanjiru@example.com', name: 'FarmLink', country: 'KE', sectors: ['agritech'], stage: 'pre_seed', raiseAmountUsd: 250_000, description: 'Connects smallholder farmers to buyers with mobile-money payments.', tractionSummary: '1,200 farmers onboarded.' },
  ];
  for (const s of startups) {
    const existing = await db.select().from(schema.startups).where(eq(schema.startups.ownerUserId, ids[s.owner]!));
    if (!existing.length) {
      const { owner, ...rest } = s;
      await db.insert(schema.startups).values({ ...rest, ownerUserId: ids[owner]! });
    }
  }

  const investors = [
    { email: 'david@example.com', displayName: 'David Okafor', sectors: ['fintech', 'health_tech'], regions: ['WEST_AFRICA'], stages: ['pre_seed', 'seed'], ticketMinUsd: 25_000, ticketMaxUsd: 100_000, thesis: 'Fintech and health tech infrastructure for Nigerian SMEs and clinics.' },
    { email: 'ngozi@example.com', displayName: 'Ngozi Eze', sectors: ['fintech', 'agritech'], regions: ['AFRICA'], stages: ['seed', 'series_a'], ticketMinUsd: 50_000, ticketMaxUsd: 250_000, thesis: 'Payments, lending and agricultural supply chains across Africa.' },
  ];
  for (const i of investors) {
    const { email, ...rest } = i;
    await db.insert(schema.investors).values({ ...rest, userId: ids[email]! }).onConflictDoNothing();
  }

  let [org] = await db.select().from(schema.organisations).where(eq(schema.organisations.name, 'Lagos Launch Hub'));
  if (!org) {
    [org] = await db.insert(schema.organisations).values({ name: 'Lagos Launch Hub' }).returning();
    await db.insert(schema.organisationMembers).values({ organisationId: org!.id, userId: ids['hub@example.com']! });
    const [cohort] = await db.insert(schema.cohorts).values({ organisationId: org!.id, name: 'Cohort 7', programmeYear: 2026 }).returning();
    const all = await db.select({ id: schema.startups.id }).from(schema.startups);
    for (const s of all) await db.insert(schema.cohortMemberships).values({ cohortId: cohort!.id, startupId: s.id });
  }

  console.log('seeded. Users:', people.map((p) => `${p.email} (${p.roles[0]})`).join(', '));
  console.log('Embeddings are created when profiles are edited, or run POST /admin/matching/reembed.');
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
