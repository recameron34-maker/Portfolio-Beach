import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Checkbox } from '@fluentui/react-components';
import type { BookChoices, BookFinding, BookReading } from '@pb/contracts';
import { normalizeName } from '@pb/validation';
import { Card, SectionHeader, Subhead } from '../../components/ui.js';
import { lowerFirst, MISSING } from '../../lib/format.js';
import { accountsOf } from './accounts.js';
import type { AccountSheet, AccountsOfPaper } from './accounts.js';
import { amountText, count, findingTone } from './book.js';
import { forgetSheet, saidUse, saySheetUsed } from './choices.js';
import { useGoOn } from './go-on.js';
import { say } from './held-files.js';
import type { HeldFile } from './held-files.js';
import { PageOf } from './Paper.js';
import './book.css';

/** Accounts shown at first: a fund can have two hundred partners, and two of them are ours. */
const FIRST_ACCOUNTS = 8;

/** Whose an account is by the names on record; nothing for one that nobody there goes by. */
function whoseWords({ account: { name, known } }: AccountSheet): string | null {
  if (known === null) return null;
  if (known.as === 'near') return `Close to ${known.name} on record`;
  return normalizeName(known.name) === normalizeName(name)
    ? 'On record'
    : `On record as ${known.name}`;
}

function AccountLine({
  sheet,
  paper,
  isRead,
  onRead,
}: {
  sheet: AccountSheet;
  /** It stands on a page of a PDF, which is said. */
  paper: boolean;
  isRead: boolean;
  onRead: (isRead: boolean) => void;
}): ReactNode {
  const { name, amount, currency, page } = sheet.account;
  const whose = whoseWords(sheet);
  return (
    <li className="pb-account">
      <Checkbox
        label={
          <>
            <span className="pb-account-name">{name}</span>
            {whose === null ? null : <span className="pb-meta">{whose}</span>}
          </>
        }
        aria-label={whose === null ? name : `${name}, ${lowerFirst(whose)}`}
        checked={isRead}
        onChange={(_e, { checked }) => onRead(checked === true)}
      />
      <span className="pb-account-figure">
        {amount === null ? MISSING : amountText(amount, currency)}
      </span>
      {paper ? <PageOf page={page} words={name} /> : null}
    </li>
  );
}

function AccountsHere({
  of: { whole, accounts, says },
  paper,
  isNamed,
  isSaidAbove,
  choices,
  onSay,
}: {
  of: AccountsOfPaper;
  /** The accounts stand on the pages of a PDF, and not on a sheet of a workbook. */
  paper: boolean;
  /** The file has several such papers, so each is named. */
  isNamed: boolean;
  /** What is said of them stands under the title of the page already. */
  isSaidAbove: (finding: BookFinding) => boolean;
  choices: BookChoices;
  onSay: (next: (choices: BookChoices) => BookChoices) => void;
}): ReactNode {
  const [all, setAll] = useState(false);
  const isRead = ({ name, use }: AccountSheet): boolean => saidUse(choices, name) ?? use;
  // One that was ticked further down stays in sight when the person comes back to the page.
  const shown = all ? accounts : accounts.filter((one, at) => at < FIRST_ACCOUNTS || isRead(one));
  const list = useRef<HTMLUListElement>(null);
  const goOn = useGoOn(shown.length, (at) => list.current?.children[at]);
  const isAsOne = saidUse(choices, whole.name) === true;
  const page = paper ? 'paper' : 'sheet';
  const nobody = accounts.every(({ account }) => account.known === null);
  return (
    <div className="pb-book-part">
      {isNamed ? <Subhead>{whole.name}</Subhead> : null}
      {says === undefined || isSaidAbove(says) ? null : (
        <p className="pb-book-said">
          <span className="pb-book-finding" data-tone={findingTone(says.severity)}>
            {says.message}
          </span>
        </p>
      )}
      <p className="pb-note">
        {nobody
          ? 'Tick the ones that are yours: each is read with its own figures.'
          : 'A ticked account is read with its own figures. Tick another one if it is yours too.'}
      </p>
      <ul ref={list} className="pb-item-list" aria-label="Accounts to read">
        {shown.map((sheet) => (
          <AccountLine
            key={sheet.name}
            sheet={sheet}
            paper={paper}
            isRead={isRead(sheet)}
            onRead={(read) => onSay((c) => saySheetUsed(c, sheet, read))}
          />
        ))}
      </ul>
      {shown.length < accounts.length ? (
        <p className="pb-note">
          <button
            type="button"
            className="pb-btn-quiet"
            onClick={() => {
              goOn();
              setAll(true);
            }}
          >
            Show {count(accounts.length - shown.length)} more
          </button>
        </p>
      ) : null}
      {isAsOne ? (
        <p className="pb-note">
          The {page} is read as one.{' '}
          <button
            type="button"
            className="pb-btn-quiet"
            onClick={() => onSay((c) => forgetSheet(c, whole.name))}
          >
            Read each account by itself
          </button>
        </p>
      ) : whole.use ? null : (
        <p className="pb-note">
          Are they all parts of one account?{' '}
          <button
            type="button"
            className="pb-btn-quiet"
            onClick={() => onSay((c) => saySheetUsed(c, whole, true))}
          >
            Read the {page} as one
          </button>
        </p>
      )}
    </div>
  );
}

/**
 * The accounts a paper gives figures of their own (decision 0041, D41): the ones on record by name
 * are read without a question, and a tick reads another. Nothing on a paper says which are ours.
 */
export function AccountsSection({
  file,
  reading,
  paper,
  isSaidAbove,
}: {
  file: HeldFile;
  reading: BookReading;
  /** The file is a PDF. */
  paper: boolean;
  isSaidAbove: (finding: BookFinding) => boolean;
}): ReactNode {
  const papers = accountsOf(reading);
  if (papers.length === 0) return null;
  const page = paper ? 'paper' : 'sheet';
  return (
    <Card testId="accounts">
      <SectionHeader>
        {papers.length === 1 ? `Accounts on this ${page}` : `Accounts on these ${page}s`}
      </SectionHeader>
      {papers.map((one) => (
        <AccountsHere
          key={one.whole.name}
          of={one}
          paper={paper}
          isNamed={papers.length > 1}
          isSaidAbove={isSaidAbove}
          choices={file.choices}
          onSay={(next) => say(file.key, next)}
        />
      ))}
    </Card>
  );
}
