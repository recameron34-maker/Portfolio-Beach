import { useState } from 'react';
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
import { taxonomyQuery } from '../../app/queries.js';
import { dialogSurfaceMotion, useReducedMotion } from '../../components/motion.js';
import { AddFile } from './AddFile.js';
import type { FileSaid } from './AddFile.js';
import { addedLine, docTypeLabel, docTypeOptions } from './documents.js';

/**
 * Adds a file to the documents of one position, with what it is and the date it is about. Both
 * the wall of the position and its Documents tab reach the file through the link written here, so
 * the type is always asked: a file is filed for a position only with one (docs/18 section 6).
 */
export function AddDocument({
  investmentId,
  onSaid,
}: {
  investmentId: string;
  onSaid: (words: string) => void;
}): ReactNode {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Button size="small" onClick={() => setIsOpen(true)}>
        Add a document
      </Button>
      {/* Only while it is open: Fluent sets hidden stops for the Tab key around a page that has a
          dialog, open or not. */}
      {isOpen ? (
        <DocumentForm
          investmentId={investmentId}
          onSaid={onSaid}
          onClosed={() => setIsOpen(false)}
        />
      ) : null}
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
