import { describe, expect, it } from 'vitest';
import { aboutOf } from './suggest.js';
import type { Nameable, Named } from './suggest.js';

/* What a file without a figure is about, told by whole names alone (decision 0041, D24). */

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
const about = (fileName: string, firstPage = ''): string | null =>
  aboutOf({ fileName, firstPage }, from)?.id ?? null;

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
