import { describe, expect, it } from 'vitest';
import type { BookFinding, BookReading, BookRecord } from '@pb/contracts';
import { bookReading } from '@pb/contracts';
import { investmentsFor, recordLacked, withSubjects } from './about-paper.js';
import { askedBy, thingsToSettle } from './book.js';
import { rowsWithProblems } from './settle.js';
import { standInBook, STAND_IN_FILES } from './test-api.js';

const book = standInBook();
const lacking: BookFinding = {
  code: 'no_commitment',
  severity: 'error',
  message: 'No commitment to Sample Ridge Capital IV is on record.',
  field: 'fund',
  cell: 'page 1',
};
/** A paper of the stand-in, whose rows say what is given here. */
const paperSaying = (fileName: string, ...findings: BookFinding[]): BookReading => {
  const read = bookReading.parse(
    book.answer('POST', '/api/v1/book/readings', { fileName, contentBase64: 'AAAA' })?.body,
  );
  return {
    ...read,
    rows: read.rows.map((row) => ({ ...row, effect: 'problem' as const, findings })),
  };
};
const holding = (n: number, company: string, vehicle: string, fund: string | null): BookRecord => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  title: `${company} in ${vehicle}`,
  values: { investmentNumber: `T-00${n}`, company, vehicle, fund },
  source: null,
  updatedAt: null,
});

describe('a paper about something that is not on record', () => {
  it('asks what it is about, once for the paper, and counts no other problem', () => {
    const call = withSubjects(paperSaying(STAND_IN_FILES.call, lacking));
    expect(call.sheets[0]?.needs).toEqual([
      expect.objectContaining({ field: 'investmentNumber', reason: lacking.message }),
    ]);
    expect(askedBy(call).map((item) => item.key)).toEqual(['need|capital-call|investmentNumber']);
    expect(rowsWithProblems(call)).toBe(0);
    expect(thingsToSettle(call, {})).toBe(1);
  });

  it('asks it of each paper of a file', () => {
    const two = withSubjects(paperSaying(STAND_IN_FILES.bundle, lacking));
    expect(two.sheets.map((sheet) => sheet.needs.length)).toEqual([1, 1]);
  });

  it('asks it of a sheet that is laid out as a paper', () => {
    const two = withSubjects(paperSaying(STAND_IN_FILES.laidOut, lacking));
    expect(two.sheets.map((sheet) => sheet.needs.length)).toEqual([1, 1]);
  });

  it('asks nothing of a list, of the companies of one report, or for another reason', () => {
    for (const [name, finding] of [
      [STAND_IN_FILES.holdings, lacking],
      [STAND_IN_FILES.report, lacking],
      [STAND_IN_FILES.call, { ...lacking, code: 'not_date' }],
    ] as const) {
      const reading = paperSaying(name, finding);
      expect(withSubjects(reading), name).toEqual(reading);
    }
  });

  it('starts the form for what is missing from the names on record, or as the paper has them', () => {
    const [row] = paperSaying(STAND_IN_FILES.call, lacking).rows;
    if (row === undefined) throw new Error('the paper is one row');
    const links = [
      {
        ...link('vehicle', 'Sample Beach Co-Invest I, L.P.'),
        recordName: 'Sample Beach Co-Invest I',
      },
      link('fund', 'Example Growth Fund IV'),
    ];
    expect(recordLacked({ ...row, links })).toEqual({
      kind: 'commitment',
      begin: { vehicle: 'Sample Beach Co-Invest I', fund: 'Example Growth Fund IV' },
    });
    const held = [{ ...lacking, code: 'no_investment' }];
    expect(recordLacked({ ...row, links, findings: held })?.kind).toBe('holding');
    expect(recordLacked({ ...row, links, findings: [] })).toBeNull();
  });

  it('offers the investments of its vehicle, those held through its fund first', () => {
    const [row] = paperSaying(STAND_IN_FILES.call, lacking).rows;
    if (row === undefined) throw new Error('the paper is one row');
    const holdings = [
      holding(1, 'Trial Cedar Holdings', 'Sample Beach Co-Invest I', null),
      holding(
        2,
        'Sample Dune Logistics',
        'Sample Beach Co-Invest I',
        'Example Growth Partners III',
      ),
      holding(3, 'Example Lantern Software', 'Trial Shore Continuation Vehicle', null),
    ];
    const vehicle = {
      ...link('vehicle', 'Sample Beach Co-Invest I, L.P.'),
      recordName: 'Sample Beach Co-Invest I',
    };
    const fund = {
      ...link('fund', 'Example Growth Partners III, L.P.'),
      recordName: 'Example Growth Partners III',
    };
    expect(investmentsFor({ ...row, links: [vehicle, fund] }, holdings)).toEqual([
      { value: 'T-002', words: 'Sample Dune Logistics' },
      { value: 'T-001', words: 'Trial Cedar Holdings' },
    ]);
    // A paper that names no vehicle could be about any of them, so each says whose it is.
    expect(investmentsFor({ ...row, links: [fund] }, holdings).map((one) => one.words)).toEqual([
      'Sample Dune Logistics in Sample Beach Co-Invest I',
      'Trial Cedar Holdings in Sample Beach Co-Invest I',
      'Example Lantern Software in Trial Shore Continuation Vehicle',
    ]);
    // A vehicle that is not on record holds none of them.
    expect(investmentsFor({ ...row, links: [link('vehicle', 'Trial Tern LP')] }, holdings)).toEqual(
      [],
    );
  });
});

function link(
  party: 'vehicle' | 'fund',
  name: string,
): BookReading['rows'][number]['links'][number] {
  return { party, name, state: 'new', recordId: null, recordName: null, candidates: [] };
}
