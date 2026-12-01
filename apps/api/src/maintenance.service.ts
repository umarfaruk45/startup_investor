import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { BillingService } from './billing/billing.service';
import { DealsService } from './deals/deals.service';
import { DocumentsService } from './documents/documents.service';
import { IntroductionsService } from './introductions/introductions.service';
import { JobsService } from './jobs/jobs.service';
import { ReadinessService } from './readiness/readiness.service';

/** The daily job: housekeeping that keeps money, badges and data in order. */
@Injectable()
export class MaintenanceService implements OnModuleInit {
  private readonly logger = new Logger('Maintenance');

  constructor(
    private readonly jobs: JobsService,
    private readonly readiness: ReadinessService,
    private readonly documents: DocumentsService,
    private readonly intros: IntroductionsService,
    private readonly deals: DealsService,
    private readonly billing: BillingService,
  ) {}

  onModuleInit() {
    this.jobs.register('daily-maintenance', () => this.runDaily(new Date()).then(() => undefined));
  }

  async runDaily(now: Date) {
    const step = async <T>(name: string, fn: () => Promise<T>) => {
      try {
        return await fn();
      } catch (e) {
        this.logger.error(`ALERT: daily step ${name} failed: ${e instanceof Error ? e.message : e}`);
        return null;
      }
    };
    const result = {
      readiness: await step('readiness', () => this.readiness.daily(now)),
      documentsDeleted: await step('retention', () => this.documents.deleteExpired(now)),
      introsExpired: await step('expire-intros', () => this.intros.expireUnanswered(now)),
      startupsOutOfGoodStanding: await step('good-standing', () => this.deals.updateGoodStanding(now)),
      reconciliationIssues: await step('reconcile', async () => (await this.billing.reconcileDaily(now)).length),
      monthlyInvestorEmails: now.getUTCDate() === 1 ? await step('monthly-check', () => this.deals.monthlyInvestorCheck()) : 0,
    };
    this.logger.log(`daily maintenance: ${JSON.stringify(result)}`);
    return result;
  }
}
