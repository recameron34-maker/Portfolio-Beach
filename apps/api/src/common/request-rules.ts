import type { NextFunction, Request, Response } from 'express';
import type { RequestWithPrincipal } from '../auth/principal.js';
import type { Runtime } from '../composition.js';
import type { RequestWithId } from './problem.js';
import { requestIdMiddleware } from './request-id.js';

/*
 * What every request passes before its body is read, whatever carries it: a server (app.ts) or
 * the page of the browser engine (apps/engine, decision 0041). One copy, so an answer has the
 * same headers and the same log line in both places.
 */

export type RequestRule = (req: Request, res: Response, next: NextFunction) => void;

/**
 * The largest JSON body a request may carry, in bytes: an intake upload holds a CSV of up to
 * 2,000,000 characters (packages/contracts intakeImportBody), which JSON escaping and UTF-8 can
 * treble.
 */
export const JSON_BODY_LIMIT_BYTES = 8 * 1024 * 1024;

/**
 * No answer is stored and no read is conditional (docs/17 section 3). Answers hold restricted
 * data, so a browser or a proxy keeps none of them. And the ETag of a record is its row
 * version, a concurrency token for If-Match, not a cache validator: a detail carries child
 * rows the row version does not cover (tasks, checklist items, alerts, open change requests),
 * so a read that named that tag in If-None-Match would be told 304 for a body that changed.
 */
const neverStored: RequestRule = (req, res, next) => {
  delete req.headers['if-none-match'];
  delete req.headers['if-modified-since'];
  res.setHeader('Cache-Control', 'no-store');
  next();
};

/** Structured, content-free request log (docs/17 section 7): ids and status codes only. */
const requestLog =
  (runtime: Runtime): RequestRule =>
  (req, res, next) => {
    const started = runtime.adapters.clock.nowMs();
    res.on('finish', () => {
      const r = req as RequestWithId & RequestWithPrincipal;
      runtime.logger.info(
        {
          request_id: r.id,
          user_id: r.principal?.userId,
          action: `${req.method} ${req.path}`,
          status: res.statusCode,
          duration_ms: runtime.adapters.clock.nowMs() - started,
        },
        'request',
      );
    });
    next();
  };

/** The rules in the order they run: the request's id first, so every answer and log line has it. */
export function requestRules(runtime: Runtime): RequestRule[] {
  return [requestIdMiddleware, neverStored, requestLog(runtime)];
}
