import { useRef } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import type { ButtonProps } from '@fluentui/react-components';
import { DOCUMENT_FILES } from '@pb/contracts';
import type { DocumentAddResult, DocumentFacts } from '@pb/contracts';
import { describeActionError, useAddDocument } from '../../app/mutations.js';
import { LARGEST_FILE_BYTES, sizeWords } from '../../lib/file-size.js';
import { EMPTY_FILE_PROBLEM } from '../intake/intake.js';
import { FILES_TAKEN } from './documents.js';
import './documents.css';

const ACCEPT = Object.keys(DOCUMENT_FILES)
  .map((ending) => `.${ending}`)
  .join(',');

/** What stands beside the button while a file is taken in, or why it was not. */
export interface FileSaid {
  tone: 'error' | 'none';
  words: string;
}

/**
 * The button that takes one file in as a document, wherever one is asked for: what may be added,
 * the file window, the sending. The page says what came of it.
 */
export function AddFile({
  label,
  facts,
  disabled = false,
  appearance = 'secondary',
  saysWhatItTakes = true,
  onAdded,
  onSaid,
}: {
  label: string;
  /** What the file is. Left out, its own text is asked. */
  facts?: DocumentFacts | undefined;
  disabled?: boolean;
  appearance?: NonNullable<ButtonProps['appearance']>;
  /** False where the page says what it takes, and how large, in another place. */
  saysWhatItTakes?: boolean;
  onAdded: (result: DocumentAddResult) => void;
  onSaid: (said: FileSaid) => void;
}): ReactNode {
  const add = useAddDocument();
  const input = useRef<HTMLInputElement>(null);
  const refuse = (words: string): void => onSaid({ tone: 'error', words });
  const take = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    // Cleared, so that the same file can be chosen again after a refusal.
    event.target.value = '';
    if (file === undefined) return;
    if (file.size === 0) return refuse(EMPTY_FILE_PROBLEM);
    if (file.size > LARGEST_FILE_BYTES)
      return refuse(
        `This file is ${sizeWords(file.size)}; the limit is ${sizeWords(LARGEST_FILE_BYTES)}.`,
      );
    onSaid({ tone: 'none', words: `Adding ${file.name}` });
    // Also said where the form was closed while a large file was on its way.
    add
      .mutateAsync({ file, filedAs: facts })
      .then(onAdded, (error: unknown) => refuse(describeActionError(error)));
  };
  const button = (
    <>
      <Button
        size={saysWhatItTakes ? 'small' : 'medium'}
        appearance={appearance}
        disabled={disabled}
        disabledFocusable={add.isPending}
        onClick={() => input.current?.click()}
      >
        {label}
      </Button>
      <input ref={input} type="file" hidden accept={ACCEPT} onChange={take} />
    </>
  );
  return saysWhatItTakes ? (
    <span className="pb-document-add">
      {button}
      <span className="pb-meta">{FILES_TAKEN}</span>
    </span>
  ) : (
    button
  );
}
