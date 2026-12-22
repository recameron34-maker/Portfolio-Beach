import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Dropdown, Field, Input, Option } from '@fluentui/react-components';
import { hasPeriod } from '@pb/validation';
import { taxonomyQuery } from '../../app/queries.js';
import { docTypeLabel, docTypeOptions } from '../documents/documents.js';
import { sayAs } from './held-files.js';
import type { HeldFile } from './held-files.js';
import { HomeField } from './HomeField.js';
import { isOpenToAll } from './keep-as.js';
import type { KeptAs } from './keep-as.js';

/*
 * What a file is kept as, a field for each: what it is, what it is about, and its period where it
 * has one (decision 0041, D24). In the table of files a field is named by its column and the
 * file; on the file's own page it has a label beside it.
 */

export const WHAT_IT_IS = 'What it is';
export const WHAT_IT_IS_ABOUT = 'What it is about';
export const ITS_PERIOD = 'Quarter or date';

/** A document's type from the list, with where it came from under it. */
export function TypeChoice({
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
  value: string | null;
  disabled?: boolean;
  onChange: (docType: string) => void;
}): ReactNode {
  const taxonomy = useQuery(taxonomyQuery);
  return (
    <Field {...(label === undefined ? {} : { label })} {...(hint === undefined ? {} : { hint })}>
      <Dropdown
        placeholder="Choose from the list"
        {...(name === undefined ? {} : { 'aria-label': name })}
        value={value === null ? '' : docTypeLabel(value)}
        selectedOptions={value === null ? [] : [value]}
        disabled={disabled}
        onOptionSelect={(_e, { optionValue }) => {
          if (optionValue !== undefined) onChange(optionValue);
        }}
      >
        {docTypeOptions(taxonomy.data).map(({ code, label: words }) => (
          <Option key={code} value={code}>
            {words}
          </Option>
        ))}
      </Dropdown>
    </Field>
  );
}

/** How far a type is to be trusted, said where the file and not a person gave it. */
const TOLD_BY: Readonly<Record<NonNullable<KeptAs['toldBy']>, string | undefined>> = {
  person: undefined,
  page: 'From its first page.',
  name: 'Told from its name: check it.',
};

interface FieldOf {
  file: HeldFile;
  as: KeptAs;
  /** The label stands with the field, and is not the head of a column. */
  labelled?: boolean;
}

const naming = (
  what: string,
  { file, labelled = false }: FieldOf,
): { label: string } | { name: string } =>
  labelled ? { label: what } : { name: `${what}, ${file.name}` };

export function TypeField(props: FieldOf): ReactNode {
  const { file, as } = props;
  return (
    <TypeChoice
      {...naming(WHAT_IT_IS, props)}
      hint={as.toldBy === null ? undefined : TOLD_BY[as.toldBy]}
      value={as.docType}
      disabled={file.isKeeping}
      onChange={(docType) => sayAs(file.key, { docType })}
    />
  );
}

export function AboutField(props: FieldOf): ReactNode {
  const { file, as } = props;
  const hint = as.isNamed
    ? 'Named in the file.'
    : isOpenToAll(as)
      ? 'Without one, everyone who signs in can open it.'
      : undefined;
  return (
    <HomeField
      {...naming(WHAT_IT_IS_ABOUT, props)}
      hint={hint}
      value={as.home}
      disabled={file.isKeeping}
      onChange={(home) => sayAs(file.key, { home })}
    />
  );
}

/** Only for a type that has a period. */
export function PeriodField(props: FieldOf): ReactNode {
  const { file, as, labelled = false } = props;
  if (!hasPeriod(as.docType)) return null;
  return (
    <Field {...(labelled ? { label: ITS_PERIOD } : {})}>
      <Input
        type="date"
        {...(labelled ? {} : { 'aria-label': `${ITS_PERIOD}, ${file.name}` })}
        value={as.periodEnd}
        disabled={file.isKeeping}
        onChange={(_e, { value }) => sayAs(file.key, { periodEnd: value })}
      />
    </Field>
  );
}
