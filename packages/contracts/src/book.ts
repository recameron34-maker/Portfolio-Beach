import { z } from 'zod';
import { docTypeCode, fileBase64, isoDate, otherPaper, pooledMetrics } from './schemas.js';

/*
 * The book: the team's own records, taken in from the files they keep and from forms (decision
 * 0041). One row of a file, or one form, says one thing of one kind (bookKind). Every kind goes
 * the same way: read, checked and linked to what is on record, staged in stg.intake_row, approved
 * by a person, written. A form is a file of one row. There is no second way to write a record.
 *
 * The fields of each kind are listed once, in @pb/validation (book/kinds.ts); these shapes carry
 * values by field key and never list the fields again.
 */

/** What one row of a file, or one form, says. */
export const BOOK_KINDS = [
  'holding',
  'commitment',
  'cash_flow',
  'quarter',
  'mark',
  'statement',
  'notice',
  'vehicle',
  'sponsor',
  'fund',
  'company',
  'client',
  'client_commitment',
  'contact',
  'deal',
  'fund_holding',
  'base_case',
  'base_case_year',
  'commitment_plan',
  'security',
  'security_right',
  'exchange_rate',
  'client_person',
  'client_meeting',
  'client_request',
  'client_report',
  'client_term',
  'client_interest',
  'client_date',
  'client_answer',
  'restricted_name',
] as const;
export const bookKind = z.enum(BOOK_KINDS);
export type BookKind = z.infer<typeof bookKind>;

/**
 * What investor relations keeps about its clients (decision 0041, D40): who works there, what was
 * said, asked, promised and agreed, and the answers the firm gives again and again. They come from
 * the workbook of investor relations and from forms.
 */
export const RELATION_KINDS = [
  'client_person',
  'client_meeting',
  'client_request',
  'client_report',
  'client_term',
  'client_interest',
  'client_date',
  'client_answer',
] as const satisfies readonly BookKind[];
export type RelationKind = (typeof RELATION_KINDS)[number];
export const isRelationKind = (kind: BookKind): kind is RelationKind =>
  (RELATION_KINDS as readonly BookKind[]).includes(kind);

/**
 * The kinds that one role alone records: a base case is the deal team's, from a file or a form as
 * on the page of an investment (docs/18 section 13). Any other is taken in by whoever may approve.
 */
const OF_THE_DEAL_TEAM: ReadonlySet<BookKind> = new Set(['base_case', 'base_case_year']);
export const mayRecordKind = (kind: BookKind, roles: readonly string[]): boolean =>
  !OF_THE_DEAL_TEAM.has(kind) || roles.includes('deal_team');

/** The records a row can name, and so link to or open. */
export const BOOK_PARTIES = [
  'vehicle',
  'sponsor',
  'fund',
  'company',
  'client',
  'investment',
  'commitment',
] as const;
export const bookParty = z.enum(BOOK_PARTIES);
export type BookParty = z.infer<typeof bookParty>;

/** Amounts in a sheet are often written in thousands or millions. */
export const bookScale = z.enum(['1', '1000', '1000000']);
export type BookScale = z.infer<typeof bookScale>;

const uuid = z.uuid();
/** Text a person typed or a file held: bounded, never empty. */
const words = (max: number): z.ZodString => z.string().trim().min(1).max(max);
/**
 * A column as a spreadsheet names it, A to XFD, or the cell of a label on a page that has a label
 * and its value on each row: A7.
 */
const columnPlace = z.string().regex(/^[A-Z]{1,3}(?:[1-9]\d{0,6})?$/);
/** Values by field key: canonical text, or null where the source gives none. Never a zero for a gap. */
export const bookValues = z.record(z.string().max(60), z.string().max(4000).nullable());
export type BookValues = z.infer<typeof bookValues>;

/* ---- What the person says about a file before it is taken in ---- */

export const bookSheetChoice = z
  .object({
    sheet: z.string().max(200),
    /** False leaves the whole sheet out. */
    use: z.boolean(),
    kind: bookKind.optional(),
    /** The row that holds the headings, as the spreadsheet counts rows. */
    headerRow: z.number().int().min(1).max(1_048_576).optional(),
    /** The field each column, or each label of a page, holds, by its place; null leaves it out. */
    columns: z.record(columnPlace, z.string().max(60).nullable()).optional(),
    /** Facts that hold for every row of the sheet, by field key, as typed: a date, a currency, a vehicle. */
    fixed: z.record(z.string().max(60), z.string().max(400)).optional(),
    scale: bookScale.optional(),
    /** Rows to leave out, as the spreadsheet counts rows. */
    leaveOut: z.array(z.number().int().min(1)).max(10_000).optional(),
    /**
     * Rows that an answer given once for the sheet does not hold for, by the question: thirty-seven
     * of forty holdings were paid in once.
     */
    except: z.record(z.string().max(60), z.array(z.number().int().min(1)).max(10_000)).optional(),
  })
  .strict();
export type BookSheetChoice = z.infer<typeof bookSheetChoice>;

/** A name in the file that is close to one on record: the person says whether they are the same. */
export const bookNameChoice = z
  .object({
    party: bookParty,
    /** The name as the file writes it. */
    name: words(300),
    /** The record it means, or null when it is a new one. */
    recordId: uuid.nullable(),
    /** The other name of the file that means the same; there is no record yet, so `recordId` is null. */
    sameAs: words(300).optional(),
  })
  .strict();
export type BookNameChoice = z.infer<typeof bookNameChoice>;

export const bookChoices = z
  .object({
    sheets: z.array(bookSheetChoice).max(100).optional(),
    names: z.array(bookNameChoice).max(5000).optional(),
  })
  .strict();
export type BookChoices = z.infer<typeof bookChoices>;

/**
 * One line of a file's control totals (decision 0041, D23): a sheet, what is counted or added up,
 * and the part of it. A part that is left out is not told apart; an empty one is of the rows that
 * give none.
 */
const totalPlace = {
  /** As the file has it, with a space before or after it too. */
  sheet: z.string().min(1).max(200),
  /** "rows", or the amount field that is added up. */
  measure: words(60),
  currency: z.string().max(10).optional(),
  type: z.string().max(100).optional(),
  /** A day, or the year of a movement. */
  date: z
    .string()
    .regex(/^(?:\d{4}(?:-\d{2}-\d{2})?)?$/)
    .optional(),
  vehicle: z.string().max(300).optional(),
};
/** What a line should be, from the person's own source, as they typed it: "412m", "412,000,000". */
export const bookTotalGiven = z.object({ ...totalPlace, given: words(60) }).strict();
export type BookTotalGiven = z.infer<typeof bookTotalGiven>;
/** The most lines that are held against something: more than an entry workbook has by date and vehicle. */
const MOST_TOTALS = 1000;
export const bookTotalsGiven = z.array(bookTotalGiven).max(MOST_TOTALS);

/** What lines of a file taken in should be. What is not named stays; null takes what was given away. */
export const bookTotalsBody = z
  .object({
    totals: z
      .array(z.object({ ...totalPlace, given: words(60).nullable() }).strict())
      .min(1)
      .max(MOST_TOTALS),
  })
  .strict();
export type BookTotalsBody = z.infer<typeof bookTotalsBody>;

/** What a line should be, as the file keeps it for everyone who opens it. */
export const bookTotalKept = z.object({
  ...totalPlace,
  given: z.string(),
  /** Who gave it, and when. */
  by: z.string().nullable(),
  at: z.string(),
  /** Why rows were approved although it differs, and the sum it was said of. */
  reason: z
    .object({ text: z.string(), by: z.string().nullable(), at: z.string(), inBook: z.string() })
    .nullable(),
});
export type BookTotalKept = z.infer<typeof bookTotalKept>;

/** A file and what the person said about it. The limit is config, so the body is built with it. */
export function bookUploadBody(maxBase64Chars?: number): z.ZodObject<{
  fileName: z.ZodString;
  contentBase64: z.ZodString;
  choices: z.ZodOptional<typeof bookChoices>;
  expected: z.ZodOptional<typeof bookTotalsGiven>;
}> {
  return z
    .object({
      fileName: words(200),
      contentBase64: fileBase64(maxBase64Chars),
      choices: bookChoices.optional(),
      /** What its totals should be. They are no part of the file: the same file stays the same. */
      expected: bookTotalsGiven.optional(),
    })
    .strict();
}
export type BookUploadBody = z.infer<ReturnType<typeof bookUploadBody>>;

/* ---- What was read ---- */

/** One thing said about a value, a row or a sheet, in plain words. */
export const bookFinding = z.object({
  code: z.string(),
  /** error: the row cannot be taken in as it is. warning: it can, and the person should look. note: said for the record. */
  severity: z.enum(['error', 'warning', 'note']),
  message: z.string(),
  /** The field it is about, when it is about one. */
  field: z.string().nullable(),
  /** The cell, as the spreadsheet names it ("F12"), when there is one. */
  cell: z.string().nullable(),
  /** The other name of the file that this one is close to. */
  otherName: z.string().optional(),
  /** The row of the file that says something else, where the two cannot both be right. */
  otherRow: z.object({ sheet: z.string(), row: z.number().int().min(1) }).optional(),
  /** The question of the file whose answer settles it, by the field it is asked under. */
  askedAs: z.string().optional(),
});
export type BookFinding = z.infer<typeof bookFinding>;

/** A record a row names: found, new, or close to one the person must decide on. */
export const bookLink = z.object({
  party: bookParty,
  /** The name as the file writes it. */
  name: z.string(),
  state: z.enum(['found', 'new', 'near', 'missing']),
  recordId: uuid.nullable(),
  /** The name on record when found. */
  recordName: z.string().nullable(),
  /** The records it is close to, nearest first; empty unless near. */
  candidates: z.array(z.object({ id: uuid, name: z.string() })),
});
export type BookLink = z.infer<typeof bookLink>;

export const bookChange = z.object({
  /** What it is about, in plain words: "Cost", "Value at 30 Sep 2026". */
  label: z.string(),
  field: z.string(),
  before: z.string().nullable(),
  after: z.string().nullable(),
  /** It follows from the rest, such as the day a position began when an earlier flow comes in. */
  derived: z.literal(true).optional(),
});
export type BookChange = z.infer<typeof bookChange>;

/** What taking the row in would do. problem: it cannot be taken in until something is settled. */
export const bookEffect = z.enum(['new', 'changed', 'unchanged', 'problem']);
export type BookEffect = z.infer<typeof bookEffect>;

/** Where a value of a row stands in its file, so that a person can look at it there. */
export const bookCell = z.object({
  /** What the file calls it: the heading over it, or the name of the figure on the paper. */
  column: z.string().nullable(),
  /** The page of a paper; null on a sheet. */
  page: z.number().int().min(1).nullable(),
  /** The cell of a sheet ("F12"); null on a paper. */
  cell: z.string().nullable(),
  /** The words it was read from; null where the cell alone leads to them. */
  words: z.string().nullable(),
});
export type BookCell = z.infer<typeof bookCell>;

export const bookRow = z.object({
  /** The staged row; null while the file is only being read. */
  id: uuid.nullable(),
  sheet: z.string(),
  /** The row as the spreadsheet counts rows; 1 for a form. */
  row: z.number().int().min(1),
  kind: bookKind,
  /** The record it is about: the one on file, or the one it opened once it is approved. */
  recordId: uuid.nullable().optional(),
  /** One line that names it: "Example Co in Vehicle A". */
  title: z.string(),
  values: bookValues,
  /**
   * The place of each value, by its field: the page of a paper with the words on it, or a cell. A
   * value that stands under its column in the row's own line is not among them: the columns of the
   * sheet say where it is, and a book has thousands of rows.
   */
  cells: z.record(z.string(), bookCell).optional(),
  links: z.array(bookLink),
  effect: bookEffect,
  changes: z.array(bookChange),
  findings: z.array(bookFinding),
  status: z.enum(['new', 'validated', 'flagged', 'approved', 'rejected', 'promoted']),
  /** Of a row that was turned down: by whom, when and why (decision 0041 D39). */
  decided: z
    .object({ by: z.string().nullable(), at: z.string(), reason: z.string().nullable() })
    .optional(),
  /** It was in the book, and what it wrote was taken back. */
  takenBack: z.boolean().optional(),
});
export type BookRow = z.infer<typeof bookRow>;

export const bookColumn = z.object({
  /** "B"; "A7", the cell of the label, on a page that has a label and its value on each row. */
  letter: z.string(),
  heading: z.string(),
  /** The field the column is read as; null when it is left out. */
  field: z.string().nullable(),
  scale: bookScale,
  /** Up to three cells, as the file shows them, so the person can tell what the column holds. */
  samples: z.array(z.string()),
  /** The page of a paper the figure stands on. A column of a sheet has none. */
  page: z.number().int().min(1).optional(),
});
export type BookColumn = z.infer<typeof bookColumn>;

export const bookSheet = z.object({
  name: z.string(),
  use: z.boolean(),
  /** What the rows of the sheet are; null when it was not recognized and is left out. */
  kind: bookKind.nullable(),
  /** sure: every heading it needs was found. likely: found by a near reading. unsure: the person should say. */
  confidence: z.enum(['sure', 'likely', 'unsure']),
  headerRow: z.number().int().nullable(),
  scale: bookScale,
  columns: z.array(bookColumn),
  /** Facts taken for every row, by field key, with where they came from. */
  fixed: z.array(z.object({ field: z.string(), value: z.string(), from: z.string() })),
  /** What the sheet needs and does not say: the person gives it once for the sheet. */
  needs: z.array(
    z.object({
      field: z.string(),
      label: z.string(),
      reason: z.string(),
      /** The rows it is about, when it is not about all of them. */
      rows: z.array(z.number().int()).optional(),
      /** What it is asked about one by one: a row stands for each, and is left out of the answer for it. */
      about: z
        .array(
          z.object({
            name: z.string(),
            sheet: z.string(),
            row: z.number().int(),
            /** How many rows of the file are about it. */
            count: z.number().int(),
            /** What speaks against it. */
            doubt: z.string().optional(),
          }),
        )
        .optional(),
    }),
  ),
  /** Rows not read as records, with the reason in plain words. */
  skipped: z.array(
    z.object({
      row: z.number().int(),
      reason: z.string(),
      text: z.string(),
      /** Of a record that is left out: its amounts and what they are of, so the sheet's sums hold it. */
      says: z.array(bookValues).optional(),
    }),
  ),
  /** A stated total against the rows it covers. */
  totals: z.array(
    z.object({
      row: z.number().int(),
      /** Where it stands: a row can state one for each vehicle. Books saved before that lack it. */
      cell: z.string().optional(),
      field: z.string(),
      label: z.string(),
      stated: z.string(),
      added: z.string(),
      agrees: z.boolean(),
      /** Its own, where its rows are in others too, or in another: only rows in it are held against it. */
      currency: z.string().optional(),
    }),
  ),
  findings: z.array(bookFinding),
  rowCount: z.number().int(),
});
export type BookSheet = z.infer<typeof bookSheet>;

export const bookCounts = z.object({
  new: z.number().int(),
  changed: z.number().int(),
  unchanged: z.number().int(),
  problem: z.number().int(),
});
export type BookCounts = z.infer<typeof bookCounts>;

/**
 * What a file no row was read from can be kept as instead, a document of the hub (decision 0041,
 * D24): what its first page and its name say, for the person to confirm. What neither says is
 * null, and is asked.
 */
export const bookKeepAs = z.object({
  docType: docTypeCode.nullable(),
  /** Whether its first page says what it is. A name alone does not, and is to be checked. */
  sure: z.boolean(),
  periodEnd: isoDate.nullable(),
  /** The one record it names, of those the reader may open. */
  about: z
    .object({ kind: z.enum(['deal', 'position', 'fund']), id: uuid, name: z.string() })
    .nullable(),
  /** The document that keeps this content already, when the reader may open it. */
  document: z.object({ id: uuid, title: z.string() }).nullable(),
});
export type BookKeepAs = z.infer<typeof bookKeepAs>;

/** A file read and compared with the record. Nothing is written by reading. */
export const bookReading = z.object({
  fileName: z.string(),
  contentHash: z.string(),
  /** The file taken in before with the same content, when there is one. */
  fileId: uuid.nullable(),
  sheets: z.array(bookSheet),
  rows: z.array(bookRow),
  counts: bookCounts,
  /** Records that would be opened, by party, so nothing appears that the person did not see first. */
  opens: z.array(z.object({ party: bookParty, name: z.string() })),
  findings: z.array(bookFinding),
  /** Given for a file without a row, of a kind the hub keeps. */
  keepAs: bookKeepAs.optional(),
});
export type BookReading = z.infer<typeof bookReading>;

/* ---- A file taken in ---- */

/** Positions pooled as every page pools them (docs/08 section 2), at one moment; without an IRR. */
const bookPool = pooledMetrics
  .pick({
    count: true,
    invested: true,
    distributions: true,
    nav: true,
    grossMoic: true,
    coverage: true,
  })
  .extend({
    /** Those of the count held on the day: the others have ended. */
    held: z.number().int(),
  });
export type BookPool = z.infer<typeof bookPool>;
const bookPools = z.object({ before: bookPool, after: bookPool });
export type BookPools = z.infer<typeof bookPools>;
/** When rows of the file were added, and the day the figures are as of. */
const bookMoment = z.object({ at: z.string(), asOf: isoDate });

/**
 * What the book says once rows of a file are in it (decision 0041, D23), beside what it said
 * before the first of them: over the positions the reader may see, as their own pages pool them.
 */
export const bookFigures = z.object({
  before: bookMoment,
  after: bookMoment,
  /** The book moved between the first and the last of its rows: that is in the difference too. */
  between: z.boolean(),
  /** The vehicles in which a figure moved, by name, each in its own currency. */
  vehicles: z.array(
    bookPools.extend({
      id: uuid,
      name: z.string(),
      /** Left out where it is the book's. */
      currency: z.string().optional(),
    }),
  ),
  /** How many other vehicles hold a position. */
  unchanged: z.number().int(),
  /** Every position of every vehicle, as Analytics counts them. */
  all: bookPools,
  /** Those held on the day, as Home counts them. */
  held: bookPools,
});
export type BookFigures = z.infer<typeof bookFigures>;

export const bookFile = z.object({
  id: uuid,
  source: z.enum(['book', 'entry']),
  fileName: z.string(),
  receivedAt: z.string(),
  receivedBy: z.string().nullable(),
  status: z.enum(['new', 'validated', 'flagged', 'approved', 'rejected', 'promoted']),
  rows: z.array(bookRow),
  sheets: z.array(bookSheet),
  counts: bookCounts,
  findings: z.array(bookFinding),
  duplicate: z.boolean(),
  /** The document that keeps the file, when it is one the reader may open: a statement, a notice or a report. */
  documentId: uuid.optional(),
  /** The other papers about the same as that document (decision 0041 D39), as its own page names them. */
  otherPapers: z.array(otherPaper).optional(),
  /** What its totals should be, for a reader of every row of it. */
  expected: z.array(bookTotalKept).optional(),
  /** Once rows of it that can move a figure of the vehicles are in the book. */
  figures: bookFigures.optional(),
  /**
   * What it wrote was taken back, or all of it but what later work rests on (decision 0041 D39). The
   * reason is null for a reader to whom some rows of the file are not shown: it may be about them.
   */
  takenBack: z
    .object({
      at: z.string(),
      by: z.string().nullable(),
      reason: z.string().nullable(),
      isPart: z.boolean(),
    })
    .optional(),
  /** Taking it back was asked for, and waits for somebody else to decide. */
  takeBackAsked: z.boolean().optional(),
  /** It is not waiting any more: the same file was added again, and that reading took its place. */
  setAside: z
    .object({ at: z.string(), by: z.string().nullable(), replacedBy: uuid.nullable() })
    .optional(),
  /** The same file as it was added at other times or under other names, the first one first. */
  sameAs: z.array(z.object({ id: uuid, fileName: z.string(), receivedAt: z.string() })).optional(),
});
export type BookFile = z.infer<typeof bookFile>;

export const bookCommandBody = z
  .object({
    command: z.enum(['approve', 'reject']),
    /** The rows it is for; every row that can take the command when left out. */
    rowIds: z.array(uuid).min(1).max(10_000).optional(),
    /** Required to reject, to change a figure that is locked, and while a total given differs. */
    reason: words(500).optional(),
  })
  .strict();
export type BookCommandBody = z.infer<typeof bookCommandBody>;

/** One record from a form: a file of one row, staged and approved in one step by whoever may approve it. */
export const bookEntryBody = z
  .object({
    kind: bookKind,
    /** The record being changed; left out for a new one. */
    recordId: uuid.optional(),
    values: bookValues,
    /**
     * What the form showed of the record in the fields it sends. When the record says something
     * else by now, nothing is written over it: 412, and a new look is asked for.
     */
    shown: bookValues.optional(),
    names: z.array(bookNameChoice).max(20).optional(),
    reason: words(500).optional(),
    /**
     * The person was shown what looks like a slip, and says that it is right as typed. Without it
     * such a form is refused (422, with `confirmed` among its errors) and nothing of it is kept.
     */
    confirmed: z.literal(true).optional(),
  })
  .strict();
export type BookEntryBody = z.infer<typeof bookEntryBody>;

/* ---- What is on record, as the forms show it ---- */

export const bookRecord = z.object({
  id: uuid,
  title: z.string(),
  values: bookValues,
  /** Where the values came from: a file and its row, a document and its page, or a form. */
  source: z.string().nullable(),
  /**
   * The document they were read from, at the page the figures stand on, where one is kept and the
   * caller may open it. A sheet has no page.
   */
  document: z.object({ id: uuid, page: z.number().int().min(1).nullable() }).optional(),
  /**
   * What else it goes by, when there is any: other names a file gave it, an old one, the name of a
   * record it was joined with, the other addresses of a person. A company has them in its values.
   */
  otherNames: z.array(z.string()).optional(),
  updatedAt: z.string().nullable(),
});
export type BookRecord = z.infer<typeof bookRecord>;

export const bookRecordList = z.object({
  kind: bookKind,
  items: z.array(bookRecord),
  nextCursor: z.string().nullable(),
});
export type BookRecordList = z.infer<typeof bookRecordList>;

/** How many records of each kind are on record, of those the person who asks may see. */
export const bookRecordCounts = z.object({
  kinds: z.array(z.object({ kind: bookKind, count: z.number().int().nonnegative() })),
});
export type BookRecordCounts = z.infer<typeof bookRecordCounts>;

/**
 * The most records of a list in one answer. A download, and the names a form suggests, need the
 * whole list, and a page of it costs about as much as all of it: the list is worked out either way.
 */
export const BOOK_RECORDS_AT_ONCE = 2000;

export const bookRecordQuery = z.object({
  q: z.string().trim().max(200).optional(),
  /** Only what is kept of one client, for the kinds that are of one. */
  client: z.uuid().optional(),
  cursor: z.string().max(400).optional(),
  limit: z.coerce.number().int().min(1).max(BOOK_RECORDS_AT_ONCE).default(100),
});
