import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { loadConfig } from './config';

export async function createApp(config = loadConfig()) {
  // rawBody: webhook signatures are checked against the exact bytes received.
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config), { rawBody: true, logger: config.NODE_ENV === 'test' ? ['error'] : undefined });
  app.enableCors({ origin: config.CORS_ORIGINS.split(',').map((s) => s.trim()) });
  app.disable('x-powered-by');
  app.enableShutdownHooks();
  return app;
}

if (require.main === module) {
  const config = loadConfig();
  createApp(config)
    .then((app) => app.listen(config.PORT))
    .then(() => console.log(`API listening on :${config.PORT}`));
}
