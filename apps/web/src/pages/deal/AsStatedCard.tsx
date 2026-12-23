import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { StatementBeside, ValueKind } from '@pb/contracts';
import { DownloadTable } from '../../components/DownloadTable.js';
import { TableWrap } from '../../components/TableWrap.js';
import { Card, ReasonCell, SectionHeader, Subhead } from '../../components/ui.js';
import { formatDate, formatMoic, formatMoneyM, formatPct, irrDisplay } from '../../lib/format.js';
import { irrFlagHint } from '../../lib/labels.js';
import { alsoStated, besideWords, SOURCE_NAMES } from '../../lib/stated-words.js';
import { tableFile } from '../../lib/table-file.js';
import type { FileColumn, TableFile } from '../../lib/table-file.js';
import { PAYMENTS_MISSING } from '../../lib/value-words.js';

/** How many dates stand open: the latest say how the record stands, the earlier ones are folded. */
const IN_VIEW = 3;

const NO_PAYMENT = 'No payment on record by then';
const NO_VALUE = 'No Locked valuation by then';

/** One figure of the two lines: what the source states, and ours with why it is not there. */
interface Figure {
  head: string;
  kind: ValueKind;
  stated: (said: StatementBeside) => string | null;
  /** How a stated figure reads. */
  show: (value: string | null) => string;
  ours: (said: StatementBeside) => { value: string | null; text: string; why: string | undefined };
}

const money = (value: string | null, why: string): ReturnType<Figure['ours']> => ({
  value,
  text: formatMoneyM(value),
  why,
});

/** Why the record gives no multiple on the date. */
function noMultiple({ ours, payments }: StatementBeside): string {
  if (payments === 'missing') return PAYMENTS_MISSING;
  if (ours.value === null) return NO_VALUE;
  // With every payment on record it is open only while nothing was paid in.
  return payments === 'dated' ? NO_PAYMENT : 'What was received is not on record';
}

/** Why the record gives nothing that may still be called: nobody made a commitment to a deal. */
const noUnfunded = ({ committed }: StatementBeside['ours']): string =>
  committed === null ? 'No commitment on record' : 'Not known: some payments are not on record';

const FIGURES: readonly Figure[] = [
  {
    head: 'Paid in',
    kind: 'money',
    stated: ({ stated }) => stated.paidIn,
    show: formatMoneyM,
    ours: ({ ours }) => money(ours.paidIn, NO_PAYMENT),
  },
  {
    head: 'Received',
    kind: 'money',
    stated: ({ stated }) => stated.distributions,
    show: formatMoneyM,
    ours: ({ ours }) => money(ours.distributions, NO_PAYMENT),
  },
  {
    head: 'Value',
    kind: 'money',
    stated: ({ stated }) => stated.value,
    show: formatMoneyM,
    ours: ({ ours }) => money(ours.value, NO_VALUE),
  },
  {
    head: 'Multiple',
    kind: 'multiple',
    stated: ({ stated }) => stated.multiple,
    show: formatMoic,
    ours: (said) => ({
      value: said.ours.multiple,
      text: formatMoic(said.ours.multiple),
      why: noMultiple(said),
    }),
  },
  {
    head: 'IRR',
    kind: 'percent',
    stated: ({ stated }) => stated.irr,
    show: formatPct,
    ours: ({ ours }) => ({
      value: ours.irr,
      text: irrDisplay({ grossIrr: ours.irr, irrFlag: ours.irrFlag }),
      why: irrFlagHint(ours.irrFlag),
    }),
  },
  // Last: on a phone it is the figure that may lie past the edge.
  {
    head: 'Unfunded',
    kind: 'money',
    stated: ({ stated }) => stated.unfunded,
    show: formatMoneyM,
    ours: ({ ours }) => money(ours.unfunded, noUnfunded(ours)),
  },
];

/** Whether a figure stands on either line of a statement. */
const isGiven = ({ stated, ours }: Figure, said: StatementBeside): boolean =>
  stated(said) !== null || ours(said).value !== null;

/** One statement: its date and source, the two lines, and in words what sets them apart. */
function Statement({
  said,
  figures,
}: {
  said: StatementBeside;
  figures: readonly Figure[];
}): ReactNode {
  const date = formatDate(said.asOf);
  const source = SOURCE_NAMES[said.source];
  const name = `Stated for ${date}, ${source}`;
  const id = `${said.asOf}-${said.source}`;
  const beside = besideWords(said);
  const also = [alsoStated(said), said.note === null ? null : `Note: ${said.note}`].filter(
    (words) => words !== null,
  );
  return (
    <div className="pb-as-stated">
      <Subhead>
        {date}, <span className="pb-as-stated-source">{source}</span>
      </Subhead>
      {figures.some((figure) => isGiven(figure, said)) ? (
        <TableWrap label={name} file="above">
          <table className="pb-table pb-table-short" aria-label={name}>
            <thead>
              <tr>
                <th>
                  <span className="pb-visually-hidden">Whose figures</span>
                </th>
                {figures.map(({ head }) => (
                  <th key={head} className="num">
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Stated</th>
                {figures.map(({ head, stated, show }) => (
                  <ReasonCell key={head} text={show(stated(said))} why="Not stated" />
                ))}
              </tr>
              <tr>
                <th scope="row">Our record</th>
                {figures.map(({ head, ours }) => {
                  const { text, why } = ours(said);
                  return <ReasonCell key={head} text={text} why={why} />;
                })}
              </tr>
            </tbody>
          </table>
        </TableWrap>
      ) : null}
      {beside.length === 0 ? null : (
        <p className="pb-as-stated-words" data-testid={`beside-${id}`}>
          {beside.join(' ')}
        </p>
      )}
      {also.length === 0 ? null : (
        <p className="pb-meta" data-testid={`also-${id}`}>
          {also.join(' ')}
        </p>
      )}
    </div>
  );
}

/** Every statement in one file: what each source states, and under it our record on its date. */
function statementsFile(
  statements: readonly StatementBeside[],
  figures: readonly Figure[],
): TableFile {
  return tableFile<{ said: StatementBeside; ours: boolean }>(
    'deal.statements',
    [
      ['Stated for', 'day', ({ said }) => said.asOf],
      ['Source', 'text', ({ said }) => SOURCE_NAMES[said.source]],
      ['Whose figures', 'text', ({ ours }) => (ours ? 'Our record' : 'Stated')],
      ...figures.map(
        ({
          head,
          kind,
          stated,
          ours,
        }): FileColumn<{
          said: StatementBeside;
          ours: boolean;
        }> => [
          head,
          kind,
          (row) => {
            if (!row.ours) return stated(row.said);
            const { value, text } = ours(row.said);
            return text === 'NM' ? text : value;
          },
        ],
      ),
      [
        'What sets them apart',
        'text',
        ({ said, ours }) => (ours ? besideWords(said).join(' ') : null),
      ],
      ['Also stated', 'text', ({ said, ours }) => (ours ? null : alsoStated(said))],
      ['Note', 'text', ({ said, ours }) => (ours ? null : said.note)],
    ],
    statements.flatMap((said) => [
      { said, ours: false },
      { said, ours: true },
    ]),
  );
}

/**
 * What schedules and capital account statements state of the position, the newest first, each over
 * what our record gives on the same date (docs/06 section 2, "As stated"; decision 0041, D17). A
 * stated multiple or IRR is theirs: it stands on the source's line and is never shown as ours.
 * The differences and the figures are the API's. A figure nobody states and the record has on none
 * of the dates has no column, a date with none of them has no lines, and a position nobody stated
 * anything of has no card. Every line of each statement stands on the page of its account
 * (decision 0041, D41), which the card leads to.
 */
export function AsStatedCard({
  investmentId,
  statements,
}: {
  investmentId: string;
  statements: readonly StatementBeside[];
}): ReactNode {
  if (statements.length === 0) return null;
  const figures = FIGURES.filter((figure) => statements.some((said) => isGiven(figure, said)));
  const blocks = statements.map((said) => (
    <Statement key={`${said.asOf} ${said.source}`} said={said} figures={figures} />
  ));
  const earlier = blocks.slice(IN_VIEW);
  return (
    <Card testId="as-stated">
      <SectionHeader
        aside="What each source states, over our record on its date"
        actions={
          <>
            <Link to="/data/statements" search={{ account: investmentId }}>
              Line by line
            </Link>
            <DownloadTable file={statementsFile(statements, figures)} />
          </>
        }
      >
        As stated
      </SectionHeader>
      {blocks.slice(0, IN_VIEW)}
      {earlier.length === 0 ? null : (
        <details className="pb-details">
          <summary>
            {earlier.length === 1 ? '1 earlier statement' : `${earlier.length} earlier statements`}
          </summary>
          {earlier}
        </details>
      )}
    </Card>
  );
}
