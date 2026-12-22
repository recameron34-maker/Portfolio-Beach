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
import type { DocumentHome } from '../../app/queries.js';
import { dialogSurfaceMotion, useReducedMotion } from '../../components/motion.js';
import { AddFile } from './AddFile.js';
import type { FileSaid } from './AddFile.js';
import { addedLine, docTypeLabel, docTypeOptions, FILES_TAKEN } from './documents.js';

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
  const taxonomy = useQuery(taxonomyQuery);
  const motion = dialogSurfaceMotion(useReducedMotion());
  const [open, setOpen] = useState(false);
  const [docType, setDocType] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');
  const [said, setSaid] = useState<FileSaid | null>(null);
  const start = (): void => {
    setDocType('');
    setPeriodEnd('');
    setSaid(null);
    setOpen(true);
  };
  return (
    <>
      <Button size="small" onClick={start}>
        Add a document
      </Button>
      <Dialog surfaceMotion={motion} open={open} onOpenChange={(_e, d) => setOpen(d.open)}>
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
              <Button appearance="secondary" onClick={() => setOpen(false)}>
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
                  setOpen(false);
                  onSaid(words);
                }}
              />
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </>
  );
}
