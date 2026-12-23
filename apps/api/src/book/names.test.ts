import { describe, expect, it } from 'vitest';
import { NameBook, areNear, inLaw } from './names.js';

describe('names that a person must be asked about', () => {
  it.each([
    // A letter or two apart.
    ['Trial Cedar Holdings', 'Trial Ceder Holdings'],
    ['Example Growth Partners III', 'Example Growht Partners III'],
    ['Acme', 'Acne'],
    // The same name with and without its legal form, or with a word people leave out.
    ['Trial Cedar', 'Trial Cedar Holdings, Inc.'],
    ['Example Capital', 'Example Capital Partners LLC'],
    ['Sample Ridge', 'The Sample Ridge Group'],
    ['Example Growth Partners III', 'Example Growth Fund III, L.P.'],
    // One series number written in two ways, or left out.
    ['Example Growth Partners III', 'Example Growth Partners 3'],
    ['Example Growth Partners', 'Example Growth Partners III'],
    ['Example Growth Partners III', 'Example Growth Partners III-A'],
    // A slip in a word of a long name: a letter, two letters swapped, or a word cut in two.
    ['Example Larch Retirement System', 'Example Larsh Retirement System'],
    ['Example Larch Retirement System', 'Example Larhc Retirement System'],
    ['Example Larch Retirement System', 'Example Larch Retirment Systems'],
    ['Example Bluewater Foods', 'Example Blue Watr Foods'],
    // A short word left out.
    ['Example Fir Foundation', 'Example Foundation'],
  ])('%s and %s', (a, b) => {
    expect(areNear(a, b)).toBe(true);
    expect(areNear(b, a)).toBe(true);
  });

  it.each([
    // The members of a series.
    ['Example Growth Partners III', 'Example Growth Partners IV'],
    ['Example Growth Partners III', 'Example Growth Partners II'],
    ['Sample Beach Co-Invest I', 'Sample Beach Co-Invest II'],
    ['Trial Vehicle A', 'Trial Vehicle B'],
    ['Trial Program 2021', 'Trial Program 2022'],
    ['Example Fund III-A', 'Example Fund III-B'],
    // Two managers who share a first word.
    ['Example Capital', 'Example Ventures'],
    ['Example Growth Partners', 'Example Buyout Partners'],
    ['Trial Cedar Holdings', 'Trial Maple Holdings'],
    ['Example', 'Trial'],
    // One word is another word, however long the rest of the name is.
    ['Example Larch Retirement System', 'Example Birch Retirement System'],
    ['Example Teak Insurance Company', 'Example Oak Insurance Company'],
    ['Example Canyon Hickory Payments Group', 'Example Harbor Hickory Payments Group'],
    ['Example Summit Linden Aviation Group', 'Example Summit Laurel Aviation Group'],
    ['Example Elm Summit Partners', 'Example Oak Hill Summit Partners'],
    // Two letters say too little to be close to anything.
    ['AB', 'AC'],
  ])('but not %s and %s', (a, b) => {
    expect(areNear(a, b)).toBe(false);
    expect(areNear(b, a)).toBe(false);
  });

  it('never asks about one name written in two ways: that is a match', () => {
    expect(areNear('Trial Cedar, Inc.', 'TRIAL CEDAR INC')).toBe(false);
  });
});

describe('the legal form at the end of a name', () => {
  it.each([
    ['Trial Cedar Holdings, Inc.', 'trialcedarholdings', 'inc'],
    ['Trial Cedar Holdings Incorporated', 'trialcedarholdings', 'inc'],
    ['Example Growth Partners III, L.P.', 'examplegrowthpartnersiii', 'lp'],
    ['Example Growth Partners III LP', 'examplegrowthpartnersiii', 'lp'],
    ['Example Growth Partners III Limited Partnership', 'examplegrowthpartnersiii', 'lp'],
    ['Example Growth Partners V L.P.', 'examplegrowthpartnersv', 'lp'],
    ['Sample Beach Co-Invest I, L.L.C.', 'samplebeachcoinvesti', 'llc'],
    ['Trial Harbor Foods S.p.A.', 'trialharborfoods', 'spa'],
    ['Trial Harbor Foods SpA', 'trialharborfoods', 'spa'],
    ['Trial Harbor Foods S.\u00e0 r.l.', 'trialharborfoods', 'sarl'],
    ['Trial Harbor Foods AG', 'trialharborfoods', 'ag'],
  ])('of %s', (name, base, form) => {
    expect(inLaw(name)).toEqual({ base, form });
  });

  it.each([
    // Words of a name, however common: two companies may differ by them alone.
    'Trial Cedar Holdings',
    'Trial Cedar Group',
    'Trial Cedar Company',
    'Example Growth Fund',
    // A business of its own, not a company in Italy.
    'Trial Harbor Spa',
    'TRIAL HARBOR SPA',
    // The letters of a series.
    'Trial Vehicle A',
    'Trial Vehicle A B',
    // A form and nothing else is a name.
    'Limited',
    'L.P.',
  ])('is not read from %s', (name) => {
    expect(inLaw(name).form).toBeNull();
  });
});

describe('the names of one kind of record', () => {
  const cedar = { id: 'cedar' };
  const cider = { id: 'cider' };
  const nameBook = (): NameBook<{ id: string }> => {
    const names = new NameBook<{ id: string }>([
      { nameA: 'Trial Cedar', nameB: 'Sample Maple', reason: 'Two companies, both ours' },
    ]);
    names.add(cedar, 'Trial Cedar');
    names.add(cedar, 'Cedar Topco');
    return names;
  };

  it('finds a record by its name or another name of it, however it is written', () => {
    const names = nameBook();
    expect(names.exact('trial-cedar')).toEqual([cedar]);
    expect(names.exact('CEDAR TOPCO')).toEqual([cedar]);
    expect(names.exact('Trial Ceder')).toEqual([]);
    expect(names.exact(' - ')).toEqual([]);
  });

  it('gives what a name is close to, nearest first and each record once', () => {
    const names = nameBook();
    names.add(cider, 'Trial Cedra');
    expect(names.near('Trial Cedar Holdings').map((n) => n.record)).toEqual([cedar, cider]);
    expect(names.near('Cedar Topc').map((n) => n.record)).toEqual([cedar]);
    expect(names.near('Example Orchard')).toEqual([]);
  });

  it('asks about a pair on the list of names that never match, however far apart they read, with the reason', () => {
    expect(nameBook().near('Sample Maple')).toEqual([
      { record: cedar, guard: 'Two companies, both ours' },
    ]);
  });

  it('knows a record by its name with another legal form, or with none', () => {
    const names = nameBook();
    const all = (): boolean => true;
    expect(names.inOtherForm('Trial Cedar, Inc.', all)).toBe(cedar);
    expect(names.inOtherForm('Cedar Topco L.L.C.', all)).toBe(cedar);
    expect(names.inOtherForm('Trial Cedar Holdings, Inc.', all)).toBeNull();
    expect(names.inOtherForm('Sample Maple', all)).toBeNull();
    // Nothing is said of a record the reader may not see.
    expect(names.inOtherForm('Trial Cedar, Inc.', () => false)).toBeNull();
    // A name its record has with a form is known without one, and never by another form.
    names.add(cider, 'Sample Cider, Inc.');
    expect(names.inOtherForm('Sample Cider', all)).toBe(cider);
    expect(names.inOtherForm('Sample Cider Incorporated', all)).toBe(cider);
    expect(names.inOtherForm('Sample Cider, LLC', all)).toBeNull();
  });

  it('settles nothing when two could be meant: two records, or two forms of the name in one file', () => {
    const all = (): boolean => true;
    const names = nameBook();
    names.add(cider, 'Trial Cedar, LLC');
    expect(names.inOtherForm('Trial Cedar, Inc.', all)).toBeNull();
    expect(names.near('Trial Cedar, Inc.').map((n) => n.record)).toEqual([cedar, cider]);
    const file = nameBook();
    file.seen('Trial Cedar, Inc.');
    expect(file.inOtherForm('Trial Cedar, Inc.', all)).toBe(cedar);
    file.seen('Trial Cedar, LLC');
    expect(file.inOtherForm('Trial Cedar, Inc.', all)).toBeNull();
    expect(file.inOtherForm('Trial Cedar, LLC', all)).toBeNull();
  });

  it('settles nothing for a pair that is never the same, whatever the form', () => {
    const names = new NameBook<{ id: string }>([
      { nameA: 'Trial Cedar', nameB: 'Trial Cedar, Inc.', reason: 'The parent and its company' },
    ]);
    names.add(cedar, 'Trial Cedar');
    expect(names.inOtherForm('Trial Cedar, Inc.', () => true)).toBeNull();
  });

  it('keeps a stand-in record out of every question', () => {
    const names = new NameBook<{ id: string }>();
    names.add(cedar, 'Not stated', { near: false });
    expect(names.exact('not stated')).toEqual([cedar]);
    expect(names.near('Not stated yet')).toEqual([]);
  });

  it('gives both records when two go by one name', () => {
    const names = nameBook();
    names.add(cider, 'Trial-Cedar');
    expect(names.exact('Trial Cedar')).toEqual([cedar, cider]);
  });

  it('stays quick over thousands of names', () => {
    const names = new NameBook<{ id: string }>();
    const word = (i: number): string => {
      let text = '';
      for (let n = i + 731; n > 0; n = Math.floor(n / 21)) text += 'bcdfghjklmnpqrstvwxyz'[n % 21];
      return text;
    };
    const written = Array.from({ length: 3000 }, (_, i) => `Trial ${word(i * 977)} ${word(i)}`);
    written.forEach((name, i) => names.add({ id: String(i) }, name));
    // The time spent on it, in microseconds: how busy the machine is with other things does not count.
    const before = process.cpuUsage();
    for (const name of written) names.near(name);
    const { user, system } = process.cpuUsage(before);
    expect(user + system).toBeLessThan(6_000_000);
  });
});
