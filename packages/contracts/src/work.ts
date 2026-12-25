import { z } from 'zod';
import { doubleItem } from './doubles.js';
import { decimalString, isoDate, uuid } from './schemas.js';
import { givenTo, recordRef } from './tasks.js';

/*
 * My work (decision 0041 D32, docs/18 section 26): what waits for a person over the whole book,
 * worked out when it is read. Each line is one record that waits: what it is, whom it is for,
 * since when, by when, and the one thing it asks for. The words are the page's; the codes are the
 * rule's (controls-work.ts of @pb/workflows, which the API and the preview both run).
 */

export const workKind = z.enum([
  'notice',
  'valuation',
  'value_to_propose',
  'suggestion',
  'file',
  'correction',
  'extraction',
  'document',
  'late_documents',
  'change_request',
  'deal',
  'closing',
  'diligence',
  'package',
  'base_case',
  'disclosure',
  'statistic',
  'wire',
  'exception',
  'question',
  'task',
  'next_step',
  'mention',
]);
export type WorkKind = z.infer<typeof workKind>;

/** The one thing a line asks for; `wait` when the next step is the system's. */
export const workStep = z.enum([
  'review_notice',
  'settle_notice',
  'record_payment',
  'draft_ticket',
  'approve_ticket',
  'confirm_funding',
  'reconcile_notice',
  'propose_value',
  'prepare_value',
  'approve_value',
  'lock_value',
  'decide_suggestion',
  'settle_rows',
  'approve_rows',
  'decide_correction',
  'review_figures',
  'classify_document',
  'ask_manager',
  'route_request',
  'start_request',
  'apply_request',
  'answer_deal',
  'look_again',
  'close_deal',
  'take_next_step',
  'look_for_conflict',
  'record_check',
  'cast_vote',
  'record_decision',
  'move_deal',
  'approve_split',
  'receive_paper',
  'settle_allocations',
  'confirm_closing',
  'generate_package',
  'correct_package',
  'submit_package',
  'approve_package',
  'release_package',
  'confirm_case',
  'name_source',
  'approve_wording',
  'approve_statistic',
  'withdraw_statistic',
  'verify_wire',
  'settle_exception',
  'finish_task',
  'answer_client',
  'finish_step',
  'open_comment',
  'wait',
]);
export type WorkStep = z.infer<typeof workStep>;

/** Overdue, due by the end of the week, due after it, or without a date. */
export const workGroup = z.enum(['overdue', 'this_week', 'no_date', 'later']);
export type WorkGroup = z.infer<typeof workGroup>;

export const workLine = z
  .object({
    /** The kind and the record it is about: no two lines have the same. */
    key: z.string(),
    kind: workKind,
    step: workStep,
    /** The record the step is taken on: the notice, the version, the file, the manager to ask. */
    id: uuid,
    /** What it is for: a position, a commitment, a deal, a client. Null when it is for none. */
    about: recordRef.nullable(),
    facts: z
      .object({
        /** The record's own words: a title, a summary, the name of a file, what a comment says. */
        text: z.string().nullable(),
        /**
         * The type of a notice, a paper, a change or a note, the rule of an exception, the source of a
         * file, what a correction asks for (`take_back`, `join`, `part`).
         */
        code: z.string().nullable(),
        periodEnd: isoDate.nullable(),
        version: z.number().int().nullable(),
        amount: decimalString.nullable(),
        currency: z.string().nullable(),
        /** Late papers of a manager, rows that wait in a file, checks of a package that failed. */
        count: z.number().int().nullable(),
        /** The day a manager was last asked, a client asked, or a call was held. */
        on: isoDate.nullable(),
        /** Who wrote the comment, who asked at the client, or who asked for the correction. */
        by: z.string().nullable(),
        /** What is on record of the payment of a notice. */
        payment: z.enum(['to_confirm', 'other_amount', 'none']).nullable(),
        /** The two records somebody asked to join, or to make two again. */
        pair: doubleItem.nullable(),
      })
      .strict(),
    /** Whom it waits for: a person when it was given to one, else whoever holds one of the roles. */
    with: z.object({ person: givenTo.nullable(), roles: z.array(z.string()) }).strict(),
    since: isoDate.nullable(),
    due: isoDate.nullable(),
    when: workGroup,
    /** Why it is the reader's: it was given to them, or it waits for a role they hold. */
    mine: z.enum(['owner', 'role']).nullable(),
    /** Their role would take the step, and the two-person rule leaves it to somebody else. */
    barred: z.boolean(),
    rowVersion: z.number().int().nullable(),
  })
  .strict();
export type WorkLine = z.infer<typeof workLine>;

/** The reader's own lines, everything that waits for somebody, or what waits with nobody. */
export const workWho = z.enum(['mine', 'everyone', 'nobody']);
export type WorkWho = z.infer<typeof workWho>;

/** The most lines one answer holds; `more` says how many it leaves out. */
export const WORK_LINES_MAX = 500;

export const workListQuery = z
  .object({
    who: workWho.default('mine'),
    kind: workKind.optional(),
    /** One position alone, for its Tasks tab. */
    investmentId: uuid.optional(),
    /** The day on the reader's own calendar, which near midnight is not the clock's. */
    on: isoDate.optional(),
  })
  .strict();
export type WorkListQuery = z.infer<typeof workListQuery>;

const count = z.number().int().nonnegative();
export const workPage = z
  .object({
    /** The day the list is judged by. */
    asOf: isoDate,
    lines: z.array(workLine).max(WORK_LINES_MAX),
    more: count,
    /** Over every kind, whatever was asked for. */
    counts: z
      .object({
        mine: count,
        everyone: count,
        /** The reader's role would take the step, and a second person has to. */
        secondPerson: count,
        /** Given to nobody yet, or to somebody who cannot open it any more. */
        nobody: count,
      })
      .strict(),
    /** The kinds there is something of, in the order they are listed. */
    kinds: z.array(
      z.object({ kind: workKind, mine: count, everyone: count, nobody: count }).strict(),
    ),
    /** The kinds whose own list the reader's role does not open: nothing is said of them. */
    hidden: z.array(workKind),
  })
  .strict();
export type WorkPage = z.infer<typeof workPage>;
