import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Input, Label } from '@fluentui/react-components';
import { Field } from './ui.js';

/** The first keys of a year make days of the years 2, 20 and 202, which no list is asked for. */
const isWhole = (day: string): boolean => day === '' || day >= '1900';

/**
 * A day a list is narrowed by or judged on. The address keeps it; what is being typed stays in the
 * control until it is left, so a half-typed year is not put back to what the address says.
 */
export function DayFilter({
  label,
  day,
  onDay,
  id,
  className,
}: {
  label: string;
  day: string | undefined;
  /** The day chosen; empty when it was taken away. */
  onDay: (day: string) => void;
  id?: string;
  className?: string;
}): ReactNode {
  const own = useId();
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <Field>
      <Label htmlFor={id ?? own}>{label}</Label>
      <Input
        id={id ?? own}
        type="date"
        {...(className === undefined ? {} : { className })}
        value={typed ?? day ?? ''}
        onChange={(_e, d) => {
          setTyped(d.value);
          if (isWhole(d.value)) onDay(d.value);
        }}
        onBlur={() => setTyped(null)}
      />
    </Field>
  );
}
