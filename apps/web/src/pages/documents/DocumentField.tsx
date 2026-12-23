import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Combobox, Field, Option } from '@fluentui/react-components';
import type { DocumentAddResult, DocumentSummary } from '@pb/contracts';
import { previewMode } from '../../app/env.js';
import { describeActionError } from '../../app/mutations.js';
import { documentsOfQuery, documentsQuery, meQuery } from '../../app/queries.js';
import type { DocumentHome } from '../../app/queries.js';
import { dayOf } from '../../lib/day.js';
import { formatDate } from '../../lib/format.js';
import { NEVER_TYPED } from '../../lib/never-typed.js';
import { AddFile } from './AddFile.js';
import type { FileSaid } from './AddFile.js';
import { addedLine, docTypeLabel, mayAdd } from './documents.js';
import './documents.css';

/** A document a form holds: enough to send it and to show which one it is. */
export interface ChosenDocument {
  id: string;
  title: string;
}

/** How long typing rests before the words are searched, so half of a word asks for nothing. */
const REST_MS = 250;

function useRested(words: string): string {
  const [rested, setRested] = useState(words);
  useEffect(() => {
    const timer = setTimeout(() => setRested(words), REST_MS);
    return () => clearTimeout(timer);
  }, [words]);
  return rested;
}

/** "Quarterly financials, Jun 30, 2025": what tells two documents of one title apart. */
const aboutLine = (doc: DocumentSummary): string =>
  [
    doc.docType === null ? 'Type not known yet' : docTypeLabel(doc.docType),
    formatDate(doc.periodEnd ?? dayOf(doc.receivedAt)),
  ].join(', ');

const asChosen = ({ id, title }: ChosenDocument): ChosenDocument => ({ id, title });

type Said = FileSaid | { tone: 'success'; words: string };

/**
 * A document chosen by its title or by words in it, the one way every form asks for one: nobody
 * types an id. It is for a deal or for a position, whose own papers come first, every document of
 * no deal by its words. Where the person may add documents, a file is added here too and is then the
 * one chosen, so a closing is not left to go and file its papers first. It is kept with that record,
 * whose wall it takes (SEC-5.3).
 */
export function DocumentField({
  label,
  hint,
  required = false,
  value,
  onChange,
  onAdding,
  fileType,
  ...home
}: {
  label: string;
  hint?: string;
  required?: boolean;
  value: ChosenDocument | null;
  onChange: (value: ChosenDocument | null) => void;
  /** Told while a file is on its way: sent then, the form would leave out the paper chosen for it. */
  onAdding: (isAdding: boolean) => void;
  /**
   * What a file added here is, where the place says so. Left out, its own text is asked, which only
   * a deal allows: a file is kept with a position under a type (docs/18 section 6).
   */
  fileType?: string;
} & DocumentHome): ReactNode {
  const me = useQuery(meQuery);
  const [open, setOpen] = useState(false);
  /** What stands in the field while it is typed in; null while it shows the one chosen. */
  const [typed, setTyped] = useState<string | null>(null);
  const [said, setSaid] = useState<Said | null>(null);
  const words = useRested(typed?.trim() ?? '');

  const first = words === '';
  const own = useQuery({ ...documentsOfQuery(home), enabled: open && first });
  const showsOwn = first && (!own.isSuccess || own.data.items.length > 0);
  const hub = useInfiniteQuery({
    ...documentsQuery(first ? {} : { q: words }),
    enabled: open && !showsOwn,
    placeholderData: keepPreviousData,
  });
  const list = showsOwn ? own : hub;
  const items = showsOwn ? own.data?.items : hub.data?.pages[0]?.items;
  /** A position's own papers hold those of the deal it came from, and of no other. */
  const isOfAnotherDeal = (doc: DocumentSummary): boolean =>
    doc.opportunityId !== null &&
    ('opportunityId' in home
      ? doc.opportunityId !== home.opportunityId
      : own.data?.items.some(({ id }) => id === doc.id) !== true);
  // Two are left out: a copy, as the document it repeats is on the list, and the paper of another
  // deal, which may not be named here.
  const documents = (items ?? []).filter(
    (doc) => doc.reviewStatus !== 'Duplicate' && !isOfAnotherDeal(doc),
  );

  const choose = (doc: ChosenDocument | null): void => {
    setTyped(null);
    onChange(doc);
  };
  const added = (result: DocumentAddResult): void => {
    const { document, alreadyHere } = result;
    onAdding(false);
    if (document === null)
      return setSaid({
        tone: 'error',
        words: `${addedLine(result)} Someone who can open it has to choose it.`,
      });
    choose(asChosen(document));
    setSaid({
      tone: 'success',
      words: alreadyHere ? 'This file was here already, and is chosen.' : addedLine(result),
    });
  };

  const listed: Said | null = list.isError
    ? {
        tone: 'error',
        words: `The documents could not be read: ${describeActionError(list.error)}`,
      }
    : open && list.isSuccess && !list.isPlaceholderData && documents.length === 0
      ? {
          tone: 'none',
          words: words === '' ? 'No documents yet.' : 'No document holds these words.',
        }
      : null;
  const line = (typed === null ? said : null) ?? listed;
  const takesFiles = 'opportunityId' in home || fileType !== undefined;
  return (
    <div className="pb-document-field">
      <Field
        label={label}
        required={required}
        {...(line === null
          ? hint === undefined
            ? {}
            : { hint }
          : { validationState: line.tone, validationMessage: line.words })}
      >
        <Combobox
          freeform
          disableAutoFocus
          inlinePopup
          placeholder="Search by title or by words in it"
          value={typed ?? value?.title ?? ''}
          // None is marked while words are typed: Fluent takes a marked one on the way out.
          selectedOptions={typed === null && value !== null ? [value.id] : []}
          open={open && documents.length > 0}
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
            const doc = documents.find(({ id }) => id === data.optionValue);
            if (doc === undefined) return;
            setSaid(null);
            choose(asChosen(doc));
          }}
          autoComplete="off"
        >
          {documents.map((doc) => (
            <Option key={doc.id} value={doc.id} text={`${NEVER_TYPED}${doc.title}`}>
              <span className="pb-document-option">
                {doc.title}
                <span className="pb-cell-sub">{aboutLine(doc)}</span>
              </span>
            </Option>
          ))}
        </Combobox>
      </Field>
      {!previewMode && takesFiles && mayAdd(me.data?.roles ?? []) ? (
        <AddFile
          label="Add a file"
          facts={{ ...home, ...(fileType === undefined ? {} : { docType: fileType }) }}
          onAdded={added}
          onSaid={(next) => {
            setSaid(next);
            onAdding(next.tone === 'none');
          }}
        />
      ) : null}
    </div>
  );
}
