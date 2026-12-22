import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pageLogger } from './page-logger.js';

// What a bundler takes for a browser; Node would be given another build of it.
vi.mock('pino', () => ({
  default: createRequire(import.meta.url)('pino/browser.js') as unknown,
}));

describe('the log in the page', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('says what went wrong, and nothing of the record', () => {
    const lines: string[] = [];
    vi.spyOn(console, 'warn').mockImplementation((line: string) => void lines.push(line));
    const logger = pageLogger();
    logger.info({ document_id: 'x' }, 'not worth a line');
    logger.warn({ document_id: 'x', nav: '1200.00', nested: [{ body: 'Dear all' }] }, 'odd');
    const failed = Object.assign(
      new Error('insert into core.client values ($1) params: Trial Client'),
      {
        cause: Object.assign(new Error('duplicate key'), {
          severity: 'ERROR',
          code: '23505',
          table: 'client',
        }),
      },
    );
    logger.error({ err: failed }, 'the write failed');
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0] ?? '')).toMatchObject({
      msg: 'odd',
      document_id: 'x',
      nav: '[redacted]',
      nested: [{ body: '[redacted]' }],
    });
    expect(lines[1]).toContain('the write failed');
    expect(lines[1]).toContain('23505');
    expect(lines.join('')).not.toMatch(/Trial Client|Dear all|1200/);
  });
});
