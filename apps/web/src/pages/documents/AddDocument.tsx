import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Dropdown,
  Field,
  Input,
  Option,
} from '@fluentui/react-components';
import { DocumentAdd16Regular } from '@fluentui/react-icons';
import { taxonomyQuery } from '../../app/queries.js';
import type { DocumentHome } from '../../app/queries.js';
import { dialogSurfaceMotion, useReducedMotion } from '../../components/motion.js';
import { AddFile } from './AddFile.js';
import type { FileSaid } from './AddFile.js';
import { addedLine, docTypeLabel, docTypeOptions, FILES_TAKEN } from './documents.js';

/** What the file is and the date it is about, then the file itself. */
function AddDialog({
  home,
  onSaid,
  onClosed,
}: {
  home: DocumentHome;
  onSaid: (words: string) => void;
  onClosed: () => void;
}): ReactNode {
  const taxonomy = useQuery(taxonomyQuery);
  const motion = dialogSurfaceMotion(useReducedMotion());
  const [docType, setDocType] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');
  const [said, setSaid] = useState<FileSaid | null>(null);
  return (
    <Dialog
      surfaceMotion={motion}
      open
      onOpenChange={(_e, d) => {
        if (!d.open) onClosed();
      }}
    >
      <DialogSurface className="pb-dialog" backdrop={{ className: 'pb-dialog-backdrop' }}>
        <DialogBody>
          <DialogTitle>Add a document</DialogTitle>
          <DialogContent className="pb-dialog-content">
            <Field label="What it is" required>
              <Dropdown
                placeholder="Choose from the list"
                value={docType === '' ? '' : docTypeLabel(docType)}
                selectedOptions={docType === '' ? [] : [docType]}
                onOptionSelect={(_e, d) => setDocType(d.optionValue ?? '')}
              >
                {docTypeOptions(taxonomy.data).map((t) => (
                  <Option key={t.code} value={t.code}>
                    {t.label}
                  </Option>
                ))}
              </Dropdown>
            </Field>
            <Field label="The quarter or date it is about" hint="Optional.">
              <Input type="date" value={periodEnd} onChange={(_e, d) => setPeriodEnd(d.value)} />
            </Field>
            <p className="pb-meta">{FILES_TAKEN}</p>
            {said === null ? null : (
              <p
                className={said.tone === 'error' ? 'pb-notice pb-notice-bad' : 'pb-meta'}
                role={said.tone === 'error' ? 'alert' : 'status'}
              >
                {said.words}
              </p>
            )}
          </DialogContent>
          <DialogActions>
            <Button appearance="secondary" onClick={onClosed}>
              Cancel
            </Button>
            <AddFile
              label="Choose the file"
              appearance="primary"
              disabled={docType === ''}
              saysWhatItTakes={false}
              facts={{
                docType,
                ...home,
                ...(periodEnd === '' ? {} : { periodEnd }),
              }}
              onSaid={setSaid}
              onAdded={(result) => {
                const words = addedLine(result);
                if (result.document === null) return setSaid({ tone: 'error', words });
                onClosed();
                onSaid(words);
              }}
            />
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

/**
 * Adds a file to the documents of one position or one deal, with what it is and the date it is
 * about. The wall of that record and its list of documents reach the file through the link written
 * here (docs/18 section 6).
 */
export function AddDocument({
  home,
  onSaid,
}: {
  home: DocumentHome;
  onSaid: (words: string) => void;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  const captureButton = useCallback((el: HTMLButtonElement | null): void => {
    button.current = el;
  }, []);
  // The dialog has no trigger of its own: when it closes, focus goes back to what opened it.
  const returnFocus = useRef(false);
  useEffect(() => {
    if (open || !returnFocus.current) return;
    returnFocus.current = false;
    button.current?.focus();
  }, [open]);
  return (
    <>
      <Button
        ref={captureButton}
        icon={<DocumentAdd16Regular />}
        onClick={() => {
          returnFocus.current = true;
          setOpen(true);
        }}
      >
        Add a document
      </Button>
      {/* In the page only while it is open: Fluent plants hidden stops for the keyboard around one
          that is closed too, and a screen reader is not told of them. */}
      {open ? <AddDialog home={home} onSaid={onSaid} onClosed={() => setOpen(false)} /> : null}
    </>
  );
}

function DocumentForm({
  investmentId,
  onSaid,
  onClosed,
}: {
  investmentId: string;
  onSaid: (words: string) => void;
  onClosed: () => void;
}): ReactNode {
  const taxonomy = useQuery(taxonomyQuery);
  const motion = dialogSurfaceMotion(useReducedMotion());
  const [docType, setDocType] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');
  const [said, setSaid] = useState<FileSaid | null>(null);
  return (
    <Dialog
      open
      surfaceMotion={motion}
      onOpenChange={(_e, d) => {
        if (!d.open) onClosed();
      }}
    >
      <DialogSurface className="pb-dialog" backdrop={{ className: 'pb-dialog-backdrop' }}>
        <DialogBody>
          <DialogTitle>Add a document</DialogTitle>
          <DialogContent className="pb-dialog-content">
            <Field label="What it is" required>
              <Dropdown
                placeholder="Choose from the list"
                value={docType === '' ? '' : docTypeLabel(docType)}
                selectedOptions={docType === '' ? [] : [docType]}
                onOptionSelect={(_e, d) => setDocType(d.optionValue ?? '')}
              >
                {docTypeOptions(taxonomy.data).map((t) => (
                  <Option key={t.code} value={t.code}>
                    {t.label}
                  </Option>
                ))}
              </Dropdown>
            </Field>
            <Field label="The quarter or date it is about" hint="Optional.">
              <Input type="date" value={periodEnd} onChange={(_e, d) => setPeriodEnd(d.value)} />
            </Field>
            {said === null ? null : (
              <p
                className={said.tone === 'error' ? 'pb-notice pb-notice-bad' : 'pb-meta'}
                role={said.tone === 'error' ? 'alert' : 'status'}
              >
                {said.words}
              </p>
            )}
          </DialogContent>
          <DialogActions>
            <Button appearance="secondary" onClick={onClosed}>
              Cancel
            </Button>
            <AddFile
              label="Choose the file"
              appearance="primary"
              disabled={docType === ''}
              facts={{
                docType,
                investmentId,
                ...(periodEnd === '' ? {} : { periodEnd }),
              }}
              onSaid={setSaid}
              onAdded={(result) => {
                const words = addedLine(result);
                if (result.document === null) return setSaid({ tone: 'error', words });
                onClosed();
                onSaid(words);
              }}
            />
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
