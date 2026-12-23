import { describe, expect, it } from 'vitest';
import { ProblemError } from '../common/problem.js';
import {
  DECK_MAIN,
  MACRO_WORD_MAIN,
  WORD_MAIN,
  deckFile,
  officeFile,
  paragraph,
  wordFile,
  workbookFile,
} from '../test/office-files.js';
import { firstWordsOf, officeFileOf } from './office.js';
import { receivedFile } from './receive.js';

/*
 * What a file of Office is by its content (SEC-10.3), and the words it opens with. Every file here
 * is built in the test.
 */

const base64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');
/** What a person is told of a file that is not kept, or null when it is. */
const refusal = async (fileName: string, bytes: Uint8Array): Promise<string | null> => {
  try {
    await receivedFile({ fileName, contentBase64: base64(bytes) });
    return null;
  } catch (error) {
    if (!(error instanceof ProblemError)) throw error;
    expect(error.errors).toEqual([{ path: 'contentBase64', message: error.message }]);
    return error.message;
  }
};
const MACROS = 'This file holds macros, and a file with macros is not kept.';
const OTHER = 'but its content is something else';
const VBA = 'application/vnd.ms-office.vbaProject';

describe('a file of Office by its content (SEC-10.3)', () => {
  const word = wordFile(['A letter']);
  const deck = deckFile([{ title: 'A deck' }]);
  const workbook = workbookFile();

  it('knows a Word file, a deck and a workbook by the type of their main part', async () => {
    expect(await officeFileOf(word)).toEqual({ kind: 'docx', macros: false });
    expect(await officeFileOf(deck)).toEqual({ kind: 'pptx', macros: false });
    expect(await officeFileOf(workbook)).toEqual({ kind: 'xlsx', macros: false });
  });

  it('takes each under its own ending and under no other', async () => {
    const files = { docx: word, pptx: deck, xlsx: workbook };
    for (const [is, bytes] of Object.entries(files))
      for (const said of Object.keys(files)) {
        const told = await refusal(`A file.${said}`, bytes);
        if (is === said) expect(told).toBeNull();
        else expect(told, `${is} said to be ${said}`).toContain(OTHER);
      }
    expect(await refusal('A file.PPTX', deck)).toBeNull();
    expect(await refusal('A file.pdf', word)).toContain(OTHER);
    // A zip of anything else has no such table, or one that names no file of Office.
    expect(await refusal('A file.docx', officeFile('x.xml', 'text/plain', []))).toContain(OTHER);
    expect(
      await refusal('A file.docx', officeFile('word/other.xml', WORD_MAIN, [['a.xml', '<a/>']])),
    ).toContain(OTHER);
  });

  it('keeps no file with a macro, whatever it is called', async () => {
    const cases: [string, Uint8Array][] = [
      ['Memo.docx', wordFile(['A memo'], { type: MACRO_WORD_MAIN })],
      ['Memo.docx', wordFile(['A memo'], { more: [['word/vbaProject.bin', 'x', VBA]] })],
      // Said to be something else, and still a macro by its name.
      ['Memo.docx', wordFile(['A memo'], { more: [['word/vbaProject.bin', 'x', 'image/png']] })],
      ['Deck.pptx', deckFile([{ title: 'A deck' }], [['ppt/vbaProject.bin', 'x', VBA]])],
      [
        'Book.xlsx',
        workbookFile('Notes', [
          ['xl/macrosheets/sheet1.xml', '<a/>', 'application/vnd.ms-excel.macrosheet+xml'],
        ]),
      ],
      [
        'Memo.docx',
        wordFile(['A memo'], {
          more: [
            ['word/embeddings/Book.xlsm', 'x', 'application/vnd.ms-excel.sheet.macroEnabled.12'],
          ],
        }),
      ],
    ];
    for (const [name, bytes] of cases) expect(await refusal(name, bytes), name).toContain(MACROS);
    expect(await refusal('Memo.docx', cases[0]![1])).toBe(
      `${MACROS} Save it as a Word document (.docx) without them and add it again.`,
    );
    // The chart of a deck often stands on a binary workbook, which says macros and holds none.
    const charted = deckFile(
      [{ title: 'A deck' }],
      [['ppt/embeddings/Book.xlsb', 'x', 'application/vnd.ms-excel.sheet.binary.macroEnabled.12']],
    );
    expect(await refusal('Deck.pptx', charted)).toBeNull();
  });

  it('says a locked and a damaged file for what they are', async () => {
    const locked = Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    expect(await refusal('Memo.docx', locked)).toContain('locked with a password');
    expect(await refusal('Memo.docx', word.slice(0, word.length - 40))).toContain('is damaged');
  });
});

describe('the words a file opens with', () => {
  it('are the paragraphs of the first page of a Word file', async () => {
    expect(await firstWordsOf('docx', wordFile(['Side letter', '', '  With   Example  ']))).toEqual(
      ['Side letter', 'With Example'],
    );
    const breaks: [string, string][] = [
      ['a break somebody put in', '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'],
      ['where Word last broke the page', '<w:p><w:r><w:lastRenderedPageBreak/></w:r></w:p>'],
      ['the end of a section', '<w:p><w:pPr><w:sectPr/></w:pPr></w:p>'],
      ['a heading that starts a page', '<w:p><w:pPr><w:pageBreakBefore/></w:pPr></w:p>'],
    ];
    for (const [why, xml] of breaks) {
      const body = `${paragraph('One')}${xml}${paragraph('Two')}`;
      expect(await firstWordsOf('docx', wordFile([], { body })), why).toEqual(['One']);
      // An empty first page is passed over: the words begin on the next.
      const later = `${xml}${paragraph('Two')}`;
      expect(await firstWordsOf('docx', wordFile([], { body: later })), why).toEqual(['Two']);
    }
    // A paragraph can say that it starts no page although its style does.
    const off = '<w:p><w:pPr><w:pageBreakBefore w:val="0"/></w:pPr><w:r><w:t>Two</w:t></w:r></w:p>';
    const body = `${paragraph('One')}${off}`;
    expect(await firstWordsOf('docx', wordFile([], { body }))).toEqual(['One', 'Two']);
  });

  it('leaves out what a change took away and the copy a picture keeps for older programs', async () => {
    const body = [
      '<w:p><w:r><w:t>The </w:t></w:r><w:del><w:r><w:delText>old </w:delText></w:r></w:del><w:r><w:t>terms</w:t></w:r></w:p>',
      '<w:moveFrom><w:r><w:t>Moved away</w:t></w:r></w:moveFrom>',
      '<w:p><w:r><w:instrText>PAGE</w:instrText></w:r></w:p>',
      '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">',
      `<mc:Choice><w:txbxContent>${paragraph('A box')}</w:txbxContent></mc:Choice>`,
      `<mc:Fallback>${paragraph('A box')}</mc:Fallback></mc:AlternateContent>`,
    ].join('');
    expect(await firstWordsOf('docx', wordFile([], { body }))).toEqual(['The terms', 'A box']);
  });

  it('are the title and then the lines of the first slide of a deck that says something', async () => {
    const deck = deckFile([
      {},
      { title: 'Annual meeting', lines: ['Example Growth Partners III', 'June 2026'] },
      { title: 'Agenda' },
    ]);
    expect(await firstWordsOf('pptx', deck)).toEqual([
      'Annual meeting',
      'Example Growth Partners III',
      'June 2026',
    ]);
    expect(await firstWordsOf('pptx', deckFile([{}, {}, {}, { title: 'Far in' }]))).toEqual([]);
  });

  it('are none where there are none to read, and never more than a page', async () => {
    expect(await firstWordsOf('xlsx', workbookFile())).toEqual([]);
    expect(await firstWordsOf('docx', officeFile('gone.xml', WORD_MAIN, []))).toEqual([]);
    const broken = wordFile([], { body: '<w:p>' });
    expect(await firstWordsOf('docx', broken)).toEqual([]);
    expect(await firstWordsOf('pptx', officeFile('p.xml', DECK_MAIN, [['p.xml', '<p/>']]))).toEqual(
      [],
    );
    const long = await firstWordsOf('docx', wordFile(Array<string>(500).fill('word '.repeat(20))));
    expect(long.join('').length).toBeLessThanOrEqual(4_000);
    expect(long.length).toBeGreaterThan(20);
  });
});
