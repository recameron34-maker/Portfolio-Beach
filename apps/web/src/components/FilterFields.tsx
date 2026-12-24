import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Button, Dropdown, Label, Option } from '@fluentui/react-components';
import { Filter16Regular } from '@fluentui/react-icons';
import type { FilterOption } from '../lib/filter-options.js';
import { Field } from './ui.js';

/** One filter of a list: a value of those the reader's own rows hold, or all of them. */
export function FilterField({
  label,
  all,
  options,
  value,
  onPick,
  id,
  className,
}: {
  label: string;
  /** What the control says while the filter is not set. */
  all: string;
  options: readonly FilterOption[];
  /** The value in the address; empty when the filter is not set. */
  value: string;
  /** Empty takes the filter away. */
  onPick: (value: string) => void;
  id?: string;
  className?: string;
}): ReactNode {
  const own = useId();
  const field = id ?? own;
  // A value from a shared address that none of this reader's rows holds.
  const words =
    value === '' ? all : (options.find((o) => o.value === value)?.label ?? 'Not in this view');
  return (
    <Field>
      <Label htmlFor={field}>{label}</Label>
      <Dropdown
        id={field}
        className={className}
        value={words}
        selectedOptions={[value]}
        onOptionSelect={(_e, d) => onPick(d.optionValue ?? '')}
      >
        <Option value="">{all}</Option>
        {options.map((o) => (
          <Option key={o.value} value={o.value}>
            {o.label}
          </Option>
        ))}
      </Dropdown>
    </Field>
  );
}

/** Filters behind one button that says how many of them are set, and what stands beside it. */
export function FoldedFilters({
  label = 'Filters',
  set,
  beside,
  children,
}: {
  label?: string;
  set: number;
  beside?: ReactNode;
  children: ReactNode;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <div className="pb-folded-filters">
        <Button
          icon={<Filter16Regular />}
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((was) => !was)}
        >
          {set === 0 ? label : `${label}, ${set} set`}
        </Button>
        {beside === undefined ? null : <span className="pb-folded-filters-end">{beside}</span>}
      </div>
      {open ? (
        <div id={id} className="pb-folded-filters-fields">
          {children}
        </div>
      ) : null}
    </>
  );
}
