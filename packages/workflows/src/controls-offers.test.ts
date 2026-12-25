import { describe, expect, it } from 'vitest';
import {
  answerGiven,
  closingsOfMonth,
  confirmationStands,
  daysToAnswer,
  decisionMatches,
  findDecisions,
  fundBefore,
  fundsBefore,
  fundsComingBack,
  logOffers,
  raiseWhen,
  summarizeAnswers,
} from './controls-offers.js';

const deal = {
  stage: 'Screening',
  outcome: null,
  decidedOn: null,
  stageEnteredOn: '2026-03-12',
  approvedOn: null,
};

describe('what a deal was answered', () => {
  it('is nothing while it is in flight, whatever the committee said of it', () => {
    for (const stage of ['Sourced', 'Screening', 'Prescreen', 'Diligence', 'IC'])
      expect(answerGiven({ ...deal, stage, approvedOn: '2026-03-10' })).toEqual({
        answer: 'open',
        answeredOn: null,
      });
  });
  it('is taken on the day of the approval, and passed on the day it was passed', () => {
    for (const stage of ['Approved', 'Closing', 'Closed'])
      expect(answerGiven({ ...deal, stage, approvedOn: '2026-03-10' })).toEqual({
        answer: 'taken',
        answeredOn: '2026-03-10',
      });
    expect(answerGiven({ ...deal, stage: 'Passed' })).toEqual({
      answer: 'passed',
      answeredOn: '2026-03-12',
    });
  });
  it('is the one its row gives when it was brought in finished, and has no day nobody gave', () => {
    const old = { ...deal, stage: 'Passed', outcome: 'deal_outcome.passed' };
    expect(answerGiven({ ...old, decidedOn: '2019-05-06' }).answeredOn).toBe('2019-05-06');
    expect(answerGiven(old).answeredOn).toBeNull();
    expect(answerGiven({ ...old, stage: 'Closed', outcome: 'deal_outcome.taken' })).toEqual({
      answer: 'taken',
      answeredOn: null,
    });
  });
});

describe('days to answer', () => {
  it('run from the offer, and are not known without a day or the wrong way round', () => {
    expect(daysToAnswer('2026-01-01', '2026-01-12')).toBe(11);
    expect(daysToAnswer('2026-01-01', '2026-01-01')).toBe(0);
    expect(daysToAnswer('2026-01-01', null)).toBeNull();
    expect(daysToAnswer('2026-01-02', '2026-01-01')).toBeNull();
  });
  it('are summed up by their median, over the answers whose days are known', () => {
    const offers = [
      { answer: 'taken' as const, days: 4 },
      { answer: 'passed' as const, days: 30 },
      { answer: 'passed' as const, days: null },
      { answer: 'open' as const, days: null },
    ];
    expect(summarizeAnswers(offers)).toEqual({
      offers: 4,
      open: 1,
      taken: 1,
      passed: 2,
      medianDays: 17,
      daysKnown: 2,
    });
    expect(summarizeAnswers([...offers, { answer: 'taken', days: 5 }]).medianDays).toBe(5);
    expect(summarizeAnswers([]).medianDays).toBeNull();
  });
});

describe('the log of offers', () => {
  const north = { id: 's1', name: 'Example North Partners' };
  const south = { id: 's2', name: 'Example South Partners' };
  const offer = {
    sponsor: north,
    answer: 'taken' as const,
    days: 4,
    currency: 'USD',
    asked: '10000000.00',
    received: '6000000.00',
  };
  it('counts for each sponsor, the one with the most offers first, and sums a currency by itself', () => {
    const rows = [
      { ...offer, sponsor: south },
      offer,
      { ...offer, answer: 'passed' as const, days: 8, asked: null, received: null },
      { ...offer, currency: 'EUR', asked: '1000000.10', received: null },
    ];
    const log = logOffers(rows);
    expect(log.items).toBe(rows);
    expect(log.sponsors.map((s) => [s.sponsor.name, s.summary.offers])).toEqual([
      ['Example North Partners', 3],
      ['Example South Partners', 1],
    ]);
    expect(log.total).toMatchObject({ offers: 4, taken: 3, passed: 1, medianDays: 4 });
    // An amount nobody gave is no 0: it is left out, and a currency without any has none.
    expect(log.total.amounts).toEqual([
      { currency: 'EUR', asked: '1000000.10', received: null },
      { currency: 'USD', asked: '20000000.00', received: '12000000.00' },
    ]);
    // A deal we took that does not say what we received leaves that sum short, and is counted.
    expect(log.total.takenWithoutAmount).toBe(1);
    expect(log.sponsors.map((s) => s.summary.takenWithoutAmount)).toEqual([1, 0]);
  });
  it('says nothing of an empty book', () => {
    expect(logOffers([])).toEqual({
      total: {
        offers: 0,
        open: 0,
        taken: 0,
        passed: 0,
        medianDays: null,
        daysKnown: 0,
        amounts: [],
        takenWithoutAmount: 0,
      },
      sponsors: [],
      items: [],
    });
  });
});

describe('a fund that comes back to the market', () => {
  it('is due on its day, soon within the months of the config, and unknown without a day', () => {
    expect(raiseWhen('2026-06-30', '2026-06-30', 12)).toBe('due');
    expect(raiseWhen('2027-06-30', '2026-06-30', 12)).toBe('soon');
    expect(raiseWhen('2027-07-01', '2026-06-30', 12)).toBe('later');
    expect(raiseWhen(null, '2026-06-30', 12)).toBe('unknown');
  });
});

describe('the fund before this one', () => {
  const fund = (id: string, vintage: number | null, strategy: string | null = 'buyout') => ({
    id,
    vintage,
    strategy,
  });
  it('is the one with the latest earlier vintage, of the same strategy', () => {
    const others = [fund('one', 2015), fund('two', 2019), fund('growth', 2022, 'growth')];
    expect(fundBefore(fund('three', 2024), others)).toBe('two');
    expect(fundBefore(fund('three', 2024, null), others)).toBe('growth');
  });
  it('is left to a person where the record leaves a doubt', () => {
    expect(fundBefore(fund('three', 2024), [fund('a', 2019), fund('b', 2019)])).toBeNull();
    expect(fundBefore(fund('three', 2024), [fund('a', 2019), fund('b', null)])).toBeNull();
    expect(fundBefore(fund('three', null), [fund('a', 2019)])).toBeNull();
    expect(fundBefore(fund('three', 2024), [fund('three', 2024), fund('b', 2024)])).toBeNull();
    expect(fundBefore(fund('three', 2024), [])).toBeNull();
  });
});

describe('the search of the decisions', () => {
  const row = {
    dealName: 'Project Example Kite',
    companyName: 'Trial Kite Works',
    sponsor: { id: 's1', name: 'Sample North Partners' },
    decision: 'passed',
    decidedOn: '2026-03-12',
    passReasonCode: 'pass_reason.valuation',
    note: 'Too much of it with one customer',
    conditions: [],
  };
  it('asks that every part given holds', () => {
    expect(decisionMatches(row, {})).toBe(true);
    expect(decisionMatches(row, { q: 'KITE works' })).toBe(true);
    expect(decisionMatches(row, { q: 'example', sponsorId: 's1', decision: 'passed' })).toBe(true);
    expect(decisionMatches(row, { q: 'cedar' })).toBe(false);
    expect(decisionMatches({ ...row, note: null }, { q: 'customer' })).toBe(false);
    expect(decisionMatches(row, { sponsorId: 's2' })).toBe(false);
    expect(decisionMatches(row, { decision: 'approved' })).toBe(false);
    expect(decisionMatches(row, { passReasonCode: 'pass_reason.timing' })).toBe(false);
  });
  it('reads the words of a decision as well as the names: the note, the conditions and the sponsor', () => {
    expect(decisionMatches(row, { q: 'one Customer' })).toBe(true);
    expect(decisionMatches(row, { q: 'north partners' })).toBe(true);
    const approved = { ...row, note: null, conditions: ['A cap on fees', 'A board seat'] };
    expect(decisionMatches(approved, { q: 'board seat' })).toBe(true);
  });
  it('looks for words as every list does: each by its beginning, in any order, with a sign as a space', () => {
    const approved = { ...row, note: null, conditions: ['A cap on fees', 'A board seat'] };
    expect(decisionMatches(approved, { q: 'board kite, fee' })).toBe(true);
    expect(decisionMatches(approved, { q: 'oard' })).toBe(false);
    expect(decisionMatches(approved, { q: '%' })).toBe(false);
  });
  it('takes both ends of a range, and leaves out a decision without a day', () => {
    expect(decisionMatches(row, { from: '2026-03-12', to: '2026-03-12' })).toBe(true);
    expect(decisionMatches(row, { from: '2026-03-13' })).toBe(false);
    expect(decisionMatches(row, { to: '2026-03-11' })).toBe(false);
    expect(decisionMatches({ ...row, decidedOn: null }, { from: '2000-01-01' })).toBe(false);
    expect(decisionMatches({ ...row, decidedOn: null }, { to: '2100-01-01' })).toBe(false);
  });
});

describe('the funds before a fund', () => {
  const fund = (id: string, vintage: number | null, strategy: string | null = null) => ({
    id,
    name: `Example Growth Partners ${id}`,
    vintage,
    strategy,
  });
  const funds = [fund('I', 2014), fund('II', 2018), fund('III', 2022), fund('X', null)];
  const ids = (list: { funds: { id: string }[] }) => list.funds.map((f) => f.id);

  it('puts the one it follows first, then the newest, and keeps the later ones out', () => {
    // One fund has no vintage, so which one came before is for a person to say.
    const unsaid = fundsBefore('III', null, funds);
    expect(unsaid).toMatchObject({ previousId: null, previousBy: null });
    expect(ids(unsaid)).toEqual(['II', 'I', 'X']);
    const said = fundsBefore('III', 'I', funds);
    expect(said).toMatchObject({ previousId: 'I', previousBy: 'stated' });
    expect(ids(said)).toEqual(['I', 'II', 'X']);
    const known = fundsBefore('II', null, funds.slice(0, 3));
    expect(known).toMatchObject({ previousId: 'I', previousBy: 'vintage' });
    expect(ids(known)).toEqual(['I']);
  });
  it('takes a fund that is not on record yet as the newest', () => {
    const list = fundsBefore(null, null, funds.slice(0, 3));
    expect(list).toMatchObject({ previousId: 'III', previousBy: 'vintage' });
    expect(ids(list)).toEqual(['III', 'II', 'I']);
  });
  it('leaves it to a person which one came before a fund whose own vintage nobody gave', () => {
    const list = fundsBefore('X', null, funds);
    expect(list).toMatchObject({ previousId: null, previousBy: null });
    expect(ids(list)).toEqual(['III', 'II', 'I']);
  });
  it('never takes a fund for the one before itself, as when two entries of one fund were joined', () => {
    const joined = fundsBefore('II', 'II', funds.slice(0, 3));
    expect(joined).toMatchObject({ previousId: 'I', previousBy: 'vintage' });
    expect(ids(joined)).toEqual(['I']);
  });
  it('does not take a fund of another sponsor for the one before it', () => {
    expect(fundsBefore('II', 'elsewhere', funds.slice(0, 3))).toMatchObject({
      previousId: null,
      previousBy: null,
    });
  });
});

describe('the funds that come back', () => {
  const fund = (id: string, vintage: number, nextRaiseOn: string | null, sponsorId = 's1') => ({
    id,
    name: `Example Growth Partners ${id}`,
    vintage,
    strategy: null,
    sponsorId,
    nextRaiseOn,
  });
  const funds = [
    fund('I', 2014, '2017-01-01'),
    fund('II', 2018, null),
    fund('other', 2019, '2026-09-01', 's2'),
  ];
  it('leaves out one that was followed, and has the ones without a day last', () => {
    expect(fundsComingBack(funds, []).map((r) => [r.fund.id, r.nextDeal])).toEqual([
      ['other', null],
      ['II', null],
    ]);
  });
  it('keeps one whose next fund is a deal that is still open, with that deal', () => {
    const deal = {
      id: 'd1',
      name: 'Project Example Elm',
      sponsorFundId: 'II',
      previousFundId: null,
    };
    expect(fundsComingBack(funds, [deal])[0]).toMatchObject({
      fund: { id: 'I' },
      nextDeal: { id: 'd1', name: 'Project Example Elm' },
    });
    // Somebody said which fund came before it, and the next fund is not on record.
    const said = { ...deal, sponsorFundId: null, previousFundId: 'other' };
    expect(fundsComingBack(funds, [said])[0]).toMatchObject({ nextDeal: { id: 'd1' } });
  });
  it('takes no deal into a fund for the one after that fund', () => {
    // Two entries of one fund were joined, and the deal named both of them.
    const deal = {
      id: 'd1',
      name: 'Project Example Elm',
      sponsorFundId: 'II',
      previousFundId: 'II',
    };
    expect(fundsComingBack(funds, [deal]).map((r) => [r.fund.id, r.nextDeal?.id])).toEqual([
      ['I', 'd1'],
      ['other', undefined],
      ['II', undefined],
    ]);
  });
});

describe('the list of decisions', () => {
  const row = (id: string, dealName: string, decidedOn: string | null, code: string | null) => ({
    id,
    dealName,
    companyName: 'Trial Kite Works',
    sponsor: { id: 's1', name: 'Example North Partners' },
    decision: 'passed',
    decidedOn,
    passReasonCode: code,
    note: null,
    conditions: [],
  });
  const all = [
    row('1', 'Project Example Elm', null, null),
    row('2', 'Project Example Ash', '2026-03-12', 'pass_reason.valuation'),
    row('3', 'Project Example Oak', '2026-04-01', 'pass_reason.timing'),
    row('4', 'Project Example Fir', '2026-03-12', 'pass_reason.timing'),
  ];
  it('has the newest first and those without a day last', () => {
    const list = findDecisions(all, {}, { limit: 10 });
    expect(list?.items.map((r) => r.id)).toEqual(['3', '2', '4', '1']);
    expect(list).toMatchObject({ found: 4, total: 4, last: null });
  });
  it('says how many it found of how many, and what there is to search by whatever was found', () => {
    const list = findDecisions(all, { passReasonCode: 'pass_reason.timing' }, { limit: 1 });
    expect(list?.items.map((r) => r.id)).toEqual(['3']);
    expect(list).toMatchObject({ found: 2, total: 4 });
    expect(list?.sponsors).toEqual([{ id: 's1', name: 'Example North Partners' }]);
    expect(list?.passReasons).toEqual(['pass_reason.timing', 'pass_reason.valuation']);
  });
  it.each([1, 2, 3, 4])('is read to its end %i at a time, each once', (limit) => {
    const read: string[] = [];
    let after: string | undefined;
    do {
      const part = findDecisions(all, {}, { limit, after });
      expect(part?.found).toBe(4);
      read.push(...(part?.items ?? []).map((r) => r.id));
      after = part?.last?.id;
    } while (after !== undefined);
    expect(read).toEqual(['3', '2', '4', '1']);
  });
  it('goes on from nowhere when the decision to go on from is not found', () => {
    expect(findDecisions(all, {}, { limit: 2, after: 'gone' })).toBeNull();
    // It is on record, and this search does not find it.
    const search = { passReasonCode: 'pass_reason.timing' };
    expect(findDecisions(all, search, { limit: 2, after: '2' })).toBeNull();
  });
});

describe('the closings of a month', () => {
  const closing = (closingId: string, closeDate: string, isCurrent?: boolean) => ({
    closingId,
    dealName: `Project Example ${closingId}`,
    closeDate,
    confirmed: isCurrent === undefined ? null : { isCurrent },
  });
  const all = [
    closing('a', '2026-05-29', true),
    closing('b', '2026-04-30', false),
    closing('c', '2026-04-10', true),
    closing('d', '2026-03-31'),
  ];
  it('opens on the newest month in which one is to confirm, by the day they closed', () => {
    const list = closingsOfMonth(all, undefined, '2026-06-15');
    expect(list.month).toBe('2026-04');
    expect(list.items.map((r) => r.closingId)).toEqual(['c', 'b']);
    // One whose date or amount moved since somebody looked is to confirm again.
    expect(list.months).toEqual([
      { month: '2026-05', closings: 1, open: 0 },
      { month: '2026-04', closings: 2, open: 1 },
      { month: '2026-03', closings: 1, open: 1 },
    ]);
  });
  it('opens on the newest when all are confirmed, and on this month when there is none', () => {
    expect(closingsOfMonth([all[0]!, all[2]!], undefined, '2026-06-15').month).toBe('2026-05');
    expect(closingsOfMonth([], undefined, '2026-06-15')).toEqual({
      month: '2026-06',
      items: [],
      months: [],
    });
  });
  it('gives the month that was asked for, with nothing in it when none closed then', () => {
    const list = closingsOfMonth(all, '2026-02', '2026-06-15');
    expect(list.month).toBe('2026-02');
    expect(list.items).toEqual([]);
    expect(list.months).toHaveLength(3);
  });
});

describe('a closing somebody confirmed', () => {
  const closing = { closeDate: '2026-02-27', commitmentAmount: '5000000.00' };
  it('stands until its date or its amount is another', () => {
    expect(
      confirmationStands(closing, { closedOn: '2026-02-27', commitmentAmount: '5000000' }),
    ).toBe(true);
    expect(
      confirmationStands(closing, { closedOn: '2026-02-26', commitmentAmount: '5000000.00' }),
    ).toBe(false);
    expect(
      confirmationStands(closing, { closedOn: '2026-02-27', commitmentAmount: '5000000.01' }),
    ).toBe(false);
  });
});
