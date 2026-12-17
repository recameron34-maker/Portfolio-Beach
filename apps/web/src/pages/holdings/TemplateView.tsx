import { Button, Field as FluentField, Select, Textarea } from '@fluentui/react-components';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { HOLDINGS_FIELDS, HOLDINGS_FIGURE_UNITS } from '@pb/validation';
import type {
  HoldingsField,
  HoldingsFigureUnit,
  TeamHoldingsConfig,
  TeamHoldingsWorkbookSource,
} from '@pb/validation';
import { columnLetters } from '@pb/xlsx';
import { Card, Notice, SectionHeader, TableWrap, Toolbar } from '../../components/ui.js';
import { MISSING, formatDateTime } from '../../lib/format.js';
import { templateText } from '../../lib/holdings/template.js';
import type { WorkbookShape, WorkbookShapeOutcome } from '../../lib/holdings/template.js';
import {
  HOLDINGS_UNIT_LABELS,
  UNREADABLE,
  holdingsFieldLabel,
  readHoldingsShape,
  useHeldRead,
  useSignInState,
} from './holdings.js';
import type { TeamHoldingsEnvironment } from './holdings.js';

/*
 * The template view of the Team holdings page, for a workbook (decision 0034, slice A5): after
 * sign-in it reads the one workbook the configuration names, as the rows are read, and shows its
 * sheet names, the header row of the sheet the reader picks and that row's signature. The reader
 * marks the field each column carries, and the page writes the template and the column mapping
 * as text to copy into the host's configuration. It reads no row below the header, and it sends,
 * saves and logs nothing: what it read is held in this component's state alone and cleared on
 * leaving the page, on pagehide and on signing out.
 */

type WorkbookConfig = TeamHoldingsConfig & { source: TeamHoldingsWorkbookSource };

export function TemplateView({
  environment,
  source,
}: {
  environment: TeamHoldingsEnvironment;
  source: TeamHoldingsWorkbookSource;
}): ReactNode {
  const { held, busy, run } = useHeldRead<WorkbookShapeOutcome>(environment.signIn);
  const signedIn = useSignInState(environment.signIn).status === 'signed_in';
  const [reads, setReads] = useState(0);
  const config: WorkbookConfig = { ...environment.config, source };
  return (
    <Card testId="team-holdings-template">
      <SectionHeader>Template of the workbook</SectionHeader>
      <p className="pb-meta">
        Reads the sheet names and the header rows of the workbook this page is set up for, with each
        row&apos;s signature, so that a template can be written for it. Mark the field each column
        carries, then copy the text into this page&apos;s configuration on its host. No figure is
        read, and nothing is sent or saved.
      </p>
      <Toolbar>
        <Button
          size="small"
          disabled={!signedIn || busy}
          onClick={() => {
            setReads((n) => n + 1);
            run((signal) => readHoldingsShape(environment, source, signal), UNREADABLE);
          }}
        >
          Read the workbook&apos;s layout
        </Button>
      </Toolbar>
      <div aria-live="polite" data-testid="team-holdings-template-status">
        {busy ? <p className="pb-meta">Reading the workbook.</p> : null}
        {held?.ok === false ? <Notice tone="bad">{held.refusal.sentence}</Notice> : null}
      </div>
      {held?.ok === true ? <Mapping key={reads} shape={held.shape} config={config} /> : null}
    </Card>
  );
}

function Mapping({ shape, config }: { shape: WorkbookShape; config: WorkbookConfig }): ReactNode {
  const [headerSheet, setHeaderSheet] = useState(shape.sheets[0]?.name ?? '');
  const [fields, setFields] = useState<(HoldingsField | null)[]>([]);
  const [figuresIn, setFiguresIn] = useState<HoldingsFigureUnit | null>(null);
  const sheet = shape.sheets.find((candidate) => candidate.name === headerSheet);
  if (sheet === undefined) return <Notice tone="watch">The workbook has no sheet.</Notice>;
  const { text, problems } = templateText(shape, { headerSheet, fields, figuresIn }, config);
  const changed =
    shape.modifiedAt === null ? '' : `, last changed ${formatDateTime(shape.modifiedAt)}`;
  return (
    <>
      <p className="pb-meta">{`Read from ${shape.name ?? 'the workbook'}${changed}. Its sheets: ${shape.sheets.map((s) => s.name).join(', ')}.`}</p>
      <FluentField label="The sheet whose first row is the header">
        <Select
          value={headerSheet}
          onChange={(_e, d) => {
            setHeaderSheet(d.value);
            setFields([]);
          }}
        >
          {shape.sheets.map((candidate) => (
            <option key={candidate.name} value={candidate.name}>
              {candidate.name}
            </option>
          ))}
        </Select>
      </FluentField>
      <p className="pb-meta">
        Signature of its header row:{' '}
        <code className="pb-holdings-signature" data-testid="team-holdings-signature">
          {sheet.signature}
        </code>
      </p>
      <TableWrap label="Header row">
        <table className="pb-table" aria-label="Header row" data-testid="team-holdings-header">
          <thead>
            <tr>
              <th scope="col">Column</th>
              <th scope="col">Header cell</th>
              <th scope="col">Field it carries</th>
            </tr>
          </thead>
          <tbody>
            {sheet.header.map((cell, i) => (
              <tr key={i}>
                <td>{columnLetters(i)}</td>
                <td>{cell === '' ? MISSING : cell}</td>
                <td>
                  <Select
                    aria-label={`Field carried by column ${columnLetters(i)}`}
                    value={fields[i] ?? ''}
                    onChange={(_e, d) => {
                      const next = [...fields];
                      next[i] = HOLDINGS_FIELDS.find((field) => field === d.value) ?? null;
                      setFields(next);
                    }}
                  >
                    <option value="">Not shown on this page</option>
                    {HOLDINGS_FIELDS.map((field) => (
                      <option key={field} value={field}>
                        {holdingsFieldLabel(field)}
                      </option>
                    ))}
                  </Select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <FluentField label="The unit the workbook's figures are written in">
        <Select
          value={figuresIn ?? ''}
          onChange={(_e, d) =>
            setFiguresIn(HOLDINGS_FIGURE_UNITS.find((unit) => unit === d.value) ?? null)
          }
        >
          <option value="">Not chosen</option>
          {HOLDINGS_FIGURE_UNITS.map((unit) => (
            <option key={unit} value={unit}>
              {HOLDINGS_UNIT_LABELS[unit]}
            </option>
          ))}
        </Select>
      </FluentField>
      {problems.length === 0 ? (
        <Notice tone="good">Complete: the configuration&apos;s own rules accept this text.</Notice>
      ) : (
        problems.map((problem) => (
          <Notice key={problem} tone="watch">
            {problem}
          </Notice>
        ))
      )}
      <FluentField label="Template and column mapping, to copy">
        <Textarea
          className="pb-holdings-text"
          readOnly
          resize="vertical"
          rows={12}
          value={text}
          data-testid="team-holdings-template-text"
        />
      </FluentField>
    </>
  );
}
