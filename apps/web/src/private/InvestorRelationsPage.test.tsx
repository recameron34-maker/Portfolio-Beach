import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readWorkbook } from '@pb/xlsx';
import { nodeInflateRaw } from '@pb/xlsx/node';
import type * as Download from '../lib/download.js';
import { downloadBytes } from '../lib/download.js';
import { CLIENT_LISTS, CLIENT_SHEETS } from '@pb/validation';
import { CLIENT_PROMPTS } from './investor-relations.js';
import InvestorRelationsPage from './InvestorRelationsPage.js';
import { clientWorkbook } from './investor-workbook.js';

vi.mock('../app/env.js', () => ({ previewMode: false, privateMode: true }));
vi.mock('../lib/download.js', async (actual) => ({
  ...(await actual<typeof Download>()),
  downloadBytes: vi.fn(),
}));
vi.mock('@tanstack/react-router', async () =>
  (await import('../test/router-mock.js')).routerMock(),
);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the prompts of investor relations', () => {
  it('ask for the headings of the workbook, word for word, sheet by sheet', () => {
    const asked = CLIENT_PROMPTS.flatMap(({ text }) => {
      const lines = text.split('\n');
      return CLIENT_SHEETS.flatMap(({ name, columns }) => {
        const at = lines.indexOf(`${name}:`);
        if (at === -1) return [];
        expect(lines[at + 1]).toBe(columns.map(({ label }) => label).join(' | '));
        return [name];
      });
    });
    // No sheet is without a prompt that fills it.
    expect([...new Set(asked)].sort()).toEqual(CLIENT_SHEETS.map(({ name }) => name).sort());
  });

  it('give the words to choose from, and tell two lists under one heading apart', () => {
    const [, oneClient] = CLIENT_PROMPTS;
    const given = (list: keyof typeof CLIENT_LISTS): string => CLIENT_LISTS[list].values.join(', ');
    expect(oneClient?.text).toContain(
      `- Kind in Meetings and calls: ${given('client_contact_kind')}.`,
    );
    expect(oneClient?.text).toContain(`- Kind in Requests: ${given('client_request_kind')}.`);
    expect(oneClient?.text).toContain(`- Status: ${given('client_request_status')}.`);
  });

  it('say each time what stays out: guesses, the text of mails, bank details and what is private', () => {
    for (const { text } of CLIENT_PROMPTS) expect(text).toContain('Never guess.');
    // The one about questionnaires reads our own documents, not mail.
    for (const { text } of CLIENT_PROMPTS.filter((one) => one.text.includes('mailbox'))) {
      expect(text).toContain('Do not copy the text of a mail.');
      expect(text).toContain('Leave out bank and payment details, tax numbers, identity papers');
    }
  });
});

describe('the workbook of investor relations', () => {
  it('has a sheet for each kind of record, its headings in row 2 and the lists they choose from', async () => {
    const { sheets } = await readWorkbook(clientWorkbook(), { inflateRaw: nodeInflateRaw });
    const names = CLIENT_SHEETS.map(({ name }) => name);
    expect(sheets.map(({ name }) => name)).toEqual(['Read me', ...names, 'Field guide', 'Lists']);
    for (const { name, columns } of CLIENT_SHEETS) {
      const headings = sheets.find((sheet) => sheet.name === name)?.rows[1] ?? [];
      expect(headings).toEqual(columns.map(({ label }) => label));
    }
    expect(sheets.at(-1)?.rows[0]).toEqual(Object.values(CLIENT_LISTS).map(({ title }) => title));
  });
});

describe('the page of investor relations', () => {
  it('shows the prompts in the order they are used, and copies one whole', async () => {
    const user = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    render(<InvestorRelationsPage />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Client details from mail and files' }),
    ).toBeVisible();
    const prompts = screen.getAllByTestId('client-prompt');
    expect(prompts.map((one) => within(one).getByRole('heading').textContent)).toEqual(
      CLIENT_PROMPTS.map(({ title }) => title),
    );
    const [first] = prompts;
    if (first === undefined) throw new Error('No prompt is shown.');
    await user.click(within(first).getByRole('button', { name: 'Copy the prompt' }));
    expect(await within(first).findByRole('button', { name: 'Copied' })).toBeVisible();
    expect(write).toHaveBeenCalledWith(CLIENT_PROMPTS[0]?.text);
  });

  it('says so when the browser copies nothing', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('not allowed'));
    render(<InvestorRelationsPage />);
    const [button] = screen.getAllByRole('button', { name: 'Copy the prompt' });
    if (button === undefined) throw new Error('Nothing to copy.');
    await user.click(button);
    expect(await screen.findByText(/The browser did not copy it/)).toBeVisible();
  });

  it('hands out the blank workbook', async () => {
    const user = userEvent.setup();
    render(<InvestorRelationsPage />);
    await user.click(screen.getByRole('button', { name: 'Download the blank workbook' }));
    await waitFor(() => {
      expect(vi.mocked(downloadBytes)).toHaveBeenCalledWith(
        'Investor relations workbook.xlsx',
        expect.any(Uint8Array),
        expect.stringContaining('spreadsheetml'),
      );
    });
  });
});
