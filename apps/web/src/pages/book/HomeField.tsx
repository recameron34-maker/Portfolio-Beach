import { useState } from 'react';
import type { ReactNode } from 'react';
import { useQueries } from '@tanstack/react-query';
import { Combobox, Field, Option, OptionGroup } from '@fluentui/react-components';
import type { BookKind, BookRecord } from '@pb/contracts';
import { normalizeName } from '@pb/validation';
import { NEVER_TYPED } from '../../lib/never-typed.js';
import { everyRecordQuery } from './api.js';
import type { Home } from './held-files.js';

/** The lists a document's record is chosen from, in the order they are shown. */
const LISTS: readonly {
  kind: Home['kind'];
  records: BookKind;
  label: string;
  /** What stands under a name, and tells two of one name apart. */
  detail: string;
}[] = [
  { kind: 'deal', records: 'deal', label: 'Deals', detail: 'company' },
  { kind: 'position', records: 'holding', label: 'Investments', detail: 'investmentNumber' },
  { kind: 'fund', records: 'fund', label: 'Sponsor funds', detail: 'sponsor' },
];

/** As many of each list as a person reads down; typing another letter finds the rest. */
const MOST_SHOWN = 20;

interface Entry extends Home {
  detail: string | null;
  sought: string;
}

const entryOf = (list: (typeof LISTS)[number], { id, title, values }: BookRecord): Entry => {
  const detail = values[list.detail] ?? null;
  return {
    kind: list.kind,
    id,
    name: title,
    detail: detail === title ? null : detail,
    sought: normalizeName(`${title} ${detail ?? ''}`),
  };
};

/** One list as it is offered: those of its records that go by what is typed. */
function Matches({ label, entries }: { label: string; entries: readonly Entry[] }): ReactNode {
  return (
    <OptionGroup label={label}>
      {entries.map(({ id, name, detail }) => (
        <Option key={id} value={id} text={`${NEVER_TYPED}${name}`}>
          <span className="pb-document-option">
            {name}
            {detail === null ? null : <span className="pb-cell-sub">{detail}</span>}
          </span>
        </Option>
      ))}
    </OptionGroup>
  );
}

/**
 * What a document is about: a deal, an investment or a sponsor's fund, chosen by its name from
 * those on record that the person may open. Emptied, it is about none of them.
 */
export function HomeField({
  label,
  name,
  hint,
  value,
  disabled = false,
  onChange,
}: {
  label?: string;
  /** What a screen reader calls the field where no label stands beside it. */
  name?: string;
  hint?: string | undefined;
  value: Home | null;
  disabled?: boolean;
  onChange: (home: Home | null) => void;
}): ReactNode {
  const [open, setOpen] = useState(false);
  /** What stands in the field while it is typed in; null while it shows the one chosen. */
  const [typed, setTyped] = useState<string | null>(null);
  const lists = useQueries({
    queries: LISTS.map(({ records }) => ({ ...everyRecordQuery(records), enabled: open })),
  });
  const sought = normalizeName(typed ?? '');
  const matching = LISTS.map((list, at) => ({
    label: list.label,
    entries: open
      ? (lists[at]?.data ?? [])
          .map((record) => entryOf(list, record))
          .filter((entry) => entry.sought.includes(sought))
      : [],
  })).filter(({ entries }) => entries.length > 0);

  const choose = (home: Home | null): void => {
    setTyped(null);
    onChange(home);
  };
  const failed = open && lists.some((list) => list.isError);
  const said = failed
    ? 'What is on record could not be read. Try again in a moment.'
    : !open || matching.length > 0
      ? null
      : lists.some((list) => list.isPending)
        ? 'Looking up what is on record.'
        : typed === null || typed.trim() === ''
          ? 'Nothing is on record yet.'
          : 'Nothing on record goes by these words.';
  return (
    <Field
      {...(label === undefined ? {} : { label })}
      {...(said === null
        ? hint === undefined
          ? {}
          : { hint }
        : { validationState: failed ? 'error' : 'none', validationMessage: said })}
    >
      <Combobox
        freeform
        disableAutoFocus
        placeholder="A deal, an investment or a fund"
        {...(name === undefined ? {} : { 'aria-label': name })}
        value={typed ?? value?.name ?? ''}
        // None is marked while words are typed: Fluent takes a marked one on the way out.
        selectedOptions={typed === null && value !== null ? [value.id] : []}
        disabled={disabled}
        open={open && matching.length > 0}
        onOpenChange={(_e, data) => setOpen(data.open)}
        onChange={(event) => {
          setOpen(true);
          setTyped(event.target.value);
        }}
        onBlur={() => {
          setOpen(false);
          if (typed?.trim() === '') choose(null);
          else setTyped(null);
        }}
        onOptionSelect={(_e, data) => {
          const one = matching
            .flatMap(({ entries }) => entries)
            .find(({ id }) => id === data.optionValue);
          if (one !== undefined) choose({ kind: one.kind, id: one.id, name: one.name });
        }}
        autoComplete="off"
        // Every key works in the field itself, so the arrow is no stop of its own on the way through.
        expandIcon={{ tabIndex: -1 }}
      >
        {matching.map(({ label: of, entries }) => (
          <Matches key={of} label={of} entries={entries.slice(0, MOST_SHOWN)} />
        ))}
      </Combobox>
    </Field>
  );
}
