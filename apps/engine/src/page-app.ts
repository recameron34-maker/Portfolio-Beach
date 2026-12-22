import 'reflect-metadata';
import type { DynamicModule } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '@pb/api/dist/app.module.js';
import { JSON_BODY_LIMIT_BYTES, requestRules } from '@pb/api/dist/common/request-rules.js';
import type { Runtime } from '@pb/api/dist/composition.js';
import { PageAdapter } from './page-adapter.js';
import type { Handler } from './page-router.js';
import type { EngineRequest, EngineResponse } from './protocol.js';

export interface PageApp {
  readonly handle: (request: EngineRequest) => Promise<EngineResponse>;
  readonly close: () => Promise<void>;
}

export interface PageAppOptions {
  /** The API's module, when something of it is replaced for the private portal. */
  module?: DynamicModule;
  /** Paths answered before the API sees them, each with everything below it. */
  answeredFirst?: readonly { path: string; handler: Handler }[];
}

/**
 * The API over a built runtime, answering a page instead of a server's connections: what
 * apps/api/src/app.ts is for Express, in the same order. Helmet's headers are left out: they are
 * rules for a document a server shows, and these answers go to the page's own code.
 */
export async function createPageApp(
  runtime: Runtime,
  options: PageAppOptions = {},
): Promise<PageApp> {
  const adapter = new PageAdapter();
  const app = await NestFactory.create(options.module ?? AppModule.forRuntime(runtime), adapter, {
    logger: false,
    bodyParser: false,
    // Nest ends the program by default, and then nobody would hear why.
    abortOnError: false,
  });
  for (const rule of requestRules(runtime)) app.use(rule);
  for (const { path, handler } of options.answeredFirst ?? []) app.use(path, handler);
  adapter.useBodyParser('json', false, { limit: JSON_BODY_LIMIT_BYTES });
  await app.init();
  return { handle: (request) => adapter.handle(request), close: () => app.close() };
}
