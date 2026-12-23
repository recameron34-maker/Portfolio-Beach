import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { differences, shownIn } from './same-table.js';
import type { TableFileRead } from './same-table.js';

/*
 * The comparison every test of a download rests on (decision 0041, D31) finds what is wrong: one
 * that never complains would prove nothing.
 */

type Row = TableFileRead['rows'][number];
const text = (words: string): Row[number] => ({ text: words, format: 'text' });
const money = (figure: string): Row[number] => ({ text: figure, format: '#,##0.00' });
const nothing: Row[number] = { text: '', format: 'none' };

const shown = (
  body: ReactNode,
  headings: readonly ReactNode[] = ['Vehicle', 'Fair value', 'As of', 'Actions'],
): ReturnType<typeof shownIn> => {
  render(
    <table>
      <thead>
        <tr>
          {headings.map((heading, c) => (
            <th key={c}>{heading}</th>
          ))}
        </tr>
      </thead>
      <tbody>{body}</tbody>
    </table>,
  );
  return shownIn(screen.getByRole('table'));
};
const TWO = (
  <>
    <tr>
      <td>Sample Beach Co-Invest I</td>
      <td>$12.5M</td>
      <td>Jun 30, 2025</td>
      <td>Open</td>
    </tr>
    <tr>
      <td>
        Trial Lagoon Fund II<span>Waived: nobody signs</span>
      </td>
      <td>-</td>
      <td>-</td>
      <td>Open</td>
    </tr>
  </>
);
const HEADINGS = ['Vehicle', 'Fair value', 'As of'];
const FIRST: Row = [
  text('Sample Beach Co-Invest I'),
  money('12450950.25'),
  { text: '2025-06-30', format: 'mmm d, yyyy' },
];
const SECOND: Row = [text('Trial Lagoon Fund II'), nothing, nothing];

afterEach(cleanup);

describe('whether a file is the table it was made from', () => {
  it('finds nothing where each figure in full is what the page shows rounded', () => {
    expect(differences(shown(TWO), { headings: HEADINGS, rows: [FIRST, SECOND] })).toEqual([]);
  });

  it('finds a figure, a day, a name and a blank that are not the ones on the page', () => {
    const wrong: Row = [
      text('Sample Beach Co-Invest II'),
      money('12550950.25'),
      { text: '2025-03-31', format: 'mmm d, yyyy' },
    ];
    expect(
      differences(shown(TWO), {
        headings: HEADINGS,
        rows: [wrong, [text('Trial Lagoon Fund II'), money('0'), nothing]],
      }),
    ).toEqual([
      'row 1, Vehicle: "Sample Beach Co-Invest I" is not "Sample Beach Co-Invest II"',
      'row 1, Fair value: "$12.5M" is not 12550950.25',
      'row 1, As of: "Jun 30, 2025" is not 2025-03-31',
      'row 2, Fair value: "-" shows no figure, the file has 0',
    ]);
    cleanup();
    expect(
      differences(shown(TWO), {
        headings: HEADINGS,
        rows: [[FIRST[0]!, nothing, nothing], SECOND],
      }),
    ).toEqual([
      'row 1, Fair value: the page says "$12.5M", the file nothing',
      'row 1, As of: the page says "Jun 30, 2025", the file nothing',
    ]);
  });

  it('finds a row or a column too few, and columns in another order', () => {
    const table = shown(TWO);
    expect(differences(table, { headings: HEADINGS, rows: [FIRST] })).toEqual([
      'the page has 2 rows, the file 1',
    ]);
    const without = (row: Row): Row => row.slice(0, 2);
    expect(
      differences(table, {
        headings: HEADINGS.slice(0, 2),
        rows: [without(FIRST), without(SECOND)],
      }),
    ).toEqual(['the file has no column "As of"']);
    expect(
      differences(table, {
        headings: ['As of', 'Vehicle', 'Fair value'],
        rows: [FIRST, SECOND].map(([name, value, day]) => [day!, name!, value!]),
      }),
    ).toEqual(['the columns stand in another order: As of, Vehicle, Fair value']);
  });

  it('holds a cell of several facts to a column for each, and says what the file leaves out', () => {
    const headings = ['Position', 'Notice', 'Submitted', 'Target range'];
    const table = shown(
      <tr>
        <td>
          <a href="#one">Trial Cedar Holdings</a>
          <span>
            <span>IV-0042</span>
            <span>Sample Beach Co-Invest I</span>
          </span>
        </td>
        <td>
          Capital call<span>Example Growth Partners III</span>
        </td>
        <td>
          Avery Example<span>Jun 30, 2025</span>
        </td>
        <td>10.0% to 25.0%</td>
      </tr>,
      headings,
    );
    const row: Row = [
      text('IV-0042'),
      text('Trial Cedar Holdings'),
      text('Sample Beach Co-Invest I'),
      text('Capital call'),
      text('Example Growth Partners III'),
      text('Avery Example'),
      { text: '2025-06-30T14:05:00.000Z', format: 'mmm d, yyyy hh:mm' },
      { text: '0.1', format: '0.0%' },
      { text: '0.25', format: '0.0%' },
    ];
    const columns = [
      'Inv #',
      'Company',
      'Vehicle',
      'Type',
      'Company or fund',
      'Submitted by',
      'Submitted at (UTC)',
      'Target from',
      'Target to',
    ];
    expect(differences(table, { headings: columns, rows: [row] })).toEqual([]);

    const wrong = [...row];
    wrong[2] = nothing;
    wrong[8] = { text: '0.3', format: '0.0%' };
    expect(differences(table, { headings: columns, rows: [wrong] })).toEqual([
      'row 1, Position: the file has no "Sample Beach Co-Invest I"',
      'row 1, Target range: "10.0% to 25.0%" is not 0.3',
    ]);
  });

  it('reads what is stacked in a cell in one line of the file, and a link to a paper as one on record', () => {
    const headings = ['Flags', 'Document', 'Fair value'];
    const table = shown(
      <tr>
        <td>
          <ul>
            <li>Covenant waiver</li>
            <li>Past maturity</li>
          </ul>
        </td>
        <td>
          <a href="#paper">Open document</a>
        </td>
        <td>
          $25.0M<span>Mar 31, 2015</span>
        </td>
      </tr>,
      headings,
    );
    const row: Row = [text('Covenant waiver; Past maturity'), text('On record'), money('25000000')];
    expect(differences(table, { headings, rows: [row] })).toEqual([]);
    const other: Row = [text('Covenant waiver; Negative EBITDA'), text('On record'), money('31')];
    expect(differences(table, { headings, rows: [other] })).toEqual([
      'row 1, Flags: "Covenant waiver Past maturity" is not "Covenant waiver; Negative EBITDA"',
      'row 1, Fair value: "$25.0M Mar 31, 2015" is not 31',
    ]);
  });

  it('asks the file for no column of what can be done, and for one that also says something', () => {
    const headings = ['Vehicle', 'Confirm', <span className="pb-visually-hidden">Open it</span>];
    const row = (says: ReactNode): ReactNode => (
      <tr>
        <td>Sample Beach Co-Invest I</td>
        <td>
          <button type="button">Confirm</button>
          {says}
        </td>
        <td>
          <a href="#one">Open</a>
        </td>
      </tr>
    );
    const file = { headings: ['Vehicle'], rows: [[text('Sample Beach Co-Invest I')]] };
    expect(differences(shown(row(null), headings), file)).toEqual([]);
    cleanup();
    expect(differences(shown(row('Entered by you'), headings), file)).toEqual([
      'the file has no column "Confirm"',
    ]);
  });

  it('asks the file for the figure a button says', () => {
    const headings = ['Vehicle', 'Comments'];
    const rows = ['2 comments', 'Comment'].map((says) => (
      <tr key={says}>
        <td>Sample Beach Co-Invest I</td>
        <td>
          <button type="button">{says}</button>
        </td>
      </tr>
    ));
    const count = (comments: string): Row => [
      text('Sample Beach Co-Invest I'),
      { text: comments, format: '#,##0' },
    ];
    expect(
      differences(shown(rows, headings), { headings, rows: [count('2'), count('0')] }),
    ).toEqual([]);
    cleanup();
    expect(
      differences(shown(rows, headings), { headings, rows: [count('3'), count('0')] }),
    ).toEqual(['row 1, Comments: "2 comments" is not 3']);
    cleanup();
    expect(
      differences(shown(rows, headings), {
        headings: ['Vehicle'],
        rows: [count('2').slice(0, 1), count('0').slice(0, 1)],
      }),
    ).toEqual(['the file has no column "Comments"']);
  });

  it('holds a card to every column it speaks of', () => {
    const says = ['Deal', 'Target', 'Deal lead'];
    const card = 'Project Cove\nCove Health Partners\nNo deal lead\n$14.0M\n9 days';
    const cards = { headings: says, rows: [says.map(() => card)], isCards: true };
    const row = (target: string): Row => [text('Project Cove'), money(target), nothing];
    expect(differences(cards, { headings: says, rows: [row('14000000')] })).toEqual([]);
    expect(differences(cards, { headings: says, rows: [row('15000000')] })).toEqual([
      'row 1, Target: "Project Cove Cove Health Partners No deal lead $14.0M 9 days" is not 15000000',
    ]);
  });

  it('counts no line that only names or opens what is under it, and knows a row that stands indented under its group', () => {
    const table = shown(
      <>
        <tr>
          <th scope="rowgroup">Every vehicle</th>
          <td>$25.0M</td>
          <td />
          <td />
        </tr>
        <tr>
          <th>Sample Beach Co-Invest I</th>
          <td>$12.5M</td>
          <td>Jun 30, 2025</td>
          <td />
        </tr>
        <tr>
          <td colSpan={4}>
            <button type="button">Client breakdown (1 line)</button>
          </td>
        </tr>
        <tr>
          <td>Example Pension Trust</td>
          <td>$12.5M</td>
          <td>Jun 30, 2025</td>
          <td />
        </tr>
      </>,
    );
    const headings = ['Vehicle', 'Line', 'Fair value', 'As of'];
    const row = (line: string): Row => [FIRST[0]!, text(line), FIRST[1]!, FIRST[2]!];
    expect(
      differences(table, { headings, rows: [row('Total'), row('Example Pension Trust')] }),
    ).toEqual([]);
    expect(
      differences(table, { headings, rows: [row('Total'), row('Trial Pension Trust')] }),
    ).toEqual(['row 2, Vehicle: "Example Pension Trust" is not "Sample Beach Co-Invest I"']);
  });
});
