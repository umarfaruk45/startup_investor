import { DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { AppConfig, CONFIG } from './config';
import { AiGateway } from './ai/ai.gateway';
import { BillingService } from './billing/billing.service';
import { AuthGuard } from './common/auth';
import { DomainErrorFilter } from './common/http';
import { RecordsService } from './common/records.service';
import { DbModule } from './db/db.module';
import { DealsService } from './deals/deals.service';
import { DocumentsService } from './documents/documents.service';
import { FileUrlSigner, StorageService, VirusScanner } from './documents/files';
import { AdminController, ConsentsController, OrganisationsController } from './http/admin.controllers';
import {
  DevController,
  HealthController,
  InvestorsController,
  IntroductionsController,
  IntroLinksController,
  MeController,
  StartupsController,
} from './http/core.controllers';
import {
  DealsController,
  DevPaymentsController,
  DocumentsController,
  FilesController,
  InvoicesController,
  ReadinessController,
  WebhooksController,
} from './http/money.controllers';
import { VerificationService } from './identity/verification.service';
import { IntroductionsService } from './introductions/introductions.service';
import { JobsService } from './jobs/jobs.service';
import { MaintenanceService } from './maintenance.service';
import { MatchingService } from './matching/matching.service';
import { EmailService } from './notifications/email.service';
import { OrganisationsService } from './organisations/organisations.service';
import { AccessService } from './profiles/access.service';
import { ProfilesService } from './profiles/profiles.service';
import { ReadinessService } from './readiness/readiness.service';
import { ReportsService } from './reports/reports.service';

/**
 * One deployable app split into folders by domain (ADR-002): identity,
 * profiles, matching, introductions, readiness, deals, billing, organisations,
 * documents, notifications, events (common/records), admin. Modules call each
 * other's services, never each other's tables directly.
 */
@Module({})
export class AppModule {
  static forRoot(config: AppConfig): DynamicModule {
    const devOnly = config.AUTH_MODE === 'dev' ? [DevController, DevPaymentsController] : [];
    return {
      module: AppModule,
      global: true,
      imports: [DbModule],
      controllers: [
        HealthController,
        MeController,
        StartupsController,
        InvestorsController,
        IntroductionsController,
        IntroLinksController,
        DocumentsController,
        FilesController,
        ReadinessController,
        DealsController,
        InvoicesController,
        WebhooksController,
        AdminController,
        OrganisationsController,
        ConsentsController,
        ...devOnly,
      ],
      providers: [
        { provide: CONFIG, useValue: config },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_FILTER, useClass: DomainErrorFilter },
        JobsService,
        RecordsService,
        AiGateway,
        EmailService,
        AccessService,
        ProfilesService,
        VerificationService,
        StorageService,
        VirusScanner,
        FileUrlSigner,
        DocumentsService,
        IntroductionsService,
        MatchingService,
        BillingService,
        ReadinessService,
        DealsService,
        OrganisationsService,
        ReportsService,
        MaintenanceService,
      ],
      exports: [CONFIG],
    };
  }
}
