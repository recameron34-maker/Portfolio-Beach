import { describe, expect, it } from 'vitest';
import { changesIn } from './records.js';

/* What an event says was written over, from the ways the writers keep it. */

describe('the facts an event keeps with their old value and their new', () => {
  it('reads each fact kept by itself', () => {
    expect(
      changesIn({
        fileName: 'holdings.xlsx',
        amount: { before: '-10.00', after: '-12.00' },
        note: { before: null, after: 'As the statement says' },
        shared: { before: false, after: true },
        state: { before: 'Draft', after: 'Draft' },
      }),
    ).toEqual([
      { field: 'amount', before: '-10.00', after: '-12.00' },
      { field: 'note', before: null, after: 'As the statement says' },
      { field: 'shared', before: 'false', after: 'true' },
    ]);
  });

  it('reads two images under one name, and the lines of a plan by their date', () => {
    expect(
      changesIn({
        ticket: { before: { state: 'Drafted' }, after: { state: 'Withdrawn', amount: '5.00' } },
        plan: {
          before: [{ periodEnd: '2026-12-31', revenue: '150.00' }],
          after: [
            { periodEnd: '2027-12-31', revenue: '175.00' },
            { periodEnd: '2026-12-31', revenue: '160.00' },
          ],
        },
      }),
    ).toEqual([
      { field: 'ticket.state', before: 'Drafted', after: 'Withdrawn' },
      { field: 'ticket.amount', before: null, after: '5.00' },
      { field: 'plan.revenue', on: '2026-12-31', before: '150.00', after: '160.00' },
      { field: 'plan.revenue', on: '2027-12-31', before: null, after: '175.00' },
    ]);
    // A ticket that is drawn up was not there before, and one that is dropped is not there after.
    const ticket = { state: 'Drafted', amount: '5.00' };
    expect(changesIn({ ticket: { before: null, after: ticket } })).toEqual([
      { field: 'ticket.state', before: null, after: 'Drafted' },
      { field: 'ticket.amount', before: null, after: '5.00' },
    ]);
    expect(changesIn({ ticket: { before: ticket, after: null } })).toEqual([
      { field: 'ticket.state', before: 'Drafted', after: null },
      { field: 'ticket.amount', before: '5.00', after: null },
    ]);
  });

  it('reads the two images of the record itself, as a promoted quarter keeps its figures', () => {
    expect(
      changesIn({
        intakeFileId: '0f0e0d0c-0b0a-4908-8706-050403020100',
        rowNo: 4,
        before: { revenueLtm: '100.00', ebitdaLtm: '20.00', netDebt: null },
        after: { revenueLtm: '110.00', ebitdaLtm: '20.00', netDebt: '35.00' },
        figures: { before: { ev: '300.00' }, after: { ev: '320.00' } },
      }),
    ).toEqual([
      { field: 'revenueLtm', before: '100.00', after: '110.00' },
      { field: 'netDebt', before: null, after: '35.00' },
      { field: 'figures.ev', before: '300.00', after: '320.00' },
    ]);
    // An outlook nobody had set has no image before it.
    expect(changesIn({ before: null, after: { outlook: 'full', horizonMonths: 18 } })).toEqual([
      { field: 'outlook', before: null, after: 'full' },
      { field: 'horizonMonths', before: null, after: '18' },
    ]);
  });

  it('says nothing of what is no change', () => {
    const added = { after: { value: '1.00' }, prior: { value: '1.00' } };
    const same = { before: { value: '1.00' }, after: { value: '1.00' }, note: null };
    for (const details of [null, 'text', [], {}, added, same])
      expect(changesIn(details)).toEqual([]);
  });
});
