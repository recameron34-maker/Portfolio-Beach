import { isClientLike } from './client-names.js';
import { columnWords } from './columns.js';
import type { FileNames } from './names.js';
import { OTHER_LIST, plainWords } from './other-lists.js';
import type { ColumnUse, Recognition, SheetContext } from './recognize.js';
import { listed, say, upper } from './say.js';
import type { GridTable } from './table.js';
import { isGap } from './values.js';
import { notRead } from './wide.js';

/*
 * People who are not at a sponsor (decision 0041, D51). A person on record belongs to a sponsor.
 * The working group list of a deal has the lawyers, the lender and the company beside them, and a
 * list of those who work for us has nobody else, so a firm there is a sponsor only where neither
 * its role nor its name says otherwise. The people of the others are left out, each with the word
 * that says so, and none of their firms becomes a sponsor.
 */

/** Lawyers of one side. "General counsel" is a job at a sponsor. */
const COUNSEL_OF =
  /\b(?:sponsors?|gp|our|lenders?|compan(?:y|ies)|buyers?|sellers?|vendors?|borrowers?|issuers?|outside|external|local|investors?|lps?|clients?|target|management|co-?investors?)(?:'s?)? (?:legal )?counsel\b|\bcounsel (?:to|for) |^of counsel$|\blaw ?firms?\b/;
/** Who somebody else is at whatever firm, and in whatever column it stands. */
const SURE: readonly RegExp[] = [
  COUNSEL_OF,
  /^(?:(?:senior|junior|mezz(?:anine)?|unitranche|first lien|second lien|existing|new|direct) )*lenders?$/,
  /^(?:mandated )?(?:lead )?arrangers?$/,
  /\b(?:facility|administrative|collateral|security|escrow|paying|transfer|placement|rating) agents?\b/,
];
/** Who somebody else is where a column says whose side each person is on. At a sponsor it can be a job. */
const IN_A_LIST_OF_SIDES: readonly RegExp[] = [
  /^(?:\w+ )?counsel$|^(?:external |outside )?(?:lawyers?|solicitors?|attorneys?|legal advis[eo]rs?)$|^notar(?:y|ies)$/,
  /^(?:(?:fund|external|group|company|statutory|independent) )*(?:auditors?|accountants?|administrators?|custodians?|depositar(?:y|ies)|valuers?|appraisers?)$/,
  /^(?:(?:our|custody|depositary|investment|relationship|escrow|house) )*(?:banks?|bankers?|brokers?|insurers?|agents?)$/,
  /^(?:\w+ ){0,2}(?:dd|due diligence)(?: (?:providers?|advis[eo]rs?|consultants?))?$|\bquality of earnings\b/,
  /^(?:r&w(?:i)?|w&i|d&o|title|insurance)(?: (?:insurers?|brokers?|underwriters?|insurance))?$/,
  /^(?:(?:financial|m&a|sell-?side|buy-?side|tax|debt|strategic|commercial|technical|insurance|environmental|esg|it) )*(?:advis[eo]rs?|consultants?)$/,
  /^(?:sellers?|vendors?|buyers?|purchasers?|targets?|borrowers?|issuers?)$/,
  /^(?:rechtsberater|(?:rechts)?anwalte?|notare?|steuerberater|wirtschaftsprufer|verwalter|depotbank|kreditgeber|verkaufer|kaufer|berater)$/,
  /^(?:avocats?|notaires?|conseils?|commissaires? aux comptes|preteurs?|banques?|depositaire|vendeurs?|acheteurs?)$/,
];
/** What says whose side it is only among others that do. */
const BESIDE_OTHERS =
  /^(?:(?:portfolio )?compan(?:y|ies)|(?:target |company )?management(?: team)?|(?:co-?|other |lead )?investors?|lps?|limited partners?|clients?|us|our (?:team|side|people)|internal|tax|audit|legal|insurance|banking)$/;
/** The side whose people are on record. "Manager" is a job wherever nobody else stands beside it. */
const IS_SPONSOR = /^(?:(?:lead|co-?|financial|equity|deal) ?)*sponsors?$|^gps?$/;
const IS_SPONSOR_TOO =
  /^general partners?$|^(?:(?:fund|investment|asset) )?managers?$|^(?:pe|private equity)(?: (?:firm|house|sponsor))?$/;

/** The trade of a firm that is no sponsor, as its name has it, unless the name says that it invests too. */
const OTHER_TRADE =
  /\b(?:legal|law|lawyers|solicitors?|attorneys?|counsel|audit|auditors|assurance|accountants|accounting|tax|taxes|notaries|fund services|fund administration|custody|custodians?|depositary|insurance|insurers|brokers|brokerage)\b|^(?:the )?bank of\b|\bbank(?:,? (?:n\.?a|plc|ag|sa|nv|ltd|limited|inc|corp|trust|llc|co)\.?)?$/;
const INVESTS =
  /\b(?:capital|equity|ventures?|investments?|investors?|assets?|buy-?outs?|growth|private)\b/;

const isAny = (words: readonly RegExp[], text: string): boolean =>
  words.some((word) => word.test(text));
const isOther = (text: string): boolean => isAny(SURE, text) || isAny(IN_A_LIST_OF_SIDES, text);
const isOfOtherTrade = (firm: string): boolean =>
  OTHER_TRADE.test(plainWords(firm)) && !INVESTS.test(plainWords(firm));
/** Whether a firm is known not to be a sponsor. The sheet that lists the sponsors knows them best. */
const isNoSponsor = (firm: string, names: FileNames): boolean =>
  !names.isListed('sponsor', firm) &&
  (isOfOtherTrade(firm) ||
    isClientLike(firm) ||
    (['company', 'client'] as const).some((party) => names.has(party, firm)));
/** "LENDER: Mock Direct Lending" is a line over the people of a lender. */
const sideOf = (line: string): string => plainWords(line.split(':', 1)[0] ?? '');

const WHY = 'and only people at sponsors are kept.';
/** Why a column is no job title that says whose side each person is on. */
const SAYS_WHOSE = 'it says whose side each person is on';
const QUOTED = 3;

interface People {
  /** The rows with a person, zero-based. */
  rows: readonly number[];
  /** The line over some of them that is of somebody else. */
  under: ReadonlyMap<number, { text: string; row: number }>;
}

/** The rows with people, and those under a line that names another side. */
function peopleOf(table: GridTable, person: readonly number[]): People {
  const { grid, header, end, repeats } = table;
  const rows: number[] = [];
  const under = new Map<number, { text: string; row: number }>();
  let over: { text: string; row: number } | null = null;
  for (let row = header + 1; row < end; row += 1) {
    const cells = grid.rows[row] ?? [];
    const filled = cells.flatMap(({ text }) => (isGap(text) ? [] : [text.trim()]));
    const [first = ''] = filled;
    if (filled.length === 0 || repeats.has(row)) continue;
    const isNamed = filled.length === 2 && isOther(sideOf(first));
    if (filled.length === 1 || isNamed) {
      const isTheirs = isOther(sideOf(first)) || isOfOtherTrade(first);
      over = isTheirs ? { text: filled.join(' '), row } : null;
      continue;
    }
    if (!person.some((index) => !isGap(cells[index]?.text ?? ''))) continue;
    rows.push(row);
    if (over !== null) under.set(row, over);
  }
  return { rows, under };
}

/**
 * The contacts of a sheet without the people of others, where it has some; a note that says so
 * where it has nobody else.
 */
export function withoutOthers(
  table: GridTable,
  recognition: Recognition,
  context: SheetContext,
  names: FileNames,
): Recognition {
  const { kind, use } = recognition;
  if (kind !== 'contact' || !use) return recognition;
  // A second look, with the names of the whole file, starts again.
  const columns = recognition.columns.map(({ planned: _planned, ...one }): ColumnUse => one);
  const isGiven = context.kind !== undefined;
  const textOf = (row: number, { column }: ColumnUse): string => {
    const text = table.grid.rows[row]?.[column.index]?.text.trim() ?? '';
    return isGap(text) ? '' : text;
  };
  const those = (field: string): ColumnUse[] => columns.filter((one) => one.field === field);
  const [firm] = those('sponsor');
  const person = [...those('fullName'), ...those('email')];
  const [name] = person;
  const { rows, under } = peopleOf(
    table,
    person.map(({ column }) => column.index),
  );
  if (name === undefined || rows.length === 0) return recognition;
  const all = { ...recognition, columns };

  const firmOn = (row: number): string => (firm === undefined ? '' : textOf(row, firm));
  const left = new Map<ColumnUse, Map<number, string>>();
  const isLeft = (row: number): boolean => [...left.values()].some((some) => some.has(row));
  const leave = (by: ColumnUse, row: number, why: string): void => {
    if (isLeft(row)) return;
    const some = left.get(by) ?? new Map<number, string>();
    left.set(by, some.set(row, `${why}, ${WHY}`));
  };
  const says = (by: ColumnUse, text: string): string =>
    `${upper(columnWords(by.column))} says "${text}"`;

  // What a column says of whose side each person is on. One that a person set is what they said.
  const ofSides = new Set<ColumnUse>();
  for (const one of columns) {
    if (one.strength === 'given' || (one.field !== null && one.field !== 'title')) continue;
    let above = { text: '', firm: '' };
    const said = new Map<number, string>();
    for (const row of rows) {
      const [own, at] = [textOf(row, one), firmOn(row)];
      const isBelow = own === '' && (at === '' || at === above.firm);
      if (!isBelow) above = { text: own, firm: at };
      said.set(row, isBelow ? above.text : own);
    }
    const isJob = (row: number, text: string): boolean =>
      !isAny(SURE, text) && INVESTS.test(plainWords(firmOn(row)));
    const texts = [...said].map(([row, text]) => ({ row, text, words: plainWords(text) }));
    const others = texts.filter(({ row, words }) => isOther(words) && !isJob(row, words));
    const isTheSponsor = ({ words }: { words: string }): boolean =>
      IS_SPONSOR.test(words) || (others.length > 0 && IS_SPONSOR_TOO.test(words));
    const sponsors = texts.filter(isTheSponsor);
    const filled = texts.filter(({ text }) => text !== '').length;
    const isOfSides =
      filled > 0 &&
      (others.length > 0
        ? (others.length + sponsors.length) * 2 >= filled
        : sponsors.length === filled);
    if (isOfSides) ofSides.add(one);
    const theirs = new Set(sponsors.map(({ row }) => firmOn(row)).filter((at) => at !== ''));
    for (const { row, text, words } of texts) {
      const isTheirs = IS_SPONSOR.test(words) || theirs.has(firmOn(row));
      if (text === '' || isTheirs) continue;
      const isSaid = isAny(SURE, words) || (isOfSides && others.some((other) => other.row === row));
      // Where a column says who is the sponsor, whoever is at another firm is not.
      const isApart = isOfSides && theirs.size > 0 && firmOn(row) !== '';
      if (isSaid || isApart || (isOfSides && BESIDE_OTHERS.test(words)))
        leave(one, row, says(one, text));
    }
  }
  for (const [row, { text, row: at }] of under)
    leave(name, row, `Row ${String(at + 1)} over it says "${text}"`);
  if (firm !== undefined && !isGiven)
    for (const row of rows) {
      const text = firmOn(row);
      if (isNoSponsor(text, names)) leave(firm, row, says(firm, text));
    }

  if (left.size === 0 && ofSides.size === 0) return all;
  if (rows.every(isLeft)) {
    // Somebody who says that they are contacts knows better than the words.
    if (isGiven) return all;
    const [[by, some] = [name, new Map<number, string>()]] = left;
    const texts = [
      ...new Set([...some.keys()].map((row) => under.get(row)?.text ?? textOf(row, by))),
    ];
    const quoted = listed(texts.slice(0, QUOTED).map((text) => `"${text}"`));
    const where =
      by === name ? 'The lines over the people say' : `${upper(columnWords(by.column))} says`;
    const message = `${where} ${quoted}${texts.length > QUOTED ? ' and more' : ''}, and only people at sponsors are kept, so nothing on it is read. If its people are at sponsors all the same, say that they are contacts.`;
    const cell = `${by.column.letter}${String(([...some.keys()][0] ?? 0) + 1)}`;
    return notRead(table, null, say(OTHER_LIST, 'note', message, null, cell));
  }
  return {
    ...recognition,
    columns: columns.map((one) => {
      const planned = left.get(one);
      const own = planned === undefined ? one : { ...one, planned };
      if (!ofSides.has(one)) return own;
      const { unknown: _unknown, ...rest } = own;
      return { ...rest, field: null, strength: null, reason: SAYS_WHOSE };
    }),
  };
}
