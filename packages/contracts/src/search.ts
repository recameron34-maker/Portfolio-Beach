import { z } from 'zod';
import { noteKind } from './notes.js';
import { dealStage, filterText, isoDate, nextStepState, noteSubject, uuid } from './schemas.js';
import { recordRef, taskState } from './tasks.js';

/*
 * What the search box of the shell answers (decision 0041, D31): the records whose names begin
 * with the words typed, by kind, at most SEARCH_SHOWN of each beside how many there are. A kind
 * is asked the way its own list is, as the person who asks: a record past a wall is not there and
 * is not counted, and a kind the person's role does not read is not named. A document says where
 * it was found and never what it says, and a note says what it is about, not its words.
 */

/** How many records of a kind an answer shows; the kind's own list shows them all. */
export const SEARCH_SHOWN = 5;

/** How much of a document's text the hub keeps to be searched: its first characters. */
export const DOCUMENT_TEXT_SEARCHED = 2000;

export const searchQuery = z.object({ q: filterText }).strict();

const count = z.number().int().nonnegative();

const group = <K extends string, T extends z.ZodRawShape>(
  kind: K,
  fields: T,
): z.ZodObject<{
  kind: z.ZodLiteral<K>;
  total: typeof count;
  items: z.ZodArray<z.ZodObject<{ id: typeof uuid } & T>>;
}> =>
  z.object({
    kind: z.literal(kind),
    /** How many the kind's own list holds for the same words. */
    total: count,
    items: z.array(z.object({ id: uuid, ...fields })).max(SEARCH_SHOWN),
  });

/** Whom a note is with, and the deal or the position it is about where it is about one. */
const withSponsor = { sponsorId: uuid, sponsorName: z.string(), about: noteSubject.nullable() };

export const searchGroup = z.discriminatedUnion('kind', [
  group('vehicle', {
    name: z.string(),
    vehicleType: z.string(),
    vintage: z.number().int().nullable(),
  }),
  group('client', { name: z.string() }),
  group('investment', {
    investmentNumber: z.string(),
    companyName: z.string(),
    vehicleName: z.string(),
    isActive: z.boolean(),
  }),
  group('sponsor', { name: z.string() }),
  /** A fund is shown on its sponsor's page. */
  group('fund', { name: z.string(), sponsorId: uuid, sponsorName: z.string() }),
  /** A company is shown by the position in it: the one there is, or the list of them. */
  group('company', { name: z.string(), positions: count, investmentId: uuid.nullable() }),
  group('contact', {
    fullName: z.string(),
    title: z.string().nullable(),
    sponsorId: uuid,
    sponsorName: z.string(),
  }),
  group('deal', { name: z.string(), stage: dealStage, sponsorName: z.string().nullable() }),
  group('notice', {
    noticeType: z.string(),
    state: z.string(),
    /** The company or the fund it is about. */
    about: z.string().nullable(),
    vehicleName: z.string(),
    dueDate: isoDate,
  }),
  group('document', {
    title: z.string(),
    fileName: z.string(),
    /** Where the words stand: in its title or file name, or in the text the hub keeps words of. */
    foundIn: z.enum(['name', 'text']),
    /** The page of the first of them in the text; null when it was filed before pages were kept. */
    page: z.number().int().positive().nullable(),
  }),
  /** What somebody wrote down about a call or a meeting; it is shown on the page of what it is about. */
  group('note', {
    type: noteKind,
    occurredOn: isoDate,
    writtenBy: z.string(),
    ...withSponsor,
  }),
  /** What has to happen after one of them. */
  group('step', {
    title: z.string(),
    state: nextStepState,
    dueDate: isoDate,
    owner: z.string(),
    ...withSponsor,
  }),
  /** What somebody has to do, about any record or about none. */
  group('task', {
    title: z.string(),
    state: taskState,
    dueDate: isoDate.nullable(),
    owner: z.string().nullable(),
    about: recordRef.nullable(),
  }),
  /** What a deal needs done before it goes on. */
  group('diligence', {
    title: z.string(),
    status: z.string(),
    opportunityId: uuid,
    dealName: z.string(),
  }),
]);

export const searchAnswer = z.object({
  /** The words as they were asked. */
  q: z.string(),
  groups: z.array(searchGroup),
});

export type SearchAnswer = z.infer<typeof searchAnswer>;
export type SearchGroup = z.infer<typeof searchGroup>;
export type SearchKind = SearchGroup['kind'];
export type SearchHit<K extends SearchKind> = Extract<SearchGroup, { kind: K }>['items'][number];
