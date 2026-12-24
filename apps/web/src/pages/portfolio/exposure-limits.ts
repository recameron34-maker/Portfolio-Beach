import { D } from '@pb/calc';
import type {
  CountedOne,
  LimitLine,
  LimitMeasure,
  LimitOnRecord,
  LimitPlace,
  LimitRow,
} from '@pb/contracts';
import type { Tone } from '../../components/ui.js';
import { formatDate, formatPct, labelOf, MISSING, upperFirst } from '../../lib/format.js';
import { limitText } from '../../lib/limits.js';
import { recordPath } from '../../lib/record-path.js';
import type { FileColumn } from '../../lib/table-file.js';
import { inMillions } from './capital-left.js';

/*
 * The limits of a vehicle or a client in words (docs/08 rule 27.5; decision 0041, D27), for their
 * pages, the watchlist and a deal. Every figure is the API's. Pure.
 */

/** What a limit is on, as a sentence says it, and what of a record is missing where it has none. */
const ON: Readonly<Record<LimitMeasure, { one: string; its: string }>> = {
  'limit_measure.company': { one: 'one company', its: 'company' },
  'limit_measure.sponsor': { one: 'one sponsor', its: 'sponsor' },
  'limit_measure.sector': { one: 'one sector', its: 'sector' },
  'limit_measure.region': { one: 'one region', its: 'region' },
  'limit_measure.fund': { one: 'one fund', its: 'fund' },
};
/** "one company", "one sponsor". */
export const onOne = (measure: LimitMeasure): string => ON[measure].one;
/** "company", "sponsor": what a record has not, where a limit cannot be told of it. */
export const itsOwn = (measure: LimitMeasure): string => ON[measure].its;

/** A limit as it is recorded: never rounded. */
export const limitShare = (limit: string): string => limitText('Pct', limit);
/** "At most 15.0% in one company". */
export const limitWords = ({ measure, limit }: Pick<LimitOnRecord, 'measure' | 'limit'>): string =>
  `At most ${limitShare(limit)} in ${onOne(measure)}`;

const MOST_PLACES = 4;
/** A share beside its limit: with as many decimals as it takes to tell the two apart. */
export function shareBeside(share: string, limit: string): string {
  let places = 1;
  while (
    places < MOST_PLACES &&
    !D(share).eq(limit) &&
    formatPct(share, places) === formatPct(limit, places)
  )
    places += 1;
  return formatPct(share, places);
}

/** A company, a sponsor or a fund by its name; a sector or a region by the words of its code. */
export const placeName = (measure: LimitMeasure, { name }: Pick<LimitPlace, 'name'>): string =>
  measure === 'limit_measure.sector' || measure === 'limit_measure.region' ? labelOf(name) : name;
/** The page of what a line is about; null for a sector, a region and a fund, which have none. */
export function placePath(measure: LimitMeasure, { id }: Pick<LimitPlace, 'id'>): string | null {
  if (id === null) return null;
  if (measure === 'limit_measure.company')
    return recordPath({ entity: 'core.portfolio_company', id, under: null });
  if (measure === 'limit_measure.sponsor')
    return recordPath({ entity: 'core.sponsor', id, under: null });
  return null;
}
/** The page of whoever has the limit. */
export const holderPath = ({ kind, id }: LimitOnRecord['holder']): string | null =>
  recordPath({ entity: kind === 'vehicle' ? 'core.vehicle' : 'core.client', id, under: null });

const ENTITY = {
  investment: 'core.investment',
  commitment: 'core.commitment',
  deal: 'deal.opportunity',
} as const satisfies Record<CountedOne['kind'], string>;
export const countedPath = ({ kind, id }: CountedOne): string | null =>
  recordPath({ entity: ENTITY[kind], id, under: null });

/* ---- Where it stands ---- */

const STANDING = {
  over: { word: 'Over', tone: 'bad' },
  near: { word: 'Near', tone: 'watch' },
  within: { word: 'Within', tone: 'good' },
} as const satisfies Record<NonNullable<LimitLine['standing']>, { word: string; tone: Tone }>;
/** The state of a limit as a word and its dot; what cannot be said is no state. */
export const standingWords = (standing: LimitLine['standing']): { word: string; tone: Tone } =>
  standing === null ? { word: 'Not known', tone: 'neutral' } : STANDING[standing];

/** The limits to look at, by how pressing they are, and otherwise as the list has them. */
export const pressingOf = (rows: readonly LimitRow[]): LimitRow[] =>
  (['over', 'near', null] as const).flatMap((one) =>
    rows.filter(({ standing }) => standing === one),
  );

/** Why where a limit stands cannot be said, or why more may count than is known; null where it is the last word. */
export function whyOpen({
  reason,
  holder,
  measure,
}: Pick<LimitRow, 'reason' | 'holder' | 'measure'>): string | null {
  if (reason === null) return null;
  if (reason === 'no_base')
    return holder.kind === 'vehicle'
      ? 'What its clients committed is not all on record.'
      : 'What it committed is not on record.';
  return reason === 'no_amount'
    ? 'An amount that counts is not on record.'
    : `The ${itsOwn(measure)} of something that counts is not on record.`;
}

/** What is known to count in a line; the placeholder where none of it is. */
export const countsText = ({ known, amount }: LimitLine, currency: string): string =>
  amount === null && D(known).isZero() ? MISSING : inMillions(known, currency);
/** The same as a share of what was committed, which more may come on top of. */
export const shareText = (
  { share, amount }: Pick<LimitLine, 'share' | 'amount'>,
  limit: string,
): string | undefined =>
  share === null ? undefined : `${amount === null ? 'at least ' : ''}${shareBeside(share, limit)}`;

/** "$30.0M of the $200.0M committed": what the limit comes to. */
export const allowedText = ({
  allowed,
  committed,
  currency,
}: Pick<LimitRow, 'allowed' | 'committed' | 'currency'>): string | null =>
  allowed === null || committed === null
    ? null
    : `${inMillions(allowed, currency)} of the ${inMillions(committed, currency)} committed`;

/** "Partnership agreement, page 24"; null where no document is on record. */
export const saysSo = ({
  document,
  page,
}: Pick<LimitOnRecord, 'document' | 'page'>): string | null => {
  const words = [document, page === null ? null : `page ${page}`].filter((part) => part !== null);
  return words.length === 0 ? null : upperFirst(words.join(', '));
};

/** How many more lines a limit has than the one shown, and how many of them are near it or over. */
export function moreLines({ lines, others }: Pick<LimitRow, 'lines' | 'others'>): string | null {
  const [, ...rest] = lines;
  const more = rest.length + others;
  if (more === 0) return null;
  const pressing = rest.filter(({ standing }) => standing === 'over' || standing === 'near').length;
  return pressing === 0 ? `${more} more` : `${more} more, ${pressing} of them near it or over`;
}

/* ---- What is missing ---- */

/** Something the limits cannot be told of, with the records to put right. */
export interface LimitNote {
  key: string;
  /** The words before the names, and those after them. */
  before: string;
  of: readonly { key: string; name: string; path: string | null }[];
  after: string;
}

const byId = <T extends { id: string }>(items: readonly T[]): T[] => [
  ...new Map(items.map((one) => [one.id, one])).values(),
];
/** Vehicles by their names, each to its page. */
export const vehiclesNamed = (vehicles: readonly { id: string; name: string }[]): LimitNote['of'] =>
  vehicles.map(({ id, name }) => ({
    key: id,
    name,
    path: recordPath({ entity: 'core.vehicle', id, under: null }),
  }));

/** What is not on record and counts against these limits, each once whatever number of limits it opens. */
export function notesOf(rows: readonly LimitRow[]): LimitNote[] {
  const named = (items: readonly CountedOne[]): LimitNote['of'] =>
    byId(items).map((one) => ({ key: one.id, name: one.name, path: countedPath(one) }));
  const amounts = named(rows.flatMap(({ withoutAmount }) => withoutAmount));
  const shares = byId(rows.flatMap(({ withoutShare }) => withoutShare));
  const noBase = rows.find(({ reason }) => reason === 'no_base');
  return [
    ...(noBase === undefined
      ? []
      : [
          {
            key: 'base',
            before:
              noBase.holder.kind === 'vehicle'
                ? 'What its clients committed is not all on record, so nothing says what these limits come to.'
                : 'What it committed is not on record, so nothing says what these limits come to.',
            of: [],
            after: '',
          },
        ]),
    ...(shares.length === 0
      ? []
      : [
          {
            key: 'shares',
            before: 'Its share of ',
            of: vehiclesNamed(shares),
            after: ' is not on record, so nothing says what it has of what is held there.',
          },
        ]),
    ...(amounts.length === 0
      ? []
      : [
          {
            key: 'amounts',
            before: 'What is not on record is what was paid for or committed to ',
            of: amounts,
            after: '. More may count than stands here.',
          },
        ]),
    ...rows.flatMap(({ id, measure, unplaced, currency }): LimitNote[] =>
      unplaced.items.length === 0
        ? []
        : [
            {
              key: id,
              before: `The ${itsOwn(measure)} of `,
              of: named(unplaced.items),
              after: ` is not on record: ${D(unplaced.known).isZero() ? 'what it takes' : inMillions(unplaced.known, currency)} counts in no line of the limit on ${onOne(measure)}.`,
            },
          ],
    ),
  ];
}

/** The limits that are not compared: ended, or still to come, each in one line. */
export const standsAside = (
  ended: readonly LimitOnRecord[],
  later: readonly LimitOnRecord[],
): { limit: LimitOnRecord; words: string }[] => [
  ...later.map((limit) => ({
    limit,
    words: D(limit.limit).gte(1)
      ? `From ${formatDate(limit.asOf)}: no limit on ${onOne(limit.measure)}`
      : `From ${formatDate(limit.asOf)}: ${limitShare(limit.limit)} at most in ${onOne(limit.measure)}`,
  })),
  ...ended.map((limit) => ({
    limit,
    words: `No limit on ${onOne(limit.measure)} since ${formatDate(limit.asOf)}`,
  })),
];

/* ---- As a file ---- */

const largest = ({ lines }: LimitRow): LimitLine | undefined => lines[0];
const largestName = (row: LimitRow): string | null => {
  const line = largest(row);
  return line === undefined ? null : placeName(row.measure, line);
};
const knownOf = (line: LimitLine | undefined): string | null =>
  line === undefined || (line.amount === null && D(line.known).isZero()) ? null : line.known;
/** What a limit still leaves where it is fullest; all of it while nothing counts against it. */
export const roomOf = (row: LimitRow): string | null => {
  const line = largest(row);
  return line === undefined ? row.allowed : line.room;
};
/** One row for each limit, as the page has it, with what it rests on in columns of their own. */
export const LIMITS: readonly FileColumn<LimitRow>[] = [
  ['Limit', 'text', limitWords],
  ['Standing', 'text', (row) => standingWords(row.standing).word],
  ['Largest', 'text', largestName],
  ['Counts', 'money', (row) => knownOf(largest(row))],
  ['Share of what was committed', 'percent', (row) => largest(row)?.share],
  ['Room left', 'money', roomOf],
  ['Currency', 'text', (row) => row.currency],
  ['At most', 'percent', (row) => row.limit],
  ['Which is', 'money', (row) => row.allowed],
  ['Committed', 'money', (row) => row.committed],
  ['Applies from', 'day', (row) => row.asOf],
  ['Document', 'text', (row) => row.document],
  ['Page', 'text', (row) => row.page],
  ['Note', 'text', (row) => row.note],
  ['What is missing', 'text', whyOpen],
];
/** The same with whose limit it is, for a list of several. */
export const LIMITS_OF_ALL: readonly FileColumn<LimitRow>[] = [
  ['Vehicle or client', 'text', (row) => row.holder.name],
  ...LIMITS,
];
