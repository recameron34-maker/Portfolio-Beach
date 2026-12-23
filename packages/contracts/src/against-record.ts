import { z } from 'zod';
import { LINE_ANSWERS, LINE_REASONS, STATEMENT_LINES, STATEMENT_SOURCES } from '@pb/calc';
import type { StatementLine } from '@pb/calc';
import { asOfQuery, decimalString, isoDate, uuid } from './schemas.js';

/*
 * A statement against our record (docs/08 section 28, decision 0041 D41): what an approved capital
 * account statement or a row of a schedule states of one account, line by line, beside what our own
 * payments, notices, values and commitment give for it on its date. The answer names each
 * difference and what it comes from; it corrects nothing, and neither does the page.
 */

/** The field of a statement's form that gives each line, whose label the pages show. */
export const FIELD_OF_LINE = {
  committed: 'committed',
  opening: 'opening',
  contributions: 'contributionsInPeriod',
  distributions: 'distributionsInPeriod',
  paid_in: 'paidIn',
  received: 'distributions',
  recallable: 'recallable',
  unfunded: 'unfunded',
  closing: 'value',
} as const satisfies Record<StatementLine, string>;

/** One line a statement gives, beside ours. */
export const checkedLine = z
  .object({
    line: z.enum(STATEMENT_LINES),
    stated: decimalString,
    /** Null where the record gives none. */
    ours: decimalString.nullable(),
    /** Stated less ours. */
    difference: decimalString.nullable(),
    /** `not_compared` where the record cannot say: a gap of the record, never a difference. */
    answer: z.enum(LINE_ANSWERS),
    because: z.enum(LINE_REASONS).nullable(),
    /** What ours is, and what sets the two apart or why they are not compared; null where they are the same. */
    says: z.string().nullable(),
  })
  .strict();
export type CheckedLine = z.infer<typeof checkedLine>;

/** A paper that is kept, and the page of it something was read from. */
export const paperPage = z
  .object({ documentId: uuid, title: z.string(), page: z.number().int().min(1).nullable() })
  .strict();

/** One statement of one account, with every line it gives. */
export const checkedStatement = z
  .object({
    statementId: uuid,
    /** The position it is about; null for a commitment that has none. */
    investmentId: uuid.nullable(),
    commitmentId: uuid.nullable(),
    number: z.string().nullable(),
    /** The company or the fund. */
    name: z.string(),
    vehicleName: z.string(),
    /** Whose own account it is. */
    clientName: z.string().nullable(),
    asOf: isoDate,
    periodStart: isoDate.nullable(),
    source: z.enum(STATEMENT_SOURCES),
    currency: z.string(),
    /** In the order of STATEMENT_LINES. */
    lines: z.array(checkedLine).min(1),
    /** How many of them a person has to look at: the same difference told again is not counted. */
    differs: z.number().int().min(0),
    /** The paper it was read from, where that is kept and may be seen. */
    paper: paperPage.nullable(),
    /** How many other statements of the same account are on record by the date. */
    others: z.number().int().min(0),
  })
  .strict();
export type CheckedStatement = z.infer<typeof checkedStatement>;

/** GET /data/statements: the latest of every account, or with `account` every one of that account. */
export const statementsQuery = asOfQuery
  .extend({
    /** The id of a position, or of a commitment that has none. */
    account: uuid.optional(),
  })
  .strict();

export const statementsAgainstRecord = z
  .object({
    asOf: isoDate,
    /** The positions and commitments on record by the date, with a statement or without. */
    accounts: z.number().int().min(0),
    /** The ones that differ first; of one account the newest first. */
    items: z.array(checkedStatement),
  })
  .strict();
export type StatementsAgainstRecord = z.infer<typeof statementsAgainstRecord>;
