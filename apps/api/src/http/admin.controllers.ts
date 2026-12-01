import { Body, Controller, Get, Inject, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { desc } from 'drizzle-orm';
import { z } from 'zod/v4';
import { AuthUser, CurrentUser, RequirePermission } from '../common/auth';
import { validate } from '../common/http';
import { DB, Db, schema } from '../db/db.module';
import { BillingService } from '../billing/billing.service';
import { VerificationService } from '../identity/verification.service';
import { MaintenanceService } from '../maintenance.service';
import { MatchingService } from '../matching/matching.service';
import { OrganisationsService } from '../organisations/organisations.service';
import { ProfilesService } from '../profiles/profiles.service';
import { ReportsService } from '../reports/reports.service';

@Controller('admin')
export class AdminController {
  constructor(
    private readonly verification: VerificationService,
    private readonly matching: MatchingService,
    private readonly reports: ReportsService,
    private readonly profiles: ProfilesService,
    private readonly maintenance: MaintenanceService,
    private readonly orgs: OrganisationsService,
    private readonly billing: BillingService,
    @Inject(DB) private readonly db: Db,
  ) {}

  @Get('verifications')
  @RequirePermission('verification.manage')
  pending() {
    return this.verification.pending();
  }

  @Post('verifications/:userId')
  @RequirePermission('verification.manage')
  decide(@CurrentUser() user: AuthUser, @Param('userId', ParseUUIDPipe) userId: string, @Body() body: unknown) {
    const b = validate(
      z.object({ result: z.enum(['verified', 'failed']), reference: z.string().min(3).max(200), allowRetry: z.boolean().optional() }),
      body,
    );
    return this.verification.decide(user, userId, b.result, b.reference, b.allowRetry);
  }

  /** Run this week's matching now (it also runs every Monday). Safe to repeat. */
  @Post('matching/run-weekly')
  @RequirePermission('match.run')
  runWeekly() {
    return this.matching.runWeekly(new Date());
  }

  @Post('matching/reembed')
  @RequirePermission('match.run')
  reembed() {
    return this.profiles.reembedOutdated();
  }

  @Post('maintenance/run')
  @RequirePermission('match.run')
  runMaintenance() {
    return this.maintenance.runDaily(new Date());
  }

  /** North Star metric (D-02) and the D-03 go/no-go test. */
  @Get('reports/weekly')
  @RequirePermission('reports.view')
  weekly(@Query('weeks') weeks?: string) {
    return this.reports.weekly(Math.min(52, Math.max(1, Number(weeks) || 8)));
  }

  @Get('audit-log')
  @RequirePermission('audit.view')
  audit() {
    return this.db.select().from(schema.auditLog).orderBy(desc(schema.auditLog.id)).limit(200);
  }

  @Get('reconciliation-issues')
  @RequirePermission('billing.reconcile')
  issues() {
    return this.billing.openReconciliationIssues();
  }

  @Post('reviewers')
  @RequirePermission('reviewer.manage')
  async addReviewer(@Body() body: unknown) {
    const { userId, conflicts } = validate(
      z.object({ userId: z.uuid(), conflicts: z.array(z.object({ startupId: z.uuid(), reason: z.string().min(3) })).default([]) }),
      body,
    );
    await this.db.insert(schema.reviewers).values({ userId }).onConflictDoNothing();
    for (const c of conflicts) {
      await this.db.insert(schema.reviewerConflicts).values({ reviewerUserId: userId, startupId: c.startupId, reason: c.reason }).onConflictDoNothing();
    }
    return { userId, conflicts: conflicts.length };
  }

  @Post('organisations')
  @RequirePermission('verification.manage')
  createOrg(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { name } = validate(z.object({ name: z.string().min(2).max(120) }), body);
    return this.orgs.create(user, name);
  }

  @Post('organisations/:id/members')
  @RequirePermission('verification.manage')
  addMember(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { email, role } = validate(z.object({ email: z.string().email(), role: z.enum(['accelerator_admin', 'accelerator_member']) }), body);
    return this.orgs.addMember(user, id, email, role);
  }
}

@Controller('organisations')
export class OrganisationsController {
  constructor(private readonly orgs: OrganisationsService) {}

  @Get('mine')
  @RequirePermission('org.view_cohort')
  mine(@CurrentUser() user: AuthUser) {
    return this.orgs.mine(user);
  }

  @Get(':id/cohorts')
  @RequirePermission('org.view_cohort')
  cohorts(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orgs.cohorts(user, id);
  }

  @Post(':id/cohorts')
  @RequirePermission('org.manage')
  createCohort(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { name, programmeYear } = validate(z.object({ name: z.string().min(2).max(120), programmeYear: z.number().int().min(2024).max(2100) }), body);
    return this.orgs.createCohort(user, id, name, programmeYear);
  }

  @Post('cohorts/:cohortId/startups')
  @RequirePermission('org.manage')
  addStartup(@CurrentUser() user: AuthUser, @Param('cohortId', ParseUUIDPipe) cohortId: string, @Body() body: unknown) {
    const { startupId } = validate(z.object({ startupId: z.uuid() }), body);
    return this.orgs.addStartupToCohort(user, cohortId, startupId);
  }

  @Get('cohorts/:cohortId/dashboard')
  @RequirePermission('org.view_cohort')
  dashboard(@CurrentUser() user: AuthUser, @Param('cohortId', ParseUUIDPipe) cohortId: string) {
    return this.orgs.dashboard(user, cohortId);
  }
}

@Controller('consents')
export class ConsentsController {
  constructor(private readonly orgs: OrganisationsService) {}

  @Get(':startupId')
  list(@CurrentUser() user: AuthUser, @Param('startupId', ParseUUIDPipe) startupId: string) {
    return this.orgs.consentsForStartup(user, startupId);
  }

  @Post(':startupId')
  @RequirePermission('startup.consent')
  set(@CurrentUser() user: AuthUser, @Param('startupId', ParseUUIDPipe) startupId: string, @Body() body: unknown) {
    const { organisationId, granted } = validate(z.object({ organisationId: z.uuid(), granted: z.boolean() }), body);
    return this.orgs.setConsent(user, startupId, organisationId, granted);
  }
}
