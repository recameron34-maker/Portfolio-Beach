import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import { JSON_BODY_LIMIT_BYTES, requestRules } from './common/request-rules.js';
import type { Runtime } from './composition.js';

/** Creates the Nest application over a built runtime. Tests call this with an in-memory database. */
export async function createApp(runtime: Runtime): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRuntime(runtime), {
    logger: false,
    bodyParser: false,
  });
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], frameAncestors: ["'none'"] } },
    }),
  );
  for (const rule of requestRules(runtime)) app.use(rule);
  // The body is read after the request has its id, its security headers and its log line, so a
  // body the parser refuses is answered and logged like every other request.
  app.useBodyParser('json', { limit: JSON_BODY_LIMIT_BYTES });
  app.enableShutdownHooks();
  await app.init();
  return app;
}
