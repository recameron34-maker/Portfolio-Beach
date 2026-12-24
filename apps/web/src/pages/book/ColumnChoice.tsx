import type { ReactNode } from 'react';
import { Dropdown, Option } from '@fluentui/react-components';
import type { BookChoices, BookKind, BookSheet } from '@pb/contracts';
import { bookField, bookFieldsOf } from '@pb/validation';
import { addsUp, columnPlace } from './book.js';
import { sayColumn } from './choices.js';

/** What one column holds, or where one figure of a paper goes: its field, or that it is left out. */
export function ColumnChoice({
  sheet,
  kind,
  column,
  paper,
  onSay,
}: {
  sheet: BookSheet;
  kind: BookKind;
  column: BookSheet['columns'][number];
  /** The column is a figure read by its words, which goes by what it is called and not by a letter. */
  paper: boolean;
  onSay: (next: (choices: BookChoices) => BookChoices) => void;
}): ReactNode {
  const heading = column.heading.trim();
  const now = column.field === null ? undefined : bookField(kind, column.field);
  return (
    <Dropdown
      size="small"
      aria-label={
        paper
          ? `Where ${heading} goes`
          : `What ${columnPlace(column.letter)}${heading === '' ? '' : `, ${heading},`} holds`
      }
      value={now?.label ?? 'Left out'}
      selectedOptions={[column.field ?? '']}
      onOptionSelect={(_e, data) => {
        const field = data.optionValue === '' ? null : (data.optionValue ?? null);
        if (field !== column.field)
          onSay((c) => sayColumn(c, sheet, column.letter, field, addsUp(paper, field)));
      }}
    >
      <Option value="" text="Left out">
        Left out
      </Option>
      {bookFieldsOf(kind).map((field) => {
        const holder = sheet.columns.find((one) => one.field === field.key);
        const elsewhere = holder !== undefined && holder.letter !== column.letter;
        const place = paper ? holder?.heading.trim() : columnPlace(holder?.letter ?? '');
        // What a person gave a field is all of it: another figure takes its place.
        const isAdded = addsUp(paper, field.key) && holder?.pointed !== true;
        return (
          <Option key={field.key} value={field.key} text={field.label}>
            {elsewhere
              ? `${field.label} (${isAdded ? 'added to' : 'now'} ${place ?? ''})`
              : field.label}
          </Option>
        );
      })}
    </Dropdown>
  );
}
