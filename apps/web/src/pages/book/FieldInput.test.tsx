import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Field } from '@fluentui/react-components';
import type { BookKind } from '@pb/contracts';
import { bookField } from '@pb/validation';
import { mockBookApi } from '../../test/book-api.js';
import { renderWithQuery } from '../../test/render.js';
import { FieldInput } from './FieldInput.js';
import { readTyped } from './form-values.js';

const fieldOf = (kind: BookKind, key: string) => {
  const field = bookField(kind, key);
  if (field === undefined) throw new Error(`no field ${key}`);
  return field;
};

/** One field on its own, with what it holds shown beside it as it would travel. */
function Alone({
  kind,
  field: key,
  names,
  given = '',
  onDone,
}: {
  kind: BookKind;
  field: string;
  names?: readonly string[];
  /** What stands in the field when the form opens. */
  given?: string;
  onDone?: (typed: string) => void;
}): ReactNode {
  const field = fieldOf(kind, key);
  const [typed, setTyped] = useState(given);
  return (
    <>
      <Field label={field.label}>
        <FieldInput field={field} typed={typed} onTyped={setTyped} names={names} onDone={onDone} />
      </Field>
      <output>{JSON.stringify(readTyped(field, typed))}</output>
      <button type="button">After</button>
    </>
  );
}

const held = (): string => document.querySelector('output')?.textContent ?? '';

beforeEach(() => {
  mockBookApi();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const NAMES = [
  'Example Growth Partners III',
  'Sample Ridge Capital IV',
  'Trial Harbor Equity II',
] as const;

describe('a field that names a record', () => {
  it('keeps a new name as typed when the person goes on to the next field', async () => {
    const user = userEvent.setup();
    renderWithQuery(<Alone kind="holding" field="fund" names={NAMES} />);
    const input = screen.getByRole('combobox', { name: 'Sponsor fund' });
    await user.type(input, 'Example Growth');
    expect(await screen.findByRole('option', { name: NAMES[0] })).toBeDefined();
    await user.tab();
    expect(input).toHaveProperty('value', 'Example Growth');
    expect(held()).toBe('{"value":"Example Growth"}');
    // One stop for each field: the arrow that opens the list is for the pointer.
    expect(screen.getByRole('button', { name: 'Open' }).tabIndex).toBe(-1);
  });

  it('keeps a new name as typed when Enter is pressed with a longer one in the list', async () => {
    const user = userEvent.setup();
    renderWithQuery(<Alone kind="holding" field="fund" names={NAMES} />);
    const input = screen.getByRole('combobox', { name: 'Sponsor fund' });
    await user.type(input, 'Example Growth{Enter}');
    expect(input).toHaveProperty('value', 'Example Growth');
  });

  it('takes the one the person moves to, or presses', async () => {
    const user = userEvent.setup();
    const done = vi.fn();
    renderWithQuery(<Alone kind="holding" field="fund" names={NAMES} onDone={done} />);
    const input = screen.getByRole('combobox', { name: 'Sponsor fund' });
    await user.type(input, 'ridge');
    // Found anywhere in the name, and only the names that hold what is typed.
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([NAMES[1]]);
    await user.keyboard('{ArrowDown}{Enter}');
    expect(input).toHaveProperty('value', NAMES[1]);
    expect(done).toHaveBeenLastCalledWith(NAMES[1]);
    await user.clear(input);
    await user.type(input, 'trial');
    await user.click(screen.getByRole('option', { name: NAMES[2] }));
    expect(input).toHaveProperty('value', NAMES[2]);
  });

  it('opens no empty list when nothing on record holds what is typed', async () => {
    const user = userEvent.setup();
    renderWithQuery(<Alone kind="holding" field="fund" names={NAMES} />);
    const input = screen.getByRole('combobox', { name: 'Sponsor fund' });
    await user.type(input, 'Lagoon');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(input.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('a field that holds a figure or a date', () => {
  it('tidies an amount once the person leaves it, and says it is done', async () => {
    const user = userEvent.setup();
    const done = vi.fn();
    renderWithQuery(<Alone kind="holding" field="cost" onDone={done} />);
    const input = screen.getByRole('textbox', { name: 'Cost' });
    await user.type(input, '12500000');
    await user.tab();
    expect(input).toHaveProperty('value', '12,500,000');
    expect(done).toHaveBeenLastCalledWith('12,500,000');
  });

  it('says what a share and a multiple are counted in', () => {
    renderWithQuery(<Alone kind="holding" field="ownership" />);
    expect(screen.getByText('%')).toBeDefined();
  });

  it('does not take half a date for no date', () => {
    renderWithQuery(<Alone kind="holding" field="asOf" />);
    const input = screen.getByLabelText('As of');
    expect(input.getAttribute('type')).toBe('date');
    // The browser gives a half-typed date as no value at all, and says so only here.
    Object.defineProperty(input, 'validity', { value: { badInput: true }, configurable: true });
    fireEvent.blur(input);
    expect(held()).toBe('{"problem":"Give the whole date."}');
    expect(input).toHaveProperty('value', '');
  });
});

describe('a field that holds one of a list', () => {
  it('offers the terms of its list and an empty choice', async () => {
    const user = userEvent.setup();
    renderWithQuery(<Alone kind="holding" field="dealType" />);
    const list = screen.getByRole('combobox', { name: 'Deal type' });
    await waitFor(() => expect(list.textContent).toBe('Choose from the list'));
    await user.click(list);
    const options = screen.getAllByRole('option').map((option) => option.textContent);
    expect(options[0]).toBe('Not given');
    expect(options.length).toBeGreaterThan(2);
    await user.click(screen.getAllByRole('option')[1] ?? list);
    expect(held()).toMatch(/^\{"value":"deal_type\./);
  });

  it('offers of the stages of a deal only those it can be brought in at', async () => {
    const user = userEvent.setup();
    renderWithQuery(<Alone kind="deal" field="stage" />);
    const list = screen.getByRole('combobox', { name: 'Stage' });
    await waitFor(() => expect(list.textContent).toBe('Choose from the list'));
    await user.click(list);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Not given',
      'Sourced',
      'Screening',
      'Prescreen',
      'Diligence',
      'IC',
      'Passed',
    ]);
  });

  it('says under a value of a list what it means, where the list says so', async () => {
    renderWithQuery(<Alone kind="security" field="participation" />);
    const input = screen.getByRole('combobox', { name: 'Participation' });
    await userEvent.click(input);
    // It is found and read by its name, and its meaning is read after it.
    const capped = await screen.findByRole('option', { name: 'Capped participation' });
    expect(capped).toHaveAccessibleDescription(
      'After its preference the class shares what is left with common, up to a cap.',
    );
    expect(capped).toHaveTextContent('shares what is left with common, up to a cap.');
    await userEvent.click(capped);
    expect(input).toHaveTextContent('Capped participation');
    expect(input).not.toHaveTextContent('up to a cap');
    expect(held()).toBe('{"value":"participation.capped"}');
    cleanup();
    // Another list is as it was.
    renderWithQuery(<Alone kind="holding" field="dealType" />);
    await userEvent.click(screen.getByRole('combobox'));
    const [, first] = await screen.findAllByRole('option');
    expect(first).not.toHaveAccessibleDescription();
  });

  it('offers the usual currencies by code and name, and takes any other code', async () => {
    const user = userEvent.setup();
    renderWithQuery(<Alone kind="holding" field="currency" />);
    const input = screen.getByRole('combobox', { name: 'Currency' });
    await user.click(input);
    await user.click(screen.getByRole('option', { name: /USD, US Dollar/ }));
    expect(held()).toBe('{"value":"USD"}');
    await user.clear(input);
    await user.type(input, 'nzd');
    await user.tab();
    expect(input).toHaveProperty('value', 'NZD');
  });

  it('offers the whole list to whoever opens it over an answer, until they type', async () => {
    const user = userEvent.setup();
    renderWithQuery(<Alone kind="deal" field="currency" given="USD" />);
    const input = screen.getByRole('combobox', { name: 'Currency' });
    const offeredNow = (): (string | null)[] =>
      screen.queryAllByRole('option').map((option) => option.textContent);
    await user.click(input);
    expect(offeredNow()).toEqual(
      expect.arrayContaining(['USD, US Dollar', 'EUR, Euro', 'GBP, British Pound']),
    );
    await user.click(screen.getByRole('option', { name: 'EUR, Euro' }));
    expect(held()).toBe('{"value":"EUR"}');
    // The same again over the new answer; from the first letter on it is a search as before.
    await user.click(input);
    expect(offeredNow()).toContain('USD, US Dollar');
    await user.clear(input);
    await user.type(input, 'GB');
    expect(offeredNow()).toEqual(['GBP, British Pound']);
  });

  it('offers the countries by name, and takes a code', async () => {
    const user = userEvent.setup();
    renderWithQuery(<Alone kind="company" field="headOfficeCountry" />);
    const input = screen.getByRole('combobox', { name: 'Head office country' });
    await user.type(input, 'germ');
    await user.click(screen.getByRole('option', { name: 'Germany' }));
    expect(held()).toBe('{"value":"DE"}');
    await user.clear(input);
    await user.type(input, 'uk');
    await user.tab();
    expect(input).toHaveProperty('value', 'United Kingdom');
  });

  it('gives a long text room', () => {
    renderWithQuery(<Alone kind="company" field="description" />);
    expect(screen.getByRole('textbox').tagName).toBe('TEXTAREA');
  });
});
