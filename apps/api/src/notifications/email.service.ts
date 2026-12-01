import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { AppConfig, CONFIG } from '../config';
import { DB, Db, schema } from '../db/db.module';
import { JobsService } from '../jobs/jobs.service';

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * Transactional email (ADR-022). Every message goes through an outbox table,
 * then a job sends it, so a provider outage delays mail instead of losing it.
 * Production: Postmark (or any transactional provider) on a dedicated
 * subdomain with SPF, DKIM and DMARC set up.
 */
@Injectable()
export class EmailService implements OnModuleInit {
  private readonly logger = new Logger('Email');

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: AppConfig,
    private readonly jobs: JobsService,
  ) {}

  onModuleInit() {
    this.jobs.register('send-email', (d) => this.deliver(d.id));
  }

  async send(to: string, template: string, subject: string, html: string) {
    const [row] = await this.db.insert(schema.emailOutbox).values({ toEmail: to, template, subject, html }).returning();
    await this.jobs.enqueue('send-email', { id: row!.id }, { jobId: `email-${row!.id}` });
    return row!.id;
  }

  private async deliver(id: string) {
    const [m] = await this.db.select().from(schema.emailOutbox).where(eq(schema.emailOutbox.id, id));
    if (!m || m.status === 'sent') return;
    let providerId: string;
    if (this.config.EMAIL_PROVIDER === 'log') {
      this.logger.log(`[dev email] to=${m.toEmail} template=${m.template} subject="${m.subject}"`);
      providerId = `log-${id}`;
    } else {
      const res = await fetch('https://api.postmarkapp.com/email', {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          'x-postmark-server-token': this.config.POSTMARK_SERVER_TOKEN,
        },
        body: JSON.stringify({ From: this.config.EMAIL_FROM, To: m.toEmail, Subject: m.subject, HtmlBody: m.html, MessageStream: 'outbound', Tag: m.template }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) {
        await this.db.update(schema.emailOutbox).set({ status: 'failed', error: `HTTP ${res.status}` }).where(eq(schema.emailOutbox.id, id));
        throw new Error(`email provider returned ${res.status}`); // queue retries
      }
      providerId = ((await res.json()) as { MessageID: string }).MessageID;
    }
    await this.db
      .update(schema.emailOutbox)
      .set({ status: 'sent', sentAt: new Date(), providerMessageId: providerId, error: null })
      .where(eq(schema.emailOutbox.id, id));
  }
}
