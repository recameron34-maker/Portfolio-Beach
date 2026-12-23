import { describe, expect, it } from 'vitest';
import { D } from '@pb/calc';
import { aboutOf, typeOf } from './suggest.js';
import type { Nameable, Named } from './suggest.js';

/*
 * What a file without a figure is, by the words it goes by, and what it is about, told by whole
 * names alone (decision 0041, D24).
 */

const named = (kind: Named['about']['kind'], id: string, ...names: string[]): Named => ({
  about: { kind, id, name: names[0]! },
  names,
});
const from: Nameable = {
  lists: [
    [named('deal', 'd1', 'Project Causeway'), named('deal', 'd2', 'Project Causeway Two')],
    [named('position', 'p2', 'INV-0002')],
    [
      named('deal', 'd1', 'Causeway Holdings'),
      named('deal', 'd2', 'Jetty Foods'),
      named('position', 'p1', 'Trial Cedar Holdings', 'Cedar'),
      named('position', 'p3', 'Jetty Foods'),
    ],
    [
      named('fund', 'f1', 'Example Growth Partners III', 'EGP III'),
      named('fund', 'f2', 'Example Growth Partners'),
    ],
  ],
  guarded: ['Trial Cedar Holdings North'],
};
const about = (fileName: string, pageOne = ''): string | null =>
  aboutOf({ fileName, pageOne }, from)?.id ?? null;

describe('what a file is', () => {
  const what = (fileName: string, pageOne = '') => typeOf({ fileName, pageOne }, D('0.85'));

  it('is sure from its page, and to be checked when its name alone says it', () => {
    expect(what('Scan 3.pdf', 'Side letter\nBetween the partners')).toEqual({
      docType: 'doc_type.side_letter',
      sure: true,
      periodEnd: null,
    });
    expect(what('Trial Cedar side letter.pdf')).toMatchObject({
      docType: 'doc_type.side_letter',
      sure: false,
    });
  });

  it('is asked for when nothing says it, and never said to be another sort', () => {
    expect(what('Scan 3.pdf', 'Boards of cedar and oak')).toEqual({
      docType: null,
      sure: false,
      periodEnd: null,
    });
  });

  it('has the date its page gives', () => {
    expect(what('Q2.pdf', 'Quarterly letter\nFor the quarter ended June 30, 2026').periodEnd).toBe(
      '2026-06-30',
    );
  });
});

describe('what a file is about', () => {
  it('is the record its name says in full, however it is written', () => {
    expect(about('project_causeway-IC memo.docx')).toBe('d1');
    expect(about('EGP III letter Q2.pdf')).toBe('f1');
    expect(about('Trial C\u00e9dar Holdings lease.pdf')).toBe('p1');
    expect(about('INV-0002 side letter.pdf')).toBe('p2');
  });

  it('is never a near name', () => {
    expect(about('Project Causeways memo.docx')).toBeNull();
    expect(about('Causeway memo.docx')).toBeNull();
    expect(about('Growth Partners letter.pdf')).toBeNull();
  });

  it('is the longer of two names when one stands in the other', () => {
    expect(about('Project Causeway Two memo.docx')).toBe('d2');
    expect(about('Example Growth Partners III letter.pdf')).toBe('f1');
    // Two names on record as easily taken for each other: the one that is there is not on this list.
    expect(about('Trial Cedar Holdings North memo.docx')).toBeNull();
  });

  it('is not one of a series when the words name another of it that is not on record', () => {
    expect(about('Example Growth Partners IV letter.pdf')).toBeNull();
    expect(about('Project Causeway III memo.docx')).toBeNull();
    expect(
      about('Letter.pdf', 'Example Growth Partners IV, L.P.\nManaged by Example Growth Partners'),
    ).toBeNull();
    // A year, a date and a version are no part of a name.
    expect(about('Project Causeway 2026 memo.docx')).toBe('d1');
    expect(about('Example Growth Partners III 06.30.2026 v2.pdf')).toBe('f1');
  });

  it('is nothing when the words name several and do not say which', () => {
    expect(about('Jetty Foods memo.docx')).toBeNull();
    expect(about('Notes.docx', 'Causeway Holdings and Trial Cedar Holdings')).toBeNull();
  });

  it('goes by the name of the file before its page, and by a deal before what it is about', () => {
    expect(about('Trial Cedar Holdings.pdf', 'Project Causeway')).toBe('p1');
    expect(
      about('Memo.docx', 'Investment memo\nProject Causeway\nTrial Cedar Holdings, of EGP III'),
    ).toBe('d1');
    expect(about('Letter.pdf', 'Example Growth Partners III, L.P.\nQuarterly letter')).toBe('f1');
  });

  it('takes one word for a name in the name of a file, and never on a page', () => {
    expect(about('Cedar lease.pdf')).toBe('p1');
    expect(about('Lease.pdf', 'Boards of cedar and oak')).toBeNull();
  });

  it('looks at the head of the page, and not at what it goes on to compare', () => {
    expect(about('Memo.docx', `${'word '.repeat(400)} Project Causeway`)).toBeNull();
  });
});
