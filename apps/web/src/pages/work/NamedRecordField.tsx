import { useState } from 'react';
import type { ReactNode } from 'react';
import { Combobox, Field, Option } from '@fluentui/react-components';
import { NEVER_TYPED } from '../../lib/never-typed.js';
import { matching } from './records.js';
import type { RecordChoice } from './records.js';
import './work.css';

/**
 * One record, found by the name somebody types among those given: the one way a page asks for it.
 * The lists they come from are asked for once somebody looks (`onAsk`), for they may be long.
 */
export function NamedRecordField({
  label,
  hint,
  placeholder,
  filterClass,
  choices,
  settled,
  value,
  onAsk,
  onChange,
}: {
  label: string;
  hint?: string | undefined;
  placeholder: string;
  /** The class of its control in a row of filters, which sizes its fields itself. */
  filterClass?: string | undefined;
  choices: readonly RecordChoice[];
  /** Whether the lists have been read, so a name that is not there is on none of them. */
  settled: boolean;
  value: Pick<RecordChoice, 'id' | 'name'> | null;
  onAsk: () => void;
  onChange: (value: RecordChoice | null) => void;
}): ReactNode {
  const [open, setOpen] = useState(false);
  /** What stands in the field while it is typed in; null while it shows the one chosen. */
  const [typed, setTyped] = useState<string | null>(null);
  const offered = matching(choices, typed ?? '');
  const said = !open || !settled || offered.length > 0 ? null : 'Nothing on record goes by that.';
  const choose = (choice: RecordChoice | null): void => {
    setTyped(null);
    onChange(choice);
  };
  return (
    <Field
      label={label}
      className={filterClass === undefined ? undefined : 'pb-field'}
      {...(said !== null
        ? { validationState: 'none' as const, validationMessage: said }
        : hint === undefined
          ? {}
          : { hint })}
    >
      <Combobox
        freeform
        disableAutoFocus
        inlinePopup
        className={filterClass}
        listbox={{ className: 'pb-work-choices' }}
        placeholder={placeholder}
        value={typed ?? value?.name ?? ''}
        selectedOptions={typed === null && value !== null ? [value.id] : []}
        open={open && offered.length > 0}
        onFocus={onAsk}
        onOpenChange={(_e, data) => {
          onAsk();
          setOpen(data.open);
        }}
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
          const choice = offered.find(({ id }) => id === data.optionValue);
          if (choice !== undefined) choose(choice);
        }}
        autoComplete="off"
        expandIcon={{ tabIndex: -1 }}
      >
        {offered.map((one) => (
          <Option key={one.id} value={one.id} text={`${NEVER_TYPED}${one.name}`}>
            <span className="pb-work-option">
              {one.name}
              <span className="pb-cell-sub">{one.what}</span>
            </span>
          </Option>
        ))}
      </Combobox>
    </Field>
  );
}
