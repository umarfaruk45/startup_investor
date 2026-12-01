import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Queue, Worker, Job } from 'bullmq';
import IORedis from 'ioredis';
import { AppConfig, CONFIG } from '../config';

export const JOB_NAMES = [
  'embed-startup',
  'embed-investor',
  'scan-document',
  'readiness-precheck',
  'process-webhook',
  'weekly-matching',
  'send-email',
  'daily-maintenance',
] as const;
export type JobName = (typeof JOB_NAMES)[number];
type Handler = (data: any) => Promise<void>;

const QUEUE = 'sip';

/**
 * Background jobs (ADR-019: BullMQ in the same codebase). Modules register a
 * handler per job name. In `inline` mode jobs run in-process straight away,
 * which keeps tests deterministic and lets small setups run without Redis.
 */
@Injectable()
export class JobsService implements OnModuleDestroy {
  private readonly logger = new Logger('Jobs');
  private readonly handlers = new Map<JobName, Handler>();
  private queue?: Queue;
  private worker?: Worker;
  private connection?: IORedis;

  constructor(@Inject(CONFIG) private readonly config: AppConfig) {
    if (config.JOBS_MODE === 'queue') {
      this.connection = new IORedis(config.REDIS_URL, { maxRetriesPerRequest: null });
      this.queue = new Queue(QUEUE, { connection: this.connection });
    }
  }

  register(name: JobName, handler: Handler) {
    this.handlers.set(name, handler);
  }

  async enqueue(name: JobName, data: Record<string, unknown> = {}, opts: { jobId?: string; delayMs?: number } = {}) {
    if (this.queue) {
      await this.queue.add(name, data, {
        jobId: opts.jobId,
        delay: opts.delayMs,
        attempts: 5,
        backoff: { type: 'exponential', delay: 10_000 },
        removeOnComplete: 1000,
        removeOnFail: false,
      });
      return;
    }
    await this.runNow(name, data);
  }

  async runNow(name: JobName, data: Record<string, unknown> = {}) {
    const handler = this.handlers.get(name);
    if (!handler) throw new Error(`no handler registered for job ${name}`);
    try {
      await handler(data);
    } catch (err) {
      // Inline mode: log and carry on, like a failed queue job would (ADR-018 alerts come from logs/error tracking).
      this.logger.error(`job ${name} failed: ${err instanceof Error ? err.stack : err}`);
      if (this.config.NODE_ENV === 'test' && process.env.JOBS_THROW === 'true') throw err;
    }
  }

  /** Called by the worker process. Also sets up the repeating schedules. */
  async startWorker() {
    if (!this.connection) throw new Error('JOBS_MODE must be "queue" to start a worker');
    await this.queue!.upsertJobScheduler('weekly-matching', { pattern: '0 6 * * 1', tz: 'UTC' }, { name: 'weekly-matching' }); // Mon 07:00 WAT
    await this.queue!.upsertJobScheduler('daily-maintenance', { pattern: '0 1 * * *', tz: 'UTC' }, { name: 'daily-maintenance' });
    this.worker = new Worker(
      QUEUE,
      async (job: Job) => {
        const handler = this.handlers.get(job.name as JobName);
        if (!handler) throw new Error(`no handler for ${job.name}`);
        await handler(job.data);
      },
      { connection: this.connection, concurrency: 5 },
    );
    this.worker.on('failed', (job, err) => this.logger.error(`job ${job?.name} ${job?.id} failed: ${err.message}`));
  }

  async onModuleDestroy() {
    await this.worker?.close();
    await this.queue?.close();
    this.connection?.disconnect();
  }
}
