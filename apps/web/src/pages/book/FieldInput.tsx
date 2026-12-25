import { useId, useMemo, useState } from 'react';
import type { ReactNode, SyntheticEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Combobox, Dropdown, Input, Option, Textarea } from '@fluentui/react-components';
import type { InputProps } from '@fluentui/react-components';
import { COUNTRY_NAMES, normalizeName } from '@pb/validation';
import type { BookField } from '@pb/validation';
import { taxonomyQuery } from '../../app/queries.js';
import { labelOf } from '../../lib/format.js';
import { NEVER_TYPED } from '../../lib/never-typed.js';
import { offered } from '../../lib/offered.js';
import { termsOf } from '../pipeline/pipeline.js';
import { LONG_TEXTS, tidied } from './form-values.js';

/*
 * One input for one field of a record, by what the field holds (packages/validation/src/book/
 * kinds.ts). The forms and the questions a file asks both use it, so a date, a share or a name is
 * given the same way everywhere. It holds what was typed; form-values.ts says what that means.
 */

/** What a half-typed date stands for here: the browser gives it as no value at all. */
const UNFINISHED_DATE = 'unfinished';

export interface Suggestion {
  value: string;
  words: string;
  /** What a value of a list means, where the list says it. */
  means?: string | undefined;
}

/** Currencies offered by name; any other code can be typed. */
const CURRENCIES: readonly Suggestion[] = (() => {
  const names = new Intl.DisplayNames(['en'], { type: 'currency' });
  return ['USD', 'EUR', 'GBP', 'CHF', 'CAD', 'AUD', 'JPY', 'SEK', 'NOK', 'DKK'].map((code) => ({
    value: code,
    words: `${code}, ${names.of(code) ?? code}`,
  }));
})();

const COUNTRIES = COUNTRY_NAMES.map((name): Suggestion => ({ value: name, words: name }));

/** As many as a person reads down; typing another letter finds the rest. */
const MOST_SUGGESTED = 50;

/** A text field that suggests what is on record. What is typed stands: a new one is allowed. */
export function SuggestInput({
  typed,
  suggestions,
  placeholder,
  onTyped,
  onDone,
}: {
  typed: string;
  suggestions: readonly Suggestion[];
  placeholder?: string | undefined;
  onTyped: (typed: string) => void;
  onDone: (typed: string) => void;
}): ReactNode {
  const [open, setOpen] = useState(false);
  /** Whether anything was typed since the list was opened: before that, an answer is no search. */
  const [isSearch, setIsSearch] = useState(false);
  const known = useMemo(
    () => suggestions.map((one) => ({ ...one, sought: normalizeName(one.words) })),
    [suggestions],
  );
  const isAnswer = !isSearch && known.some((one) => one.value === typed);
  const sought = isAnswer ? '' : normalizeName(typed);
  const matching = known.filter((one) => one.sought.includes(sought)).slice(0, MOST_SUGGESTED);
  return (
    <Combobox
      freeform
      disableAutoFocus
      inlinePopup
      {...(placeholder === undefined ? {} : { placeholder })}
      value={typed}
      selectedOptions={[]}
      open={open && matching.length > 0}
      onOpenChange={(_e, data) => {
        setOpen(data.open);
        setIsSearch(false);
      }}
      onChange={(event) => {
        setIsSearch(true);
        onTyped(event.target.value);
      }}
      onBlur={(event) => onDone(event.target.value)}
      onOptionSelect={(_e, data) => {
        if (data.optionValue === undefined) return;
        onTyped(data.optionValue);
        onDone(data.optionValue);
      }}
      autoComplete="off"
      // Every key works in the field itself, so the arrow is no stop of its own on the way through.
      expandIcon={{ tabIndex: -1 }}
    >
      {matching.map((one) => (
        <Option key={one.value} value={one.value} text={`${NEVER_TYPED}${one.words}`}>
          {one.words}
        </Option>
      ))}
    </Combobox>
  );
}

/** One value of a written list, or none. */
function ChoiceInput({
  typed,
  choices,
  onTyped,
}: {
  typed: string;
  choices: readonly Suggestion[];
  onTyped: (typed: string) => void;
}): ReactNode {
  const id = useId();
  const chosen = choices.find((one) => one.value === typed);
  return (
    <Dropdown
      placeholder="Choose from the list"
      value={chosen?.words ?? (typed === '' ? '' : labelOf(typed))}
      selectedOptions={typed === '' ? [] : [typed]}
      onOptionSelect={(_e, data) => onTyped(data.optionValue ?? '')}
    >
      <Option value="" text="">
        Not given
      </Option>
      {choices.map(({ value, words, means }) =>
        means === undefined ? (
          <Option key={value} value={value} text={words}>
            {words}
          </Option>
        ) : (
          // Its name stays its label; what it means is read after it.
          <Option
            key={value}
            value={value}
            text={words}
            aria-label={words}
            aria-describedby={`${id}-${value}`}
          >
            <span>
              {words}
              <span id={`${id}-${value}`} className="pb-cell-sub">
                {means}
              </span>
            </span>
          </Option>
        ),
      )}
    </Dropdown>
  );
}

const YES_NO: readonly Suggestion[] = [
  { value: 'true', words: 'Yes' },
  { value: 'false', words: 'No' },
];

function TermInput({
  domain,
  ...rest
}: {
  domain: string;
  typed: string;
  onTyped: (typed: string) => void;
}): ReactNode {
  const taxonomy = useQuery(taxonomyQuery);
  const choices = offered(termsOf(taxonomy.data, domain), rest.typed).map((t) => ({
    value: t.code,
    words: t.label,
    means: t.plainWords,
  }));
  return <ChoiceInput {...rest} choices={choices} />;
}

/** The units a share and a multiple are typed in, beside the figure. */
const UNITS: Partial<Record<BookField['type'], string>> = { percent: '%', multiple: 'x' };
const DIGITS: ReadonlySet<BookField['type']> = new Set([
  'amount',
  'signed',
  'percent',
  'multiple',
  'quantity',
  'count',
  'year',
]);

const NO_NAMES: readonly string[] = [];

/** The input for a field. It takes its label, hint and message from the Field it stands in. */
export function FieldInput({
  field,
  typed,
  names,
  onTyped,
  onDone,
}: {
  field: BookField;
  typed: string;
  /** What the field usually names, offered as it is typed in; undefined for one that offers nothing. */
  names?: readonly string[] | undefined;
  onTyped: (typed: string) => void;
  /** The person is done with the field: it was left, Enter was pressed or a value was chosen. */
  onDone?: ((typed: string) => void) | undefined;
}): ReactNode {
  const suggestions = useMemo(
    () => (names ?? NO_NAMES).map((name): Suggestion => ({ value: name, words: name })),
    [names],
  );
  const isDate = field.type === 'date' || field.type === 'quarter_end';
  const choose = (value: string): void => {
    onTyped(value);
    onDone?.(value);
  };
  if (field.type === 'term')
    return <TermInput domain={field.domain ?? ''} typed={typed} onTyped={choose} />;
  if (field.type === 'flag') return <ChoiceInput typed={typed} choices={YES_NO} onTyped={choose} />;
  if (field.type === 'name' || (field.type === 'text' && names !== undefined))
    return (
      <SuggestInput
        typed={typed}
        suggestions={suggestions}
        onTyped={onTyped}
        onDone={(text) => onDone?.(text)}
      />
    );
  const finish = (input: HTMLInputElement | HTMLTextAreaElement): void => {
    if (isDate && input.validity.badInput) {
      choose(UNFINISHED_DATE);
      return;
    }
    if (isDate && typed === UNFINISHED_DATE) return;
    const text = tidied(field, input.value);
    if (text !== typed) onTyped(text);
    onDone?.(text);
  };
  if (field.type === 'currency')
    return (
      <SuggestInput
        placeholder="Choose or type a code"
        typed={typed}
        suggestions={CURRENCIES}
        onTyped={onTyped}
        onDone={(text) => choose(tidied(field, text))}
      />
    );
  if (field.type === 'country')
    return (
      <SuggestInput
        placeholder="Choose or type a country"
        typed={typed}
        suggestions={COUNTRIES}
        onTyped={onTyped}
        onDone={(text) => choose(tidied(field, text))}
      />
    );
  if (LONG_TEXTS.has(field.key))
    return (
      <Textarea
        value={typed}
        rows={4}
        resize="vertical"
        onChange={(_e, data) => onTyped(data.value)}
        onBlur={(event) => finish(event.currentTarget)}
      />
    );
  const unit = UNITS[field.type];
  const props: InputProps = {
    value: isDate && typed === UNFINISHED_DATE ? '' : typed,
    autoComplete: 'off',
    onChange: (_e, data) => onTyped(data.value),
    onBlur: (event: SyntheticEvent<HTMLInputElement>) => finish(event.currentTarget),
    onKeyDown: (event) => {
      if (event.key === 'Enter') finish(event.currentTarget);
    },
  };
  if (isDate) return <Input {...props} type="date" />;
  if (field.type === 'email') return <Input {...props} type="email" />;
  return (
    <Input
      {...props}
      {...(DIGITS.has(field.type) && field.counts !== 'ratio'
        ? { inputMode: 'decimal' as const }
        : {})}
      {...(unit === undefined ? {} : { contentAfter: unit })}
    />
  );
}
