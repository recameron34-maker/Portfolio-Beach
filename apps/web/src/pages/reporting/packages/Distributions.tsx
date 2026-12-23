import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Button,
  Dropdown,
  Field as FluentField,
  Input,
  Option,
  Textarea,
} from '@fluentui/react-components';
import { Add16Regular } from '@fluentui/react-icons';
import type { ReportPackageDetail } from '@pb/contracts';
import { mayRecordDistribution } from '@pb/workflows';
import { Card, EmptyLine, SectionHeader, SimulatedBadge } from '../../../components/ui.js';
import { dayOf } from '../../../lib/day.js';
import { formatDate, formatDateTime } from '../../../lib/format.js';
import type { ActionLog } from '../../../lib/workflow.js';
import { describeDistributionError, useRecordDistribution } from './distributions-api.js';
import {
  DISTRIBUTION_NOTE,
  distributionBody,
  distributionFileKey,
  distributionFileWords,
  distributionFormFor,
  distributionProblems,
  fileChoiceWords,
  NO_DISTRIBUTION,
  NO_FILE_TO_RECORD,
  recordedWords,
} from './distributions.js';
import type { DistributionField, DistributionForm } from './distributions.js';
import { FILE_FORMAT_WORDS, shortHash } from './packages.js';

/**
 * The Distribution card of a Released package (docs/18 section 18, decision 0031 D27 and "As
 * built: Group E, S29 and S30"): who was sent which kept file, its format, the package's version
 * and the ends of the file's hash as the record keeps them, the day it was sent, and who recorded
 * it and when, in the order the files were sent. Everyone who reads the package reads it
 * (decision 6). Operations, or investor relations entitled to the package's client, record a
 * file sent; the form opens above the card. A Released package with no kept file (a net
 * package, say) has nothing to record: the card says so and offers no form. A package short of
 * Released has nothing to record, and the card is absent.
 */
export function DistributionCard({
  detail,
  roles,
  clientIds,
  log,
}: {
  detail: ReportPackageDetail;
  roles: readonly string[];
  clientIds: readonly string[];
  log: ActionLog;
}): ReactNode {
  const [recording, setRecording] = useState(false);
  // When the form closes, the button that opened it takes focus back: focus never falls to the page.
  const openRef = useRef<HTMLButtonElement | null>(null);
  const wasRecording = useRef(false);
  useEffect(() => {
    if (!recording && wasRecording.current) openRef.current?.focus();
    wasRecording.current = recording;
  }, [recording]);
  if (detail.state !== 'Released' || detail.releasedAt === null) return null;
  // A record names a kept file, so only a package with one offers the form.
  const hasFile = detail.files.length > 0;
  const may = hasFile && mayRecordDistribution(roles, clientIds, detail.client.id);
  return (
    <>
      {recording ? (
        <RecordDistributionForm
          detail={detail}
          releasedOn={dayOf(detail.releasedAt)}
          log={log}
          onDone={() => setRecording(false)}
        />
      ) : null}
      <Card testId="package-distributions">
        <SectionHeader
          actions={
            may && !recording ? (
              <Button
                // Fluent's Button infers its ref element from a slot union: a typed callback.
                ref={(el: HTMLButtonElement | null) => {
                  openRef.current = el;
                }}
                appearance="secondary"
                icon={<Add16Regular />}
                onClick={() => setRecording(true)}
              >
                Record a distribution
              </Button>
            ) : undefined
          }
        >
          Distribution
        </SectionHeader>
        <p className="pb-meta">{DISTRIBUTION_NOTE}</p>
        {detail.distributions.length === 0 ? (
          <EmptyLine title={hasFile ? NO_DISTRIBUTION : NO_FILE_TO_RECORD} />
        ) : (
          <ul className="pb-pkg-files" aria-label="Files sent">
            {detail.distributions.map((record) => (
              <li key={record.id} className="pb-pkg-file" data-testid="package-distribution">
                <div className="pb-pkg-file-text">
                  <span className="pb-pkg-file-title">{record.recipient}</span>
                  <span className="pb-meta-list">
                    <span>{distributionFileWords(record, detail)}</span>
                    <span>{FILE_FORMAT_WORDS[record.format]}</span>
                    <span>Version {record.version}</span>
                  </span>
                  <span className="pb-pkg-file-hash">
                    <span className="pb-pkg-hash-label">SHA-256</span>
                    <span className="pb-key pb-pkg-hash-value">{shortHash(record.sha256)}</span>
                  </span>
                  <span className="pb-meta-list">
                    <span>Sent on {formatDate(record.sentOn)}</span>
                    <span>
                      Recorded by {record.recordedBy.name}, {formatDateTime(record.recordedAt)}
                    </span>
                  </span>
                  {record.note === null ? null : <span className="pb-meta">{record.note}</span>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

/**
 * Recording a file sent: one of the package's kept files, who it went to, the day and a note.
 * The day opens on the release day, which always stands. The body is checked against the
 * contract before it is sent; the server judges it again and keeps the version and the hash
 * from its own records. A result names the file and the day, never the person it went to.
 */
function RecordDistributionForm({
  detail,
  releasedOn,
  log,
  onDone,
}: {
  detail: ReportPackageDetail;
  /** The day the package was released where the person is, YYYY-MM-DD. */
  releasedOn: string;
  log: ActionLog;
  onDone: () => void;
}): ReactNode {
  const record = useRecordDistribution();
  const [form, setForm] = useState<DistributionForm>(() =>
    distributionFormFor(detail.files, releasedOn),
  );
  const [touched, setTouched] = useState(false);
  const problems = distributionProblems(form, releasedOn);
  const error = (key: DistributionField): object =>
    touched && problems[key] !== undefined
      ? { validationState: 'error' as const, validationMessage: problems[key] }
      : {};
  const set = (patch: Partial<DistributionForm>): void => setForm((f) => ({ ...f, ...patch }));
  const chosen = detail.files.find((f) => distributionFileKey(f) === form.file);
  // The form replaces the button that opened it, so its first field takes focus.
  const formRef = useRef<HTMLFormElement | null>(null);
  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>('[role="combobox"]')?.focus();
  }, []);
  return (
    <Card panel testId="package-distribution-form">
      <SectionHeader aside={<SimulatedBadge />}>Record a distribution</SectionHeader>
      <p className="pb-meta">
        The record keeps the version and the hash of the file as this package holds them, and is
        never changed.
      </p>
      <form
        ref={formRef}
        // The form says what each field needs in its own words, for every field at once.
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setTouched(true);
          const body = distributionBody(form, detail.files, releasedOn);
          if (body === null) return;
          record.mutate(
            { id: detail.id, body },
            {
              onSuccess: (done) => {
                log.record('good', recordedWords(done, detail));
                onDone();
              },
              onError: (err) =>
                log.record('bad', `Record a distribution: ${describeDistributionError(err)}`),
            },
          );
        }}
      >
        <div className="pb-pkg-form">
          <FluentField label="File" required {...error('file')}>
            <Dropdown
              className="pb-pkg-control"
              placeholder="Choose a file"
              value={chosen === undefined ? '' : fileChoiceWords(chosen, detail.content)}
              selectedOptions={form.file === '' ? [] : [form.file]}
              onOptionSelect={(_e, d) => set({ file: d.optionValue ?? '' })}
            >
              {detail.files.map((file) => (
                <Option key={distributionFileKey(file)} value={distributionFileKey(file)}>
                  {fileChoiceWords(file, detail.content)}
                </Option>
              ))}
            </Dropdown>
          </FluentField>
          <FluentField
            label="Sent to"
            required
            hint="The person or team who received it."
            {...error('recipient')}
          >
            <Input
              className="pb-pkg-control"
              value={form.recipient}
              onChange={(_e, d) => set({ recipient: d.value })}
            />
          </FluentField>
          <FluentField
            label="Sent on"
            required
            hint={`Not before the release on ${formatDate(releasedOn)}, and not after today.`}
            {...error('sentOn')}
          >
            <Input
              className="pb-pkg-control"
              type="date"
              min={releasedOn}
              value={form.sentOn}
              onChange={(_e, d) => set({ sentOn: d.value })}
            />
          </FluentField>
          <FluentField
            className="is-wide"
            label="Note"
            hint="How it was sent, or what a later reader should know."
            {...error('note')}
          >
            <Textarea
              className="pb-pkg-control"
              value={form.note}
              resize="vertical"
              onChange={(_e, d) => set({ note: d.value })}
            />
          </FluentField>
        </div>
        <div className="pb-pkg-form-actions">
          <Button appearance="secondary" onClick={onDone}>
            Cancel
          </Button>
          <Button
            appearance="primary"
            type="submit"
            icon={<Add16Regular />}
            disabled={record.isPending}
          >
            Record
          </Button>
        </div>
      </form>
    </Card>
  );
}
