import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FeatureFlag } from '../app/mutations.js';
import { withoutReferences } from '../lib/references.js';
import { AdminFlagsPage } from './AdminFlags.js';
import { flagsFixture, mockApi, principalFixture, withQueries } from './assistants/test-support.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../test/router-mock.js')).routerMock(),
);

const urlOf = (input: RequestInfo | URL): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

const admin = principalFixture({ externalId: 'admin.one', roles: ['platform_admin'] });

/** The migrations folder, whether the tests run from the repository root or from apps/web. */
const MIGRATIONS = [
  resolve('packages/db/migrations'),
  resolve('../../packages/db/migrations'),
].find((dir) => existsSync(join(dir, '0003_audit_ops.sql')));

/**
 * Every flag the migrations seed, from their inserts into ops.feature_flag: the flags the API
 * lists and the preview records, not a fixture's few. A migration that updates or deletes a flag
 * row is not read here, so it stops this test until the reader below is taught it.
 */
function seededFlags(): FeatureFlag[] {
  if (MIGRATIONS === undefined)
    throw new Error('the migrations folder was not found from the working directory');
  const flags: FeatureFlag[] = [];
  for (const file of readdirSync(MIGRATIONS).filter((n) => n.endsWith('.sql'))) {
    const sql = readFileSync(join(MIGRATIONS, file), 'utf8');
    if (/\b(?:update|delete\s+from)\s+ops\.feature_flag\b/i.test(sql))
      throw new Error(`${file} changes a seeded flag row; read it here too`);
    const inserts = sql.matchAll(
      /insert into ops\.feature_flag \(key, enabled, description\) values([^;]*);/gi,
    );
    for (const [, values = ''] of inserts)
      for (const [, key = '', on, text = ''] of values.matchAll(
        /\(\s*'([a-z0-9_.]+)',\s*(true|false),\s*'((?:[^']|'')*)'\s*\)/g,
      ))
        flags.push({ key, enabled: on === 'true', description: text.replaceAll("''", "'") });
  }
  return flags;
}

const renderAs = (principal = admin): void => {
  mockApi({
    '/api/v1/auth/me': { body: principal },
    '/api/v1/flags': { body: flagsFixture(false) },
    '/api/v1/flags/ai.extraction': {
      body: {
        key: 'ai.extraction',
        enabled: true,
        description: 'Kill switch for AI extraction calls (SEC-8.10)',
      },
    },
  });
  render(withQueries(<AdminFlagsPage />));
};

describe('feature flags page', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('names each flag by its description, marks the kill switches in words and never shows a key', async () => {
    renderAs();
    const table = await screen.findByRole('table', { name: 'Feature flags' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Flag', 'State', 'Change']);
    const names = within(table)
      .getAllByRole('rowheader')
      .map((h) => h.textContent);
    expect(names).toEqual([
      'Kill switch for AI extraction callsKill switch',
      'Kill switch for Ask Portfolio BeachKill switch',
      'Mail and calendar capture adapter',
      'Document hub adapter',
      'Accounting import and export adapter',
    ]);
    // A key is in no cell's text, and the control a description cites ("(SEC-8.10)") is not shown
    // either. Each switch is named by its row's words, so a screen reader never reads a key.
    expect(table).not.toHaveTextContent('ai.extraction');
    expect(table).not.toHaveTextContent('SEC-');
    expect(table).not.toHaveTextContent('adapter.');
    expect(screen.getAllByRole('switch').map((s) => s.getAttribute('aria-label'))).toEqual([
      'Kill switch for AI extraction calls',
      'Kill switch for Ask Portfolio Beach',
      'Mail and calendar capture adapter',
      'Document hub adapter',
      'Accounting import and export adapter',
    ]);
    expect(
      screen.getByRole('switch', { name: 'Kill switch for AI extraction calls' }),
    ).toBeInTheDocument();
    const mail = within(table).getByRole('rowheader', {
      name: 'Mail and calendar capture adapter',
    });
    expect(within(mail.closest('tr')!).getByText('Off')).toBeVisible();
  });

  it('unlocks the switches only once a reason of three characters is typed, and sends it', async () => {
    renderAs();
    expect(await screen.findByText(/You can change flags/)).toBeVisible();
    const reason = screen.getByLabelText('Reason for the next change');
    expect(reason).toHaveAccessibleDescription(
      'Type a reason to unlock the switches. Every change is audited.',
    );
    const extraction = screen.getByRole('switch', { name: 'Kill switch for AI extraction calls' });
    expect(extraction).toBeDisabled();
    await userEvent.type(reason, 'ok');
    expect(extraction).toBeDisabled();
    await userEvent.type(reason, '!');
    expect(extraction).toBeEnabled();
    await userEvent.click(extraction);
    // The result names the flag by its description with no key or control, and a kill switch as
    // the switch it is: "Kill switch ... is now off" would read as calls allowed.
    const message = await screen.findByTestId('flag-message');
    expect(message).toHaveTextContent(
      /^The switch for AI extraction calls is now on \(audited\)\.$/,
    );
    expect(message).not.toHaveTextContent('Kill switch');
    expect(message).not.toHaveTextContent('ai.extraction');
    expect(message).not.toHaveTextContent('SEC-');
    const patch = vi
      .mocked(globalThis.fetch)
      .mock.calls.find(([input]) => urlOf(input) === '/api/v1/flags/ai.extraction');
    expect(patch?.[1]?.method).toBe('PATCH');
    const body = patch?.[1]?.body;
    expect(JSON.parse(typeof body === 'string' ? body : '{}')).toEqual({
      enabled: true,
      reason: 'ok!',
    });
    await userEvent.click(screen.getByRole('button', { name: 'Clear reason' }));
    expect(reason).toHaveValue('');
  });

  it('says a kill switch that was turned off is off, in words that cannot read as allowed', async () => {
    mockApi({
      '/api/v1/auth/me': { body: admin },
      '/api/v1/flags': { body: flagsFixture(true) },
      '/api/v1/flags/ai.extraction': {
        body: {
          key: 'ai.extraction',
          enabled: false,
          description: 'Kill switch for AI extraction calls (SEC-8.10)',
        },
      },
      '/api/v1/flags/adapter.accounting': {
        body: {
          key: 'adapter.accounting',
          enabled: false,
          description: 'Accounting import and export adapter',
        },
      },
    });
    render(withQueries(<AdminFlagsPage />));
    await userEvent.type(await screen.findByLabelText('Reason for the next change'), 'stop');
    await userEvent.click(
      screen.getByRole('switch', { name: 'Kill switch for AI extraction calls' }),
    );
    const message = await screen.findByTestId('flag-message');
    expect(message).toHaveTextContent(
      /^The switch for AI extraction calls is now off \(audited\)\.$/,
    );
    // A flag that is not a kill switch keeps its own description.
    await userEvent.click(
      screen.getByRole('switch', { name: 'Accounting import and export adapter' }),
    );
    expect(
      await screen.findByText(/^Accounting import and export adapter is now off/),
    ).toBeVisible();
  });

  it('names every seeded switch by its own words: no two alike, and none a key', async () => {
    const seeded = seededFlags();
    // Migrations 0003, 0010, 0011, 0023 and 0042 seed thirteen flags today; more may follow.
    expect(seeded.length).toBeGreaterThanOrEqual(13);
    expect(seeded.map((f) => f.key)).toContain('ai.extraction');
    mockApi({
      '/api/v1/auth/me': { body: admin },
      '/api/v1/flags': { body: { flags: seeded } },
    });
    render(withQueries(<AdminFlagsPage />));
    await screen.findByRole('table', { name: 'Feature flags' });
    const names = screen.getAllByRole('switch').map((s) => s.getAttribute('aria-label') ?? '');
    expect(names).toEqual(seeded.map((f) => withoutReferences(f.description)));
    // Unique, so a screen reader can tell them apart and a search by name finds one switch.
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) {
      expect(screen.getByRole('switch', { name })).toBeInTheDocument();
      for (const f of seeded) expect(name).not.toContain(f.key);
    }
  });

  it('is read only for every other role, with no reason to type', async () => {
    renderAs(principalFixture());
    expect(await screen.findByText('Read-only for your role.')).toBeVisible();
    expect(screen.queryByLabelText('Reason for the next change')).toBeNull();
    for (const s of screen.getAllByRole('switch')) expect(s).toBeDisabled();
  });

  it('puts the switch second on a phone, so it stays on screen', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(max-width: 760px)',
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    renderAs();
    const table = await screen.findByRole('table', { name: 'Feature flags' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Flag', 'Change', 'State']);
    const first = within(table).getAllByRole('row')[1]!;
    const cells = within(first).getAllByRole('cell');
    expect(within(cells[0]!).getByRole('switch')).toBeInTheDocument();
    expect(cells[1]).toHaveTextContent('Off');
  });
});
