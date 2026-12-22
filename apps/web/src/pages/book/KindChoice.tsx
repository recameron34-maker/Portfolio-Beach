import type { ReactNode } from 'react';
import { Dropdown, Field as FluentField, Option } from '@fluentui/react-components';
import type { BookChoices, BookSheet } from '@pb/contracts';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS } from '@pb/validation';
import { isBookKind, isSheetLeftOut } from './book.js';
import { saySheetKind, saySheetUsed } from './choices.js';

const LEAVE_OUT = 'leave out';
const LEAVE_OUT_WORDS = 'Nothing to add: leave it out';

/** What the rows of a sheet are, or that the sheet is left out. */
export function KindChoice({
  sheet,
  choices,
  onSay,
}: {
  sheet: BookSheet;
  choices: BookChoices;
  onSay: (next: (choices: BookChoices) => BookChoices) => void;
}): ReactNode {
  // The reader's best guess at a sheet it could not tell is not an answer: nothing is chosen yet.
  const open = !sheet.use && sheet.confidence === 'unsure' && !isSheetLeftOut(choices, sheet.name);
  const value = open ? '' : sheet.use && sheet.kind !== null ? sheet.kind : LEAVE_OUT;
  const words = isBookKind(value) ? BOOK_KIND_SPECS[value].plural : LEAVE_OUT_WORDS;
  return (
    <FluentField label="This sheet holds">
      <Dropdown
        placeholder="Choose what it holds"
        value={open ? '' : words}
        selectedOptions={open ? [] : [value]}
        onOptionSelect={(_e, data) => {
          const chosen = data.optionValue ?? '';
          if (chosen === value) return;
          if (chosen === LEAVE_OUT) onSay((c) => saySheetUsed(c, sheet, false));
          else if (isBookKind(chosen)) onSay((c) => saySheetKind(c, sheet, chosen));
        }}
      >
        <Option value={LEAVE_OUT}>{LEAVE_OUT_WORDS}</Option>
        {BOOK_KIND_ORDER.map((kind) => (
          <Option key={kind} value={kind}>
            {BOOK_KIND_SPECS[kind].plural}
          </Option>
        ))}
      </Dropdown>
    </FluentField>
  );
}
