import { useId } from 'react';
import type { ReactNode } from 'react';
import {
  Button,
  Dropdown,
  Field as FluentField,
  Input,
  Option,
  Textarea,
} from '@fluentui/react-components';
import { SecondPerson } from '../../components/SecondPerson.js';
import { RowsSkeleton, Card, SectionHeader } from '../../components/ui.js';

/*
 * The pieces the forms of a deal are made of: each names what is missing under its field once
 * somebody tried to send it, and says beside the command why it cannot be sent.
 */

/** What is wrong with a field, said once it was tried; null when nothing is. */
const problem = (
  wrong: string | null | undefined,
  hint: string | undefined,
): { validationState: 'error'; validationMessage: string } | { hint?: string } =>
  typeof wrong === 'string'
    ? { validationState: 'error', validationMessage: wrong }
    : hint === undefined
      ? {}
      : { hint };

interface FieldProps {
  label: string;
  isRequired?: boolean;
  hint?: string | undefined;
  wrong?: string | null | undefined;
  value: string;
  onChange: (value: string) => void;
}

export function TextField({
  label,
  isRequired = false,
  hint,
  wrong,
  value,
  onChange,
  type = 'text',
  isDecimal = false,
}: FieldProps & { type?: 'text' | 'date'; isDecimal?: boolean }): ReactNode {
  return (
    <FluentField label={label} required={isRequired} {...problem(wrong, hint)}>
      <Input
        type={type}
        value={value}
        {...(isDecimal ? { inputMode: 'decimal' as const } : {})}
        onChange={(_e, d) => onChange(d.value)}
      />
    </FluentField>
  );
}

export function LongField({
  label,
  isRequired = false,
  hint,
  wrong,
  value,
  onChange,
  rows,
}: FieldProps & { rows?: number }): ReactNode {
  return (
    <FluentField
      className="pb-pipe-span-2"
      label={label}
      required={isRequired}
      {...problem(wrong, hint)}
    >
      <Textarea
        value={value}
        resize="vertical"
        {...(rows === undefined ? {} : { rows })}
        onChange={(_e, d) => onChange(d.value)}
      />
    </FluentField>
  );
}

export function ChoiceField({
  label,
  isRequired = false,
  hint,
  wrong,
  value,
  onChange,
  options,
  placeholder = 'Choose',
}: FieldProps & {
  options: readonly { value: string; text: string }[];
  placeholder?: string;
}): ReactNode {
  return (
    <FluentField label={label} required={isRequired} {...problem(wrong, hint)}>
      <Dropdown
        placeholder={placeholder}
        value={options.find((o) => o.value === value)?.text ?? ''}
        selectedOptions={value === '' ? [] : [value]}
        onOptionSelect={(_e, d) => onChange(d.optionValue ?? '')}
      >
        {options.map((o) => (
          <Option key={o.value} value={o.value} text={o.text}>
            {o.text}
          </Option>
        ))}
      </Dropdown>
    </FluentField>
  );
}

/**
 * A form of a deal's page. A person it is closed to for good sees its command and why, and no
 * field to fill in for nothing.
 */
export function DealForm({
  label,
  testId,
  command,
  closed = null,
  waits = null,
  own,
  isBusy,
  onSend,
  beside,
  children,
}: {
  label: string;
  testId: string;
  command: string;
  /** Why this person never sends it, or null. */
  closed?: string | null;
  /** Why it cannot be sent now, or null. */
  waits?: string | null;
  /** Where it waits for somebody else: what an owner who works alone is told in its place. */
  own?: string;
  isBusy: boolean;
  onSend: () => void;
  /** Another command beside it. */
  beside?: ReactNode;
  children?: ReactNode;
}): ReactNode {
  const reasonId = useId();
  const why = closed ?? waits;
  return (
    <form
      noValidate
      className={closed === null ? 'pb-pipe-form' : 'pb-actions pb-pipe-gap'}
      data-testid={testId}
      aria-label={label}
      onSubmit={(e) => {
        e.preventDefault();
        if (why === null && !isBusy) onSend();
      }}
    >
      {closed === null ? children : null}
      <div className="pb-actions pb-pipe-form-end">
        <Button
          type="submit"
          appearance="secondary"
          disabled={why !== null || isBusy}
          {...(why === null ? {} : { title: why, 'aria-describedby': reasonId })}
        >
          {command}
        </Button>
        {beside}
        {why === null ? null : (
          <span className="pb-meta" id={reasonId}>
            {closed === null && own !== undefined ? (
              <SecondPerson otherwise={`${why}.`} own={own} />
            ) : (
              `${why}.`
            )}
          </span>
        )}
      </div>
    </form>
  );
}

/** A section of the page while what stands in it is read. */
export function WaitingCard({ title, id }: { title: string; id?: string }): ReactNode {
  return (
    <Card id={id}>
      <SectionHeader>{title}</SectionHeader>
      <RowsSkeleton rows={2} label={`Reading ${title.charAt(0).toLowerCase()}${title.slice(1)}`} />
    </Card>
  );
}
