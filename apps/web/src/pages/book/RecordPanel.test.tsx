import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BookKind, BookRecord } from '@pb/contracts';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS } from '@pb/validation';
import type { BookField } from '@pb/validation';
import { setCredential } from '../../app/session.js';
import { mockBookApi } from '../../test/book-api.js';
import type { BookApi } from '../../test/book-api.js';
import { sentPosts } from '../../test/fixtures-valuations.js';
import { renderWithQuery } from '../../test/render.js';
import { fieldsNeeded, fieldsShown } from './record-entry.js';
import { RecordButton } from './RecordButton.js';
import { RecordPanel } from './RecordPanel.js';

vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

let api: BookApi;
const onSaid = vi.fn<(tone: 'good' | 'bad', words: string) => void>();
const onClosed = vi.fn();

type Given = Omit<Parameters<typeof RecordPanel>[0], 'onSaid' | 'onClosed'>;

/** Opens the panel, and waits until the form has the focus at its first field. */
async function open(given: Given): Promise<HTMLElement> {
  renderWithQuery(<RecordPanel {...given} onSaid={onSaid} onClosed={onClosed} />);
  const dialog = await screen.findByRole('dialog');
  await waitFor(() =>
    expect(within(dialog).getByRole('form').querySelector('input, button')).toHaveFocus(),
  );
  return dialog;
}
const entries = (): unknown[] =>
  sentPosts()
    .filter(([path]) => path === '/api/v1/book/entries')
    .map(([, body]) => body);
/** Leaves the field the person is in. The panel's own hold on the focus needs a layout to tab in. */
const leave = (): Promise<void> => userEvent.click(screen.getByRole('heading', { level: 2 }));
const press = (name: string): Promise<void> =>
  userEvent.click(screen.getByRole('button', { name }));
/** The control a label is of. The list under a name is labelled with it as well, and is left out. */
const input = (label: string): HTMLElement =>
  screen.getByLabelText(new RegExp(`^${label.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}\\*?$`), {
    selector: 'input, button, textarea',
  });
/** The words under a field: its message when something is wrong, its hint, or both. */
const under = (label: string): string => input(label).closest('.fui-Field')?.textContent ?? '';
const sponsorNamed = (name: string): BookRecord => {
  const found = api.records('sponsor').find((one) => one.title === name);
  if (found === undefined) throw new Error(`no sponsor named ${name}`);
  return found;
};

/** One value of each type as a person gives it, and as it travels. */
const GIVEN: Record<BookField['type'], { typed: string; sent: string }> = {
  text: { typed: 'Sample words', sent: 'Sample words' },
  name: { typed: 'Trial Example Name', sent: 'Trial Example Name' },
  amount: { typed: '12500000', sent: '12500000' },
  signed: { typed: '(1,250.50)', sent: '-1250.5' },
  percent: { typed: '12.5', sent: '0.125' },
  multiple: { typed: '1.8x', sent: '1.8' },
  // Shares, a price and a ratio alike.
  quantity: { typed: '2.5', sent: '2.5' },
  count: { typed: '2', sent: '2' },
  year: { typed: '2024', sent: '2024' },
  date: { typed: '2026-09-30', sent: '2026-09-30' },
  quarter_end: { typed: '2026-09-30', sent: '2026-09-30' },
  currency: { typed: 'usd', sent: 'USD' },
  country: { typed: 'germany', sent: 'DE' },
  flag: { typed: 'Yes', sent: 'true' },
  term: { typed: '', sent: '' },
  email: { typed: 'sample.person@example.com', sent: 'sample.person@example.com' },
};

/** Opens every part of the form that is folded, as a person does who fills all of it in. */
async function openParts(dialog: HTMLElement): Promise<void> {
  for (const part of dialog.querySelectorAll<HTMLDetailsElement>('details'))
    if (!part.open) await userEvent.click(part.querySelector('summary') ?? part);
  for (const part of dialog.querySelectorAll('details'))
    await waitFor(() => expect(part).toHaveAttribute('open'));
}

async function give(field: BookField): Promise<string> {
  const control = input(field.label);
  if (field.type === 'term') {
    await userEvent.click(control);
    const [, first] = await screen.findAllByRole('option');
    if (first === undefined) throw new Error(`nothing to choose for ${field.key}`);
    await userEvent.click(first);
    return 'any';
  }
  const { typed, sent } = GIVEN[field.type];
  if (field.type === 'flag') {
    await userEvent.click(control);
    await userEvent.click(await screen.findByRole('option', { name: typed }));
    return sent;
  }
  fireEvent.change(control, { target: { value: typed } });
  fireEvent.blur(control);
  return sent;
}

beforeEach(() => {
  setCredential('ops.one');
  api = mockBookApi();
  onSaid.mockReset();
  onClosed.mockReset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe('the form for a new record', () => {
  it.each(BOOK_KIND_ORDER.map((kind) => [kind]))(
    'takes every field of a %s and sends what was given',
    async (kind) => {
      const { label } = BOOK_KIND_SPECS[kind];
      const name = GIVEN.name.sent;
      // A statement is of a commitment, which is on record first.
      if (kind === 'statement')
        api.add('commitment', { fund: name, vehicle: name, committed: '1000000', currency: 'USD' });
      const dialog = await open({ kind });
      expect(within(dialog).getByRole('heading', { level: 2 })).toHaveTextContent(
        `Add ${label.charAt(0).toLowerCase()}${label.slice(1)}`,
      );
      // What the list of fields says of a file's columns is nothing to a person at a form.
      expect(dialog).not.toHaveTextContent(/column/i);
      const shown = fieldsShown(kind, {}, null);
      const needed = fieldsNeeded(kind, {}, null);
      // As the empty form marks them: what is typed can take a mark away ("adds an investment ...").
      for (const field of shown)
        if (needed.has(field.key)) expect(input(field.label)).toBeRequired();
        else expect(input(field.label)).not.toBeRequired();
      const sent: Record<string, string> = {};
      await openParts(dialog);
      for (const field of shown) sent[field.key] = await give(field);
      await press(`Add ${label.charAt(0).toLowerCase()}${label.slice(1)}`);
      await waitFor(() => expect(entries()).toHaveLength(1));
      const [body] = entries() as { kind: BookKind; values: Record<string, string> }[];
      expect(body?.kind).toBe(kind);
      expect(Object.keys(body?.values ?? {})).toEqual(shown.map((field) => field.key));
      for (const field of shown)
        if (field.type === 'term')
          expect(body?.values[field.key]).toMatch(new RegExp(`^${field.domain ?? ''}\\.`));
        else expect(body?.values[field.key]).toBe(sent[field.key]);
      await waitFor(() => expect(onClosed).toHaveBeenCalled());
      expect(onSaid).toHaveBeenCalledTimes(1);
      expect(onSaid.mock.calls[0]?.[0]).toBe('good');
      expect(onSaid.mock.calls[0]?.[1]).toMatch(new RegExp(`^${label} added: `));
    },
    20_000,
  );

  it('folds the parts of a long record until somebody wants one, and never over something wrong', async () => {
    const dialog = await open({ kind: 'deal' });
    const part = (title: string): HTMLDetailsElement => {
      const summary = within(dialog).getByText(title, { selector: 'summary' });
      return summary.parentElement as HTMLDetailsElement;
    };
    // What every deal has stands open. The rest, which most have only later, waits for a press.
    const parts = [...dialog.querySelectorAll<HTMLDetailsElement>('.pb-book-part')];
    expect(parts.map((one) => [one.querySelector('summary')?.textContent, one.open])).toEqual([
      ['The deal', true],
      ['What comes next', false],
      ['What is offered', false],
      ['How it ended', false],
    ]);
    await userEvent.click(within(dialog).getByText('What is offered'));
    await waitFor(() => expect(part('What is offered')).toHaveAttribute('open'));
    fireEvent.change(input('Fee offered'), { target: { value: 'low' } });
    await userEvent.click(within(dialog).getByText('What is offered'));
    await waitFor(() => expect(part('What is offered')).not.toHaveAttribute('open'));
    await press('Add deal');
    // What cannot be read is shown, however the part was left.
    await waitFor(() => expect(part('What is offered')).toHaveAttribute('open'));
    expect(part('What comes next')).not.toHaveAttribute('open');
    expect(entries()).toEqual([]);
  });

  it('begins with the part open that already holds something', async () => {
    api.add('deal', {
      name: 'Project Example',
      sponsor: 'Example Growth Partners',
      nextStep: 'Call the lender',
    });
    const deal = api.records('deal').find((one) => one.values.name === 'Project Example');
    const dialog = await open({ kind: 'deal', record: deal });
    const opened = [...dialog.querySelectorAll('details[open] > summary')];
    expect(opened.map((one) => one.textContent)).toEqual(['The deal', 'What comes next']);
    expect(input('Next step')).toHaveValue('Call the lender');
  });

  it('offers the people of the team for who leads a deal, and takes no name for a new one', async () => {
    const people = [{ id: '00000000-0000-4000-8000-00000000b001', name: 'Morgan Example' }];
    api = mockBookApi({ others: { '/api/v1/people': { items: people } } });
    const dialog = await open({ kind: 'deal' });
    await userEvent.click(within(dialog).getByText('What comes next'));
    const lead = input('Deal lead');
    await userEvent.type(lead, 'morgan');
    await userEvent.click(await screen.findByRole('option', { name: 'Morgan Example' }));
    expect(lead).toHaveValue('Morgan Example');
    expect(under('Deal lead')).not.toContain('Not on record yet');
  });

  it('sends nothing until what is needed is given, and goes to the first of it', async () => {
    await open({ kind: 'holding' });
    expect(
      screen.getByText(
        'Give at least one of Cost, Paid in to date, Value or Commitment. To add its payments and values later, give its investment date or its exit date instead, and leave As of empty.',
      ),
    ).toBeInTheDocument();
    await press('Add holding');
    expect(entries()).toEqual([]);
    expect(under('Company')).toContain('This is needed.');
    expect(under('Cost')).toContain('Give at least one of Cost');
    expect(input('Company')).toHaveFocus();
    expect(screen.getByTestId('panel-refusal')).toHaveTextContent(
      'Nothing was saved: 4 fields need another look.',
    );
    // What was put right is not held against the person any longer.
    fireEvent.change(input('Company'), { target: { value: 'Trial Cedar Holdings' } });
    expect(under('Company')).not.toContain('This is needed.');
  });

  it('adds an investment whose payments and values come later, by its dates alone', async () => {
    await open({ kind: 'holding' });
    expect(input('As of')).toBeRequired();
    fireEvent.change(input('Company'), { target: { value: 'Trial Heron Works' } });
    fireEvent.change(input('Vehicle'), { target: { value: 'Sample Beach Co-Invest I' } });
    fireEvent.change(input('Investment date'), { target: { value: '2020-03-31' } });
    fireEvent.change(input('Exit date'), { target: { value: '2026-11-10' } });
    expect(input('As of')).not.toBeRequired();
    await press('Add holding');
    await waitFor(() => expect(entries()).toHaveLength(1));
    expect(entries()[0]).toMatchObject({
      kind: 'holding',
      values: {
        company: 'Trial Heron Works',
        vehicle: 'Sample Beach Co-Invest I',
        entryDate: '2020-03-31',
        exitDate: '2026-11-10',
      },
    });
  });

  it('says what cannot be read once the person has left the field, and not while they type', async () => {
    await open({ kind: 'commitment' });
    const amount = input('Commitment');
    await userEvent.type(amount, '1.250.000');
    expect(under('Commitment')).not.toContain('Type the whole amount');
    await leave();
    expect(under('Commitment')).toContain('Type the whole amount in digits, such as 12,500,000.');
  });

  it.each([
    ['holding', 'Your own number or code for it. One is given when you have none.'],
    ['notice', 'The number of an investment that is on record.'],
    ['mark', 'The number of an investment that is on record.'],
  ] as const)('says under the investment number of a %s what it is', async (kind, words) => {
    await open({ kind });
    expect(under('Investment number')).toBe(`Investment number${words}`);
  });

  it('asks for a payment in the words of a form, and says what each field means at its foot', async () => {
    await open({ kind: 'cash_flow' });
    // What a file needs to say of the two is said where a file is read.
    expect(under('Type')).toContain(
      'Contribution is money we paid, distribution money we received.',
    );
    expect(under('Amount')).toContain('No sign is needed: the type says which way it went.');
    const means = screen.getByText('What each field means').closest('details');
    expect(means).not.toHaveAttribute('open');
    expect(means).toHaveTextContent(
      /Amount\s*The amount\. The type says which way it went, so it needs no sign\. For example: 2500000/,
    );
    // Only of the fields the form has.
    expect(means).not.toHaveTextContent('in a file with a column for each type');
  });

  it('says that a name is not on record yet, and nothing about one that is', async () => {
    await open({ kind: 'fund' });
    const sponsor = input('Sponsor');
    await waitFor(() => expect(api.records('sponsor').length).toBeGreaterThan(0));
    await userEvent.type(sponsor, 'Trial Dune Capital');
    await leave();
    await waitFor(() =>
      expect(under('Sponsor')).toContain('Not on record yet: a new sponsor is opened.'),
    );
    await userEvent.clear(sponsor);
    await userEvent.type(sponsor, 'example growth partners');
    await leave();
    expect(under('Sponsor')).toContain('The manager (GP) behind it.');
  });

  it('opens a record that is on record already in place of a second one', async () => {
    await open({ kind: 'sponsor' });
    await userEvent.type(input('Name'), 'Example Growth Partners');
    await leave();
    await waitFor(() => expect(under('Name')).toContain('On record already.'));
    fireEvent.change(input('Description'), { target: { value: 'A made-up manager.' } });
    await press('Open it to change it');
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Example Growth Partners');
    // What was typed so far is kept over what is on record.
    expect(input('Description')).toHaveValue('A made-up manager.');
    await press('Save changes');
    await waitFor(() => expect(entries()).toHaveLength(1));
    expect(entries()[0]).toEqual({
      kind: 'sponsor',
      recordId: sponsorNamed('Example Growth Partners').id,
      values: { description: 'A made-up manager.' },
      shown: { description: null },
    });
  });

  it('does not ask for what the page it opens from has settled', async () => {
    const fixed = { company: 'Trial Cedar Holdings', vehicle: 'Sample Beach Co-Invest I' };
    await open({ kind: 'mark', fixed, about: 'Trial Cedar Holdings' });
    expect(screen.queryByLabelText('Company')).toBeNull();
    expect(screen.queryByText(/Give at least one of/)).toBeNull();
    fireEvent.change(input('As of'), { target: { value: '2026-12-31' } });
    fireEvent.change(input('Value'), { target: { value: '6,400,000' } });
    await press('Add value');
    await waitFor(() => expect(entries()).toHaveLength(1));
    expect(entries()[0]).toEqual({
      kind: 'mark',
      values: { ...fixed, asOf: '2026-12-31', value: '6400000' },
    });
  });
});

describe('a form that begins with what the page expects', () => {
  const payment = {
    kind: 'cash_flow' as const,
    title: 'Record the payment',
    about: 'Capital call, Trial Cedar Holdings',
    fixed: {
      investmentNumber: 'INV-0012',
      company: null,
      fund: null,
      vehicle: null,
      client: null,
    },
    begin: {
      flowType: 'flow_type.contribution',
      amount: '1,800,000',
      date: '2026-12-18',
      currency: 'USD',
    },
  };

  it('goes by the name the page has for it, and is sent with what was not typed over', async () => {
    const dialog = await open(payment);
    expect(within(dialog).getByRole('heading', { level: 2 })).toHaveTextContent(
      'Record the payment',
    );
    expect(within(dialog).getByRole('form')).toHaveAccessibleName('Record the payment');
    expect(dialog).toHaveTextContent('Capital call, Trial Cedar Holdings');
    expect(input('Amount')).toHaveValue('1,800,000');
    expect(input('Date')).toHaveValue('2026-12-18');
    expect(input('Currency')).toHaveValue('USD');
    // It is the field's own help that stands under it: nothing was on record before.
    expect(under('Date')).not.toContain('Was');
    fireEvent.change(input('Date'), { target: { value: '2026-12-15' } });
    expect(under('Date')).not.toContain('Was');
    await press('Record the payment');
    await waitFor(() => expect(entries()).toHaveLength(1));
    expect(entries()[0]).toEqual({
      kind: 'cash_flow',
      values: {
        investmentNumber: 'INV-0012',
        ...payment.begin,
        amount: '1800000',
        date: '2026-12-15',
      },
    });
    await waitFor(() => expect(onClosed).toHaveBeenCalled());
  });

  it('closes at once while nothing in it was typed over', async () => {
    await open(payment);
    await press('Cancel');
    await waitFor(() => expect(onClosed).toHaveBeenCalled());
    expect(entries()).toEqual([]);
  });
});

describe('a name that is close to one on record', () => {
  const near = 'Example Growth Prtners';
  const tryIt = async (): Promise<void> => {
    await open({ kind: 'fund' });
    fireEvent.change(input('Name'), { target: { value: 'Trial Dune Fund I' } });
    fireEvent.change(input('Sponsor'), { target: { value: near } });
    await press('Add sponsor fund');
    await waitFor(() => expect(under('Sponsor')).toContain('is close to Example Growth Partners'));
    expect(input('Sponsor')).toHaveFocus();
  };

  it('is asked beside its field, and taken for the one on record', async () => {
    await tryIt();
    await press('The same');
    expect(input('Sponsor')).toHaveValue('Example Growth Partners');
    expect(input('Sponsor')).toHaveFocus();
    expect(under('Sponsor')).not.toContain('is close to');
    await press('Add sponsor fund');
    await waitFor(() => expect(onSaid).toHaveBeenCalled());
    const { id } = sponsorNamed('Example Growth Partners');
    expect(entries()[1]).toEqual({
      kind: 'fund',
      values: { fund: 'Trial Dune Fund I', sponsor: 'Example Growth Partners' },
      names: [{ party: 'sponsor', name: 'Example Growth Partners', recordId: id }],
    });
  });

  it('is opened as a new one when the person says so', async () => {
    await tryIt();
    await press('A new one');
    await press('Add sponsor fund');
    await waitFor(() => expect(onSaid).toHaveBeenCalled());
    expect(entries()[1]).toEqual({
      kind: 'fund',
      values: { fund: 'Trial Dune Fund I', sponsor: near },
      names: [{ party: 'sponsor', name: near, recordId: null }],
    });
    expect(sponsorNamed(near)).toBeDefined();
  });

  it('is asked again when it is written in another way', async () => {
    await tryIt();
    await press('A new one');
    fireEvent.change(input('Sponsor'), { target: { value: 'Example Growth Partner' } });
    await press('Add sponsor fund');
    await waitFor(() => expect(entries()).toHaveLength(2));
    expect(entries()[1]).not.toHaveProperty('names');
    await waitFor(() => expect(under('Sponsor')).toContain('is close to'));
  });
});

describe('the form for a change', () => {
  const holding = (): BookRecord => {
    const found = api.records('holding')[0];
    if (found === undefined) throw new Error('no holding on record');
    return found;
  };

  it('begins at what the page it opens from asks for, and says so under what the record is', async () => {
    const record = structuredClone(holding());
    renderWithQuery(
      <RecordPanel
        kind="holding"
        record={record}
        about="Fill in Investment date."
        beginAt="entryDate"
        onSaid={onSaid}
        onClosed={onClosed}
      />,
    );
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(input('Investment date')).toHaveFocus());
    expect(within(dialog).getByRole('heading', { level: 2 })).toHaveTextContent(record.title);
    expect(dialog).toHaveTextContent('Fill in Investment date.');
    expect(dialog.querySelector('.pb-book-panel-meta')).toHaveTextContent(/^Holding/);
    // Everything else on record is there to be seen, and stays as it is.
    expect(input('Company')).toHaveValue(record.values.company);
  });

  it('shows what is on record, says what a field was, and sends only what changed', async () => {
    const record = structuredClone(holding());
    await open({ kind: 'holding', record });
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(record.title);
    const before = (input('Value') as HTMLInputElement).value;
    expect(before).toMatch(/^[\d,]+$/);
    fireEvent.change(input('Value'), { target: { value: '9,000,000' } });
    expect(under('Value')).toContain(`Was $${before}.`);
    await press('Save changes');
    await waitFor(() => expect(onSaid).toHaveBeenCalled());
    expect(entries()).toEqual([
      {
        kind: 'holding',
        recordId: record.id,
        values: { value: '9000000' },
        shown: { value: record.values.value },
      },
    ]);
    expect(onSaid.mock.calls[0]?.[1]).toBe(
      `Holding changed: ${record.title}. Value at Jun 30, 2026 from $${before} to $9,000,000.`,
    );
  });

  it('empties a field that is emptied', async () => {
    const record = sponsorNamed('Example Growth Partners');
    Object.assign(record.values, { description: 'A made-up manager.' });
    await open({ kind: 'sponsor', record });
    await userEvent.clear(input('Description'));
    await press('Save changes');
    await waitFor(() => expect(entries()).toHaveLength(1));
    expect(entries()[0]).toMatchObject({ values: { description: null } });
  });

  it('starts the figures of another date from none, and brings them back with the date', async () => {
    const record = structuredClone(holding());
    await open({ kind: 'holding', record });
    const shown = (): string[] =>
      ['Cost', 'Value'].map((label) => (input(label) as HTMLInputElement).value);
    const date = (value: string): void => {
      fireEvent.change(input('As of'), { target: { value } });
    };
    const before = shown();
    expect(before).not.toContain('');
    date('2026-12-31');
    expect(shown()).toEqual(['', '']);
    expect(under('As of')).toContain('stay on record. Give the ones at this date.');
    expect(under('Cost')).not.toContain('Was');
    // What the holding is stays in the form: only its figures are of a date.
    expect(input('Company')).toHaveValue(record.values.company);
    date(record.values.asOf ?? '');
    expect(shown()).toEqual(before);

    date('2026-12-31');
    fireEvent.change(input('Value'), { target: { value: '9,000,000' } });
    await press('Save changes');
    await waitFor(() => expect(onSaid).toHaveBeenCalled());
    expect(entries()).toEqual([
      {
        kind: 'holding',
        recordId: record.id,
        values: { asOf: '2026-12-31', value: '9000000' },
        // The value at the date it was opened at is another one.
        shown: { asOf: record.values.asOf },
      },
    ]);
    expect(onSaid.mock.calls[0]?.[1]).toBe(
      `Holding changed: ${record.title}. Value at Dec 31, 2026 from no value to $9,000,000.`,
    );
  });

  it('shows what someone else made of it meanwhile, before it writes over that', async () => {
    const record = holding();
    await open({ kind: 'holding', record: structuredClone(record) });
    fireEvent.change(input('Value'), { target: { value: '9,000,000' } });
    Object.assign(record.values, { value: '8500000.00' });
    const message = 'Someone changed this after the form was opened. Look at what it is now.';
    api.once(/entries$/, () => ({
      status: 412,
      body: {
        type: 'about:blank',
        title: 'Precondition failed',
        status: 412,
        code: 'stale-row-version',
        request_id: 'req-1',
        errors: [{ path: 'values.value', message }],
      },
    }));
    await press('Save changes');
    await waitFor(() => expect(under('Value')).toContain(message));
    expect(under('Value')).toContain('Was $8,500,000.');
    expect(input('Value')).toHaveValue('9,000,000');
    await press('Save changes');
    await waitFor(() => expect(onSaid).toHaveBeenCalled());
    expect(entries()[1]).toMatchObject({
      values: { value: '9000000' },
      shown: { value: '8500000.00' },
    });
  });

  it('says that nothing is changed yet, and sends nothing', async () => {
    await open({ kind: 'holding', record: holding() });
    await press('Save changes');
    expect(screen.getByTestId('panel-refusal')).toHaveTextContent('Nothing is changed yet.');
    expect(entries()).toEqual([]);
  });

  it('asks why a locked value changes, once the API says that it is locked', async () => {
    api.signIn(['approver']);
    const locked = structuredClone(api.records('mark')[1]);
    if (locked === undefined) throw new Error('no value on record');
    await open({ kind: 'mark', record: locked });
    fireEvent.change(input('Value'), { target: { value: '7,500,000' } });
    expect(screen.queryByLabelText(/^Reason/)).toBeNull();
    await press('Save changes');
    const reason = await screen.findByLabelText(/^Reason/);
    expect(reason).toHaveFocus();
    expect(reason.closest('.fui-Field')).toHaveTextContent('Say why the locked value changes.');
    await press('Save changes');
    expect(entries()).toHaveLength(1);
    await userEvent.type(reason, 'The audited statement arrived');
    await press('Save changes');
    await waitFor(() => expect(onSaid).toHaveBeenCalled());
    expect(entries()[1]).toEqual({
      kind: 'mark',
      recordId: locked.id,
      values: { value: '7500000' },
      shown: { value: locked.values.value },
      reason: 'The audited statement arrived',
    });
  });

  it('says who may change a locked value to someone who may not, and keeps what was typed', async () => {
    const locked = api.records('mark')[1];
    if (locked === undefined) throw new Error('no value on record');
    await open({ kind: 'mark', record: locked });
    fireEvent.change(input('Value'), { target: { value: '7,500,000' } });
    await press('Save changes');
    await waitFor(() =>
      expect(screen.getByTestId('panel-refusal')).toHaveTextContent(
        'An approver does that, with a reason.',
      ),
    );
    expect(input('Value')).toHaveValue('7,500,000');
    expect(onSaid).not.toHaveBeenCalled();
    expect(onClosed).not.toHaveBeenCalled();
  });
});

describe('a figure that looks like a slip', () => {
  const RATE = 'US dollars for one unit';
  const doubt =
    'This says that one EUR was worth 0.92 US dollars. It looks like how many EUR one US dollar bought: if it is, write 1 divided by it.';
  const sent = { date: '2025-03-31', currency: 'EUR' };
  /** The API asks about the next one that is sent. */
  const asks = (): void =>
    api.once(/\/book\/entries$/, () => ({
      status: 422,
      body: {
        type: 'about:blank',
        title: 'Not done yet',
        status: 422,
        detail: doubt,
        request_id: 'r',
        errors: [
          { path: 'values.dollars', message: doubt },
          { path: 'confirmed', message: 'If it is right as it is, save it as typed.' },
        ],
      },
    }));
  const asTyped = (): HTMLElement | null =>
    screen.queryByRole('button', { name: 'Save it as typed' });
  const openOne = async (): Promise<void> => {
    await open({ kind: 'exchange_rate', begin: sent });
    fireEvent.change(input(RATE), { target: { value: '0.92' } });
    expect(asTyped()).toBeNull();
    asks();
    await press('Add exchange rate');
    await waitFor(() => expect(asTyped()).not.toBeNull());
  };

  it('is asked about beside its field, and saved as it is by one button alone', async () => {
    await openOne();
    expect(under(RATE)).toContain(doubt);
    expect(input(RATE)).toHaveFocus();
    const foot = screen.getByTestId('panel-refusal');
    expect(foot).toHaveTextContent('Nothing was saved: 1 field needs another look.');
    expect(foot).toHaveTextContent('If it is right as it is, save it as typed.');
    // Written out in full once the person leaves the field, it says the same and is asked as before.
    await leave();
    expect(input(RATE)).toHaveValue('0.9200');
    expect(under(RATE)).toContain(doubt);
    expect(asTyped()).not.toBeNull();
    // The Enter key once more says nothing of whether it is right: it is asked again.
    asks();
    fireEvent.submit(screen.getByRole('form'));
    await waitFor(() => expect(entries()).toHaveLength(2));
    await waitFor(() => {
      expect(asTyped()).not.toBeNull();
      expect(asTyped()).not.toHaveAttribute('aria-disabled', 'true');
    });
    expect(onSaid).not.toHaveBeenCalled();
    await press('Save it as typed');
    await waitFor(() => expect(onSaid).toHaveBeenCalledWith('good', expect.any(String)));
    const values = { ...sent, dollars: '0.92' };
    expect(entries()).toEqual([
      { kind: 'exchange_rate', values },
      { kind: 'exchange_rate', values },
      { kind: 'exchange_rate', values, confirmed: true },
    ]);
  });

  it('is a figure like any other once it is corrected', async () => {
    await openOne();
    fireEvent.change(input(RATE), { target: { value: '1.087' } });
    expect(asTyped()).toBeNull();
    expect(under(RATE)).not.toContain(doubt);
    await press('Add exchange rate');
    await waitFor(() => expect(onSaid).toHaveBeenCalledWith('good', expect.any(String)));
    expect(entries()[1]).toEqual({
      kind: 'exchange_rate',
      values: { ...sent, dollars: '1.087' },
    });
  });
});

describe('what becomes of what was typed', () => {
  const typeName = (): void => {
    fireEvent.change(input('Name'), { target: { value: 'Trial Dune Capital' } });
  };

  it('closes at once when nothing was typed', async () => {
    await open({ kind: 'client' });
    await press('Cancel');
    await waitFor(() => expect(onClosed).toHaveBeenCalled());
  });

  it('asks before it is lost, and goes on where the person was', async () => {
    await open({ kind: 'client' });
    typeName();
    act(() => input('Name').focus());
    await userEvent.keyboard('{Escape}');
    expect(screen.getByTestId('panel-refusal')).toHaveTextContent('What you typed is not saved.');
    expect(screen.getByRole('button', { name: 'Keep typing' })).toHaveFocus();
    await press('Keep typing');
    expect(input('Name')).toHaveFocus();
    expect(input('Name')).toHaveValue('Trial Dune Capital');
    expect(onClosed).not.toHaveBeenCalled();
    await press('Close');
    await press('Close without saving');
    await waitFor(() => expect(onClosed).toHaveBeenCalled());
    expect(entries()).toEqual([]);
  });

  it.each([
    ['Value', '4400000', '4,400,000'],
    ['Currency', 'eur', 'EUR'],
  ])(
    'goes on asking when the field it was asked from is tidied: %s',
    async (label, typed, tidy) => {
      await open({ kind: 'mark' });
      await userEvent.type(input(label), typed);
      await userEvent.keyboard('{Escape}');
      // A list that is open takes the first Escape.
      if (screen.queryByRole('button', { name: 'Keep typing' }) === null)
        await userEvent.keyboard('{Escape}');
      expect(screen.getByRole('button', { name: 'Keep typing' })).toHaveFocus();
      await press('Keep typing');
      expect(input(label)).toHaveFocus();
      expect(input(label)).toHaveValue(tidy);
      expect(onClosed).not.toHaveBeenCalled();
    },
  );

  it('keeps it when no answer comes back, and does not say that nothing was saved', async () => {
    const UNKNOWN =
      'No answer came back, so it is not known whether that was done. Try again when the portal answers: nothing is added twice.';
    const before = api.records('client').length;
    api.lose(/\/book\/entries$/);
    await open({ kind: 'client' });
    typeName();
    await press('Add client');
    await waitFor(() => expect(screen.getByTestId('panel-refusal')).toHaveTextContent(UNKNOWN));
    expect(input('Name')).toHaveValue('Trial Dune Capital');
    // It was saved, only nobody heard of it: sent again it is the same record.
    expect(api.records('client')).toHaveLength(before + 1);
    await press('Add client');
    await waitFor(() => expect(onSaid).toHaveBeenCalled());
    expect(api.records('client')).toHaveLength(before + 1);
    // Under the same key, so the portal answers what the first one did.
    const keys = vi
      .mocked(globalThis.fetch)
      .mock.calls.filter(([url]) => url === '/api/v1/book/entries')
      .map(([, init]) => new Headers(init?.headers).get('idempotency-key'));
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it('says so on the page when the form is closed by then', async () => {
    const answer = api.hold(/\/book\/entries$/);
    api.lose(/\/book\/entries$/);
    renderWithQuery(<RecordButton kind="client" onSaid={onSaid} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add client' }));
    const form = within(await screen.findByRole('dialog'));
    typeName();
    await userEvent.click(form.getByRole('button', { name: 'Add client' }));
    await press('Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(onSaid).not.toHaveBeenCalled();
    await act(answer);
    expect(onSaid.mock.calls).toEqual([
      [
        'bad',
        'Add client. No answer came back, so it is not known whether that was done. Try again when the portal answers: nothing is added twice.',
      ],
    ]);
  });

  it('says on the page what came of it when the panel was closed before the answer', async () => {
    let refuse: () => void = () => undefined;
    api.once(
      /\/book\/entries$/,
      () =>
        new Promise((resolve) => {
          refuse = () =>
            resolve({
              status: 409,
              body: {
                type: 'about:blank',
                title: 'Conflict',
                status: 409,
                detail: 'Someone else changed this record first.',
                request_id: 'test',
              },
            });
        }),
    );
    await open({ kind: 'client' });
    typeName();
    await press('Add client');
    await press('Close');
    await waitFor(() => expect(onClosed).toHaveBeenCalled());
    cleanup();
    act(() => refuse());
    await waitFor(() => expect(onSaid).toHaveBeenCalled());
    expect(onSaid.mock.calls[0]?.[0]).toBe('bad');
    expect(onSaid.mock.calls[0]?.[1]).toContain('Someone else changed this record first.');
  });

  it('does not say that it is on record while it waits for someone who may see it', async () => {
    api.once(/\/book\/entries$/, () => {
      const answer = api.answer('POST', '/api/v1/book/entries', {
        kind: 'client',
        values: { client: 'Trial Dune Capital' },
      });
      return { status: 201, body: { ...(answer?.body as object), rows: [] } };
    });
    await open({ kind: 'client' });
    typeName();
    await press('Add client');
    await waitFor(() => expect(onSaid).toHaveBeenCalled());
    expect(onSaid.mock.calls[0]?.[1]).toContain('not on record yet');
  });
});

describe('a form with many fields', () => {
  const part = (label: string): HTMLDetailsElement => {
    const found = screen.getByText(label, { selector: 'summary' }).closest('details');
    if (found === null) throw new Error(`no part called ${label}`);
    return found;
  };
  const PARTS = [
    'The class',
    'What we hold',
    'In a sale',
    'Dividend or interest',
    'Conversion or exercise',
    'Where it stands',
  ];
  const openParts = (): string[] => PARTS.filter((label) => part(label).open);
  const choose = async (label: string, option: string): Promise<void> => {
    await userEvent.click(input(label));
    await userEvent.click(await screen.findByRole('option', { name: option }));
  };
  const ALWAYS = ['The class', 'What we hold', 'Where it stands'];

  it('opens the parts that count for the type that is chosen, and folds the others', async () => {
    await open({ kind: 'security' });
    expect(openParts()).toEqual(ALWAYS);
    await choose('Type', 'Preferred');
    expect(openParts()).toEqual(PARTS);
    await choose('Type', 'Warrant');
    expect(openParts()).toEqual([
      'The class',
      'What we hold',
      'Conversion or exercise',
      'Where it stands',
    ]);
    await choose('Type', 'Common');
    expect(openParts()).toEqual(ALWAYS);
  });

  it('says what the chosen value of a list means, and what it was once it is changed', async () => {
    await open({ kind: 'security' });
    await choose('Type', 'Warrant');
    expect(input('Type')).toHaveAccessibleDescription(
      'A right to buy shares of a class at a fixed price until an expiry date.',
    );
    await choose('Type', 'Common');
    expect(input('Type')).toHaveAccessibleDescription(/^Ordinary shares with no preference/);
  });

  it('opens the parts of the type that the page has settled, and does not ask for it', async () => {
    const fixed = { securityClass: 'Series B Preferred', securityType: 'security_type.preferred' };
    await open({ kind: 'security', fixed });
    expect(screen.queryByLabelText('Type')).toBeNull();
    expect(openParts()).toEqual(PARTS);
  });

  it('needs what the page has to be told, and says under it what the page says of it', async () => {
    const fixed = {
      investmentNumber: 'INV-0012',
      securityClass: 'Series B Preferred',
      securityType: 'security_type.preferred',
    };
    const asks = { termsFrom: 'The day the terms changed.' };
    await open({ kind: 'security', title: 'Add new terms', fixed, asks });
    expect(input('Terms from')).toBeRequired();
    expect(under('Terms from')).toBe('Terms from*The day the terms changed.');
    fireEvent.change(input('Dividend or interest rate'), { target: { value: '9' } });
    await press('Add new terms');
    expect(entries()).toEqual([]);
    expect(under('Terms from')).toContain('This is needed.');
    fireEvent.change(input('Terms from'), { target: { value: '2025-06-30' } });
    await press('Add new terms');
    await waitFor(() => expect(entries()).toHaveLength(1));
  });

  it('keeps a part as the person left it, and one that holds something open', async () => {
    await open({ kind: 'security' });
    await userEvent.click(screen.getByText('In a sale'));
    expect(part('In a sale').open).toBe(true);
    await choose('Type', 'Common');
    expect(part('In a sale').open).toBe(true);
    fireEvent.change(input('Dividend or interest rate'), { target: { value: '8%' } });
    expect(part('Dividend or interest').open).toBe(true);
    await userEvent.click(screen.getByText('The class'));
    expect(part('The class').open).toBe(false);
  });

  it('begins at a field of a part that would be folded', async () => {
    renderWithQuery(
      <RecordPanel kind="security" beginAt="dayCount" onSaid={onSaid} onClosed={onClosed} />,
    );
    await screen.findByRole('dialog');
    await waitFor(() => expect(input('Day count')).toHaveFocus());
    expect(part('Dividend or interest').open).toBe(true);
  });

  it('opens a part again that holds what needs another look', async () => {
    await open({ kind: 'security' });
    fireEvent.change(input('Conversion ratio'), { target: { value: 'about two' } });
    await userEvent.click(screen.getByText('Conversion or exercise'));
    expect(part('Conversion or exercise').open).toBe(false);
    await userEvent.click(screen.getByText('The class'));
    await press('Add security');
    expect(part('The class').open).toBe(true);
    expect(part('Conversion or exercise').open).toBe(true);
    expect(entries()).toEqual([]);
    await waitFor(() => expect(input('Investment number')).toHaveFocus());
    // Put right, the part does not shut under the hands of whoever is typing in it.
    fireEvent.change(input('Conversion ratio'), { target: { value: '2' } });
    expect(part('Conversion or exercise').open).toBe(true);
  });
});
