import type { ReactNode } from 'react';
import { Dropdown, Field as FluentField, Option } from '@fluentui/react-components';
import { isRelationKind } from '@pb/contracts';
import type { BookChoices, BookKind, BookSheet } from '@pb/contracts';
import { BOOK_KIND_ORDER, BOOK_KIND_SPECS } from '@pb/validation';
import { isBookKind, isSheetLeftOut, PAPER_KINDS, paperWord } from './book.js';
import { saidKind, saySheetKind, saySheetUsed } from './choices.js';

const LEAVE_OUT = 'leave out';
const LEAVE_OUT_WORDS = 'Nothing to add: leave it out';

/** What the rows of a sheet are, or what a paper is; or that it is left out. */
export function KindChoice({
  sheet,
  paper,
  choices,
  onSay,
}: {
  sheet: BookSheet;
  /** The sheet is a paper of a PDF, which is read as one of a few documents. */
  paper: boolean;
  choices: BookChoices;
  onSay: (next: (choices: BookChoices) => BookChoices) => void;
}): ReactNode {
  // The reader's best guess at a sheet it could not tell is not an answer: until the person has
  // given one nothing is chosen, and one that did not help stays to be seen.
  const open = !sheet.use && sheet.confidence === 'unsure' && !isSheetLeftOut(choices, sheet.name);
  const value = open
    ? (saidKind(choices, sheet.name) ?? '')
    : sheet.use && sheet.kind !== null
      ? sheet.kind
      : LEAVE_OUT;
  // What investor relations keeps is known by the sheets of its own workbook, and offered there.
  const isOffered = (kind: BookKind): boolean =>
    !isRelationKind(kind) || (sheet.kind !== null && isRelationKind(sheet.kind));
  const wordsOf = (kind: BookKind): string =>
    paper ? paperWord(kind) : BOOK_KIND_SPECS[kind].plural;
  const words = isBookKind(value) ? wordsOf(value) : LEAVE_OUT_WORDS;
  return (
    <FluentField label={paper ? 'This paper is' : 'This sheet holds'}>
      <Dropdown
        placeholder={paper ? 'Choose what it is' : 'Choose what it holds'}
        value={value === '' ? '' : words}
        selectedOptions={value === '' ? [] : [value]}
        onOptionSelect={(_e, data) => {
          const chosen = data.optionValue ?? '';
          if (chosen === value) return;
          if (chosen === LEAVE_OUT) onSay((c) => saySheetUsed(c, sheet, false));
          else if (isBookKind(chosen)) onSay((c) => saySheetKind(c, sheet, chosen));
        }}
      >
        <Option value={LEAVE_OUT}>{LEAVE_OUT_WORDS}</Option>
        {(paper ? PAPER_KINDS : BOOK_KIND_ORDER.filter(isOffered)).map((kind) => (
          <Option key={kind} value={kind}>
            {wordsOf(kind)}
          </Option>
        ))}
      </Dropdown>
    </FluentField>
  );
}
