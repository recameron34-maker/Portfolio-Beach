import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Combobox, Field, Option } from '@fluentui/react-components';
import type { DocumentAddResult, DocumentSummary } from '@pb/contracts';
import { previewMode, privateMode } from '../../app/env.js';
import { describeActionError } from '../../app/mutations.js';
import { documentsQuery, meQuery } from '../../app/queries.js';
import { formatDate } from '../../lib/format.js';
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

/**
 * A mark nobody types, before the text Fluent compares with what is typed: without it the first
 * title that starts so counts as chosen when the person goes on to the next field.
 */
const NEVER_TYPED = '\u200b';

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
    formatDate(doc.periodEnd ?? doc.receivedAt.slice(0, 10)),
  ].join(', ');

const asChosen = ({ id, title }: ChosenDocument): ChosenDocument => ({ id, title });

type Said = FileSaid | { tone: 'success'; words: string };

/**
 * A document chosen by its title or by words in it, the one way every form asks for one: nobody
 * types an id. Where the person may add documents, a file is added here too and is then the one
 * chosen, so a closing is not left to go and file its papers first.
 */
export function DocumentField({
  label,
  hint,
  required = false,
  value,
  onChange,
  investmentId = null,
  fileType,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  value: ChosenDocument | null;
  onChange: (value: ChosenDocument | null) => void;
  /** The position it is about: its own documents come first, every other one by its words. */
  investmentId?: string | null;
  /** What a file added here is, where the place says so. Left out, its own text is asked. */
  fileType?: string;
}): ReactNode {
  const me = useQuery(meQuery);
  const [open, setOpen] = useState(false);
  /** What stands in the field while it is typed in; null while it shows the one chosen. */
  const [typed, setTyped] = useState<string | null>(null);
  const [said, setSaid] = useState<Said | null>(null);
  const words = useRested(typed?.trim() ?? '');

  const first = investmentId !== null && words === '';
  const ofPosition = useInfiniteQuery({
    ...documentsQuery({ investmentId: investmentId ?? undefined }),
    enabled: open && first,
  });
  const has = (list: typeof ofPosition): boolean => (list.data?.pages[0]?.items.length ?? 0) > 0;
  const showsPosition = first && (!ofPosition.isSuccess || has(ofPosition));
  const hub = useInfiniteQuery({
    ...documentsQuery(words === '' ? {} : { q: words }),
    enabled: open && !showsPosition,
    placeholderData: keepPreviousData,
  });
  const list = showsPosition ? ofPosition : hub;
  // A copy is left out: the document it repeats is on the list.
  const documents = (list.data?.pages[0]?.items ?? []).filter(
    (doc) => doc.reviewStatus !== 'Duplicate',
  );

  const choose = (doc: ChosenDocument | null): void => {
    setTyped(null);
    onChange(doc);
  };
  const added = (result: DocumentAddResult): void => {
    const { document, alreadyHere } = result;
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
  // A wall reaches a document through its position (SEC-5.3), so where walls exist a file is
  // taken only with one. The private portal has none.
  const takes = privateMode || (fileType !== undefined && investmentId !== null);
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
      {!previewMode && takes && mayAdd(me.data?.roles ?? []) ? (
        <AddFile
          label="Add a file"
          {...(fileType === undefined
            ? {}
            : {
                facts: { docType: fileType, ...(investmentId === null ? {} : { investmentId }) },
              })}
          onAdded={added}
          onSaid={setSaid}
        />
      ) : null}
    </div>
  );
}
