import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import type { BookFile } from '@pb/contracts';
import { CoverageNote } from '../../components/CoverageNote.js';
import { DownloadTable, TablesOf } from '../../components/DownloadTable.js';
import { TableWrap } from '../../components/TableWrap.js';
import { Card, SectionHeader } from '../../components/ui.js';
import { useNarrowScreen } from '../../lib/media.js';
import { tableFile } from '../../lib/table-file.js';
import { countOf, isWaiting } from './book.js';
import { figuresColumns, figuresRows, figuresView } from './figures.js';
import type { FigureCell, FiguresLine, FiguresView } from './figures.js';
import { isPartial } from './totals.js';

/** The name of a line: a vehicle by the way to its page, and Home by the way to it. */
function LineName({ line: { id, name, note, isHome } }: { line: FiguresLine }): ReactNode {
  return (
    <>
      {id === null ? (
        name
      ) : (
        <Link to="/portfolio/vehicles/$id" params={{ id }}>
          {name}
        </Link>
      )}
      {isHome ? (
        <>
          , as on <Link to="/">Home</Link>
        </>
      ) : null}
      {note === null ? null : <span className="pb-book-under">{note}</span>}
    </>
  );
}

/** A figure with what it was under it; one that is open says why, under the pointer and out loud. */
function Figure({ cell: { text, why, under } }: { cell: FigureCell }): ReactNode {
  return (
    <>
      {text}
      {why === undefined ? null : <span className="pb-visually-hidden"> {why}</span>}
      {under.map((words) => (
        <span key={words} className="pb-book-was">
          {' '}
          {words}
        </span>
      ))}
    </>
  );
}

function Line({ line }: { line: FiguresLine }): ReactNode {
  return (
    <tr>
      <th scope="row">
        <LineName line={line} />
      </th>
      {line.cells.map((cell) => (
        <td
          key={cell.label}
          className={cell.why === undefined ? 'num' : 'num is-missing'}
          title={cell.why}
        >
          <Figure cell={cell} />
        </td>
      ))}
    </tr>
  );
}

function FiguresTable({ view }: { view: FiguresView }): ReactNode {
  const [first] = view.totals;
  return (
    <TableWrap label={view.title} file="above">
      <table className="pb-table pb-figures" aria-label={view.title}>
        <thead>
          <tr>
            <th scope="col">Vehicle</th>
            {first?.cells.map(({ label }) => (
              <th key={label} scope="col" className="num">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {view.vehicles.map((line) => (
            <Line key={line.id} line={line} />
          ))}
        </tbody>
        <tfoot>
          {view.totals.map((line) => (
            <Line key={line.name} line={line} />
          ))}
        </tfoot>
      </table>
    </TableWrap>
  );
}

/** On a phone each vehicle stands by itself, with each figure beside its name. */
function LineCard({ line }: { line: FiguresLine }): ReactNode {
  return (
    <li className="pb-book-row-card">
      <span className="pb-group-name">
        <LineName line={line} />
      </span>
      <dl className="pb-book-row-facts">
        {line.cells.map((cell) => (
          <div key={cell.label}>
            <dt>{cell.label}</dt>
            <dd>
              <Figure cell={cell} />
            </dd>
          </div>
        ))}
      </dl>
    </li>
  );
}

/**
 * What the book says with the file in it (decision 0041, D23): what each vehicle holds, has paid
 * in, has received and is worth, before the file and after it, as Home and its own page say it.
 * Nothing is shown before a row of the file that can move one of them is in the book.
 */
export function FiguresSection({ file }: { file: BookFile }): ReactNode {
  const narrow = useNarrowScreen();
  if (file.figures === undefined) return null;
  const view = figuresView(file.figures, {
    waits: file.rows.some(
      (row) => row.status === 'flagged' || (isWaiting(row) && row.effect !== 'unchanged'),
    ),
    partial: isPartial(file),
  });
  if (view.isEmpty) return null;
  const ofClients = file.rows.filter(
    ({ kind, status, values }) =>
      kind === 'commitment' && status === 'promoted' && (values.client ?? null) !== null,
  ).length;
  return (
    <Card testId="figures">
      <SectionHeader
        actions={
          <TablesOf id={file.id} name={file.fileName}>
            <DownloadTable
              file={tableFile(
                'file.figures',
                figuresColumns(file.figures),
                figuresRows(file.figures),
              )}
            />
          </TablesOf>
        }
      >
        {view.title}
      </SectionHeader>
      <p className="pb-meta pb-totals-lead">{view.lead}</p>
      {narrow ? (
        <ul className="pb-item-list" aria-label={view.title}>
          {[...view.vehicles, ...view.totals].map((line) => (
            <LineCard key={line.id ?? line.name} line={line} />
          ))}
        </ul>
      ) : (
        <FiguresTable view={view} />
      )}
      {view.others === null ? null : <p className="pb-meta">{view.others}</p>}
      {ofClients === 0 ? null : (
        <p className="pb-meta">
          {countOf('commitment', ofClients)}{' '}
          {ofClients === 1 ? 'belongs to one client and is' : 'belong to one client each and are'}{' '}
          in none of these figures.
        </p>
      )}
      <CoverageNote metrics={view.noted} irr={false} />
    </Card>
  );
}
