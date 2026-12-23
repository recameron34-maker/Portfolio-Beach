import { randomBytes } from 'node:crypto';
import type { DynamicModule, Provider } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AppModule } from '@pb/api/dist/app.module.js';
import { IdempotencyInterceptor } from '@pb/api/dist/common/idempotency.js';
import type { Logger } from '@pb/api/dist/common/logging.js';
import { problemFor } from '@pb/api/dist/common/problem.js';
import { LOGGER } from '@pb/api/dist/common/tokens.js';
import type { Desk, Runtime } from '@pb/api/dist/composition.js';
import { DbService } from '@pb/api/dist/db/db.service.js';
import { FieldCipher } from '@pb/db';
import type { Handler } from './page-router.js';
import { SECOND_LOOK_CREDENTIAL } from './protocol.js';

/*
 * What the private portal does without (decision 0041, D11). Bank details are kept nowhere in
 * it: the key they are sealed with would have to live beside them, in the page. So the register
 * of wire instructions is off, and nothing is ever sealed or opened. Nor is there a trade ticket:
 * a notice that was reviewed waits for its payment (D32). An owner's second look is a person on
 * record, and the same person: nobody gives it a task or names it.
 */
const DESK: Desk = {
  tradeTickets: false,
  isSecondSeat: (externalId) => externalId.startsWith(`${SECOND_LOOK_CREDENTIAL}:`),
};

/** The API's module over this runtime, with what differs here put in. */
export function privateModule(runtime: Runtime): DynamicModule {
  const module = AppModule.forRuntime({
    ...runtime,
    fieldCipher: new NothingSealed(),
    desk: DESK,
  });
  const given = module.providers ?? [];
  const kept = given.filter((provider) => !keepsRepeats(provider));
  if (kept.length !== given.length - 1)
    throw new Error("The API's own way to recognise a repeated request was not found.");
  return {
    ...module,
    providers: [
      ...kept,
      {
        provide: APP_INTERCEPTOR,
        inject: [DbService, LOGGER],
        useFactory: (db: DbService, logger: Logger) =>
          new IdempotencyInterceptor(db, new OpenFingerprints(), logger),
      },
    ],
  };
}

const keepsRepeats = (provider: Provider): boolean =>
  'useClass' in provider &&
  provider.provide === APP_INTERCEPTOR &&
  provider.useClass === IdempotencyInterceptor;

/** Refuses to seal and to open. The key it is made with is never used and never kept. */
export class NothingSealed extends FieldCipher {
  constructor() {
    super(randomBytes(32));
  }

  override encrypt(_plain: string): string {
    throw new Error('Bank details are not kept here.');
  }

  override decrypt(_sealed: string): string {
    throw new Error('Bank details are not kept here.');
  }
}

/**
 * The API seals the fingerprint of a request before it stores it, so that the record alone does
 * not let anyone test a guess at what was sent. Here what was sent is in the same book, so a
 * seal would hide nothing, and its key would be gone at the next start: the page could then not
 * send an unsaved request again under its own key (decision 0041, D3). A fingerprint is stored
 * as it is, and nothing else is.
 */
class OpenFingerprints extends NothingSealed {
  override encrypt(plain: string): string {
    return this.#fingerprint(plain);
  }

  override decrypt(stored: string): string {
    return this.#fingerprint(stored);
  }

  #fingerprint(text: string): string {
    if (!/^[0-9a-f]{64}$/.test(text)) throw new Error('Only the fingerprint of a request is kept.');
    return text;
  }
}

const REGISTER_OFF =
  'The register of wire instructions is switched off: this portal does not keep bank details.';

/**
 * The answer of every wire route, the same for every caller, given before the request is read:
 * bank details that were sent all the same go no further. It is how the API answers for
 * anything that is switched off (docs/17 section 3).
 */
const registerOff: Handler = (request, response) => {
  const { id } = request as { id?: string };
  const path = request.originalUrl.split('?', 1)[0];
  response
    .status(409)
    .type('application/problem+json')
    .send(problemFor(409, 'kill-switch', id ?? 'unknown', REGISTER_OFF, path));
};

/** The routes that are off here, for createPageApp to answer before the API sees them. */
export const ROUTES_OFF: readonly { path: string; handler: Handler }[] = [
  { path: '/api/v1/wire-instructions', handler: registerOff },
];
