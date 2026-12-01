import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  RawBodyRequest,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { z } from 'zod/v4';
import { DEAL_STATUSES } from '@sip/domain';
import { AppConfig, CONFIG } from '../config';
import { AuthUser, CurrentUser, Public, RequirePermission } from '../common/auth';
import { validate } from '../common/http';
import { DB, Db, schema } from '../db/db.module';
import { BillingService } from '../billing/billing.service';
import { DealsService } from '../deals/deals.service';
import { DocumentsService, DOCUMENT_TYPES } from '../documents/documents.service';
import { MAX_UPLOAD_BYTES } from '../documents/files';
import { ReadinessService } from '../readiness/readiness.service';

@Controller('documents')
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } }))
  upload(@CurrentUser() user: AuthUser, @Body() body: unknown, @UploadedFile() file: { originalname: string; mimetype: string; size: number; buffer: Buffer } | undefined) {
    const input = validate(
      z.object({
        startupId: z.uuid(),
        type: z.enum(DOCUMENT_TYPES),
        readinessCheckId: z.uuid().optional(),
        allowDownload: z.enum(['true', 'false']).optional().transform((v) => v === 'true'),
      }),
      body,
    );
    return this.documents.upload(user, input, file);
  }

  @Get('startup/:startupId')
  list(@CurrentUser() user: AuthUser, @Param('startupId', ParseUUIDPipe) startupId: string) {
    return this.documents.listForStartup(user, startupId);
  }

  @Post(':id/view-url')
  viewUrl(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.documents.viewUrl(user, id);
  }
}

/** Serves signed, short-lived file links (ADR-007). No login: the signature is the permission. */
@Controller('files')
export class FilesController {
  constructor(private readonly documents: DocumentsService) {}

  @Public()
  @Get(':token')
  async open(@Param('token') token: string, @Res() res: Response) {
    const { doc, data } = await this.documents.openSigned(token);
    res.setHeader('content-type', doc.mimeType);
    res.setHeader('cache-control', 'private, no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('content-disposition', `${doc.allowDownload ? 'attachment' : 'inline'}; filename="${doc.filename.replace(/"/g, '')}"`);
    res.send(data);
  }
}

@Controller('readiness-checks')
export class ReadinessController {
  constructor(private readonly readiness: ReadinessService) {}

  @Post()
  @RequirePermission('readiness.purchase')
  purchase(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { startupId, aiConsent } = validate(z.object({ startupId: z.uuid(), aiConsent: z.boolean() }), body);
    return this.readiness.purchase(user, startupId, aiConsent);
  }

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.readiness.list(user);
  }

  @Get(':id')
  async get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.readiness.present(user, await this.readiness.getForUser(user, id));
  }

  @Post(':id/start-review')
  @RequirePermission('readiness.set_result')
  start(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.readiness.startReview(user, id);
  }

  @Post(':id/result')
  @RequirePermission('readiness.set_result')
  result(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = validate(
      z.object({ scores: z.record(z.string(), z.number().int()), report: z.string().min(20).max(20_000), keepDocuments: z.boolean().optional() }),
      body,
    );
    return this.readiness.setResult(user, id, input);
  }

  @Post(':id/recheck')
  @RequirePermission('readiness.purchase')
  recheck(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.readiness.requestRecheck(user, id);
  }

  @Post(':id/submit-recheck')
  @RequirePermission('readiness.upload')
  submitRecheck(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.readiness.submitRecheck(user, id);
  }

  @Post(':id/cancel')
  cancel(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.readiness.cancel(user, id);
  }

  @Post(':id/withdraw-ai-consent')
  @RequirePermission('readiness.purchase')
  withdraw(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.readiness.withdrawAiConsent(user, id);
  }
}

@Controller('deals')
export class DealsController {
  constructor(private readonly deals: DealsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.deals.list(user);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.deals.get(user, id);
  }

  @Post()
  @RequirePermission('deal.report')
  report(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.deals.reportByFounder(user, body);
  }

  @Post('investor-report')
  @RequirePermission('deal.confirm_as_investor')
  investorReport(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.deals.reportByInvestor(user, body);
  }

  @Post(':id/founder-confirm')
  @RequirePermission('deal.report')
  founderConfirm(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.deals.founderConfirm(user, id, body);
  }

  @Post(':id/confirm')
  @RequirePermission('deal.confirm_as_investor')
  confirm(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.deals.investorConfirm(user, id, body);
  }

  @Post(':id/dispute')
  dispute(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { note } = validate(z.object({ note: z.string().min(5).max(1000) }), body);
    return this.deals.dispute(user, id, note);
  }

  @Post(':id/resolve')
  @RequirePermission('deal.resolve_dispute')
  resolve(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { to, note } = validate(z.object({ to: z.enum(DEAL_STATUSES), note: z.string().min(5).max(1000) }), body);
    return this.deals.resolve(user, id, to, note);
  }

  @Post(':id/invoice')
  @RequirePermission('invoice.issue')
  invoice(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.deals.invoice(user, id);
  }
}

@Controller('invoices')
export class InvoicesController {
  constructor(
    private readonly deals: DealsService,
    private readonly billing: BillingService,
    @Inject(DB) private readonly db: Db,
  ) {}

  @Get()
  @RequirePermission('invoice.view')
  async list(@CurrentUser() user: AuthUser) {
    if (user.roles.some((r) => r === 'finance' || r === 'admin')) return this.billing.listInvoices();
    // Accelerator admins see their own organisations' invoices only.
    const orgs = await this.db.select().from(schema.organisationMembers).where(eq(schema.organisationMembers.userId, user.id));
    return this.billing.listInvoices({ organisationIds: orgs.map((o) => o.organisationId) });
  }

  @Post('accelerator')
  @RequirePermission('invoice.issue')
  accelerator(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const input = validate(
      z.object({
        organisationId: z.uuid(),
        cohortId: z.uuid(),
        amountMinor: z.number().int().positive(),
        currency: z.enum(['NGN', 'USD']),
        description: z.string().min(3).max(200),
      }),
      body,
    );
    return this.billing.createAcceleratorInvoice(user, input);
  }

  @Post(':id/mark-paid')
  @RequirePermission('invoice.mark_paid')
  paid(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { bankReference } = validate(z.object({ bankReference: z.string().min(3).max(100) }), body);
    return this.deals.markInvoicePaid(user, id, bankReference);
  }

  @Post(':id/cancel')
  @RequirePermission('invoice.cancel')
  cancel(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { reason } = validate(z.object({ reason: z.string().min(3).max(500) }), body);
    return this.deals.cancelInvoice(user, id, reason);
  }
}

@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly billing: BillingService) {}

  @Public()
  @Post('paystack')
  @HttpCode(200)
  paystack(@Req() req: RawBodyRequest<Request>, @Headers('x-paystack-signature') signature?: string) {
    return this.billing.receiveWebhook(req.rawBody ?? Buffer.alloc(0), signature);
  }
}

/** Dev payment page backend: simulates Paystack's signed charge.success webhook. */
@Controller('dev/payments')
export class DevPaymentsController {
  constructor(
    private readonly billing: BillingService,
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(DB) private readonly db: Db,
  ) {}

  @Public()
  @Post(':reference/complete')
  async complete(@Param('reference') reference: string) {
    if (this.config.PAYMENTS_MODE !== 'dev') throw new ForbiddenException();
    const [p] = await this.db.select().from(schema.payments).where(eq(schema.payments.providerReference, reference));
    if (!p) throw new ForbiddenException('unknown reference');
    const { body, signature } = this.billing.signedDevChargeSuccess(reference, p.amountMinor, p.currency);
    return this.billing.receiveWebhook(body, signature);
  }
}
