import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { loadConfig } from './config';
import { JobsService } from './jobs/jobs.service';

/** Background worker: runs queued jobs plus the weekly matching and daily maintenance schedules. */
async function main() {
  const config = loadConfig({ ...process.env, JOBS_MODE: 'queue' });
  const ctx = await NestFactory.createApplicationContext(AppModule.forRoot(config));
  ctx.enableShutdownHooks();
  await ctx.get(JobsService).startWorker();
  console.log('worker started');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
