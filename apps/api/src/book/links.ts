import { randomUUID } from 'node:crypto';
import type { BookLink, BookNameChoice, BookParty } from '@pb/contracts';
import { inLaw, normalizeName } from '@pb/validation';
import { compareText } from '../common/order.js';
import { NameBook } from './names.js';
import type { NearName } from './names.js';
import {
  NOT_STATED,
  PARTY_KINDS,
  entityName,
  finding,
  isNotStated,
  mention,
  rowWords,
} from './model.js';
import type { DraftRow, Entity, Party, PartyKind, Position } from './model.js';
import { isWalled } from './record.js';
import type { OnRecord, ReaderSees } from './record.js';

/*
 * Which record a name means (docs/03 section 5, decision 0041 D7). A name that is on record, or
 * that an earlier row of the file has opened, is that record, also when only the legal form at its
 * end is different and no other record could be meant: the row says so. A name close to one is a
 * question for a person, once per name; what they answered is given back in `choices`. Anything
 * else is a new record, and the row says so. Nothing the reader may not see is ever offered to them.
 */

const choiceKey = (party: BookParty, name: string): string => `${party}|${normalizeName(name)}`;

/** A record that is new in this file. */
export function newParty(kind: PartyKind, name: string, facts: Party['facts'] = {}): Party {
  return {
    kind,
    id: randomUUID(),
    onRecord: false,
    name,
    sponsor: null,
    standsForFund: false,
    facts: { [kind]: name, ...facts },
    said: new Map(),
  };
}

export class PartyLinks {
  private readonly names: Record<PartyKind, NameBook<Party>>;
  private readonly choices = new Map<string, BookNameChoice>();
  private readonly byId = new Map<string, Party>();
  /** Companies that only stand for a fund, by the fund's name: a company cannot be opened under it. */
  private readonly standIns = new Set<string>();
  /** The first row to use each new name, so the next close one can point at it. */
  private readonly firstUse = new Map<Party, DraftRow>();
  /** The row of the file that gives a company or a client each name beside its own. */
  private readonly otherNames = new Map<string, DraftRow>();
  /** What a near name was answered with, so every row that uses it is told once each and searched for once. */
  private readonly nearNames = new Map<string, NearName<Party>[]>();
  /** The positions of a company that is held behind walls alone: a row that names it is about them. */
  private readonly walledCompanies = new Map<Party, Position[]>();
  private notStated: Party | null = null;

  constructor(
    record: OnRecord,
    private readonly sees: ReaderSees,
    choices: readonly BookNameChoice[],
    /** Every name the rows of the file give. */
    given: Iterable<{ kind: PartyKind; name: string }> = [],
  ) {
    const book = (): NameBook<Party> => new NameBook<Party>(record.guards);
    this.names = {
      vehicle: book(),
      sponsor: book(),
      fund: book(),
      company: book(),
      client: book(),
    };
    for (const kind of PARTY_KINDS)
      for (const party of record.parties[kind]) {
        this.byId.set(party.id, party);
        // A stand-in company carries its fund's name: the fund is what the name means.
        if (party.standsForFund) {
          this.standIns.add(normalizeName(party.name));
          continue;
        }
        if (kind === 'sponsor' && isNotStated(party.name)) {
          this.notStated = party;
          this.names.sponsor.add(party, party.name, { near: false });
        } else this.names[kind].add(party, party.name);
      }
    for (const { party, name } of record.otherNames)
      if (!party.standsForFund) this.names[party.kind].add(party, name);
    for (const choice of choices) this.choices.set(choiceKey(choice.party, choice.name), choice);
    for (const { kind, name } of given) this.names[kind].seen(name);
    const open = new Set<Party>();
    for (const position of record.positions) {
      const { company } = position;
      if (isWalled(record, position))
        this.walledCompanies.set(company, [...(this.walledCompanies.get(company) ?? []), position]);
      else open.add(company);
    }
    for (const company of open) this.walledCompanies.delete(company);
  }

  /** The positions behind walls that naming this company is about; none when any of its positions is open. */
  behindWalls(company: Party): readonly Position[] {
    return this.walledCompanies.get(company) ?? [];
  }

  /** The person's answer about a name, when they gave one. */
  choice(party: BookParty, name: string): BookNameChoice | undefined {
    return this.choices.get(choiceKey(party, name));
  }

  /** The record on file or in this file by its id. */
  find(id: string): Party | undefined {
    return this.byId.get(id);
  }

  /** Whether this record may be named to the reader: a fund only with its sponsor, whose name it carries. */
  mayName(party: Party): boolean {
    if (party.sponsor !== null) return this.mayName(party.sponsor);
    if (!party.onRecord) return true;
    if (party.kind === 'sponsor') return this.sees.sponsors.has(party.id);
    return party.kind !== 'company' || !this.sees.hiddenCompanies.has(party.id);
  }

  /** The records that go by exactly this name. */
  exact(kind: PartyKind, name: string): readonly Party[] {
    return this.names[kind].exact(name);
  }

  /** The records a name stands for without asking: those that go by it, or the one it is by rule. */
  known(kind: PartyKind, name: string): readonly Party[] {
    const exact = this.exact(kind, name);
    if (exact.length > 0) return exact;
    const other = this.otherWay(kind, name);
    if (other !== null) return this.known(kind, other);
    const same = this.byRule(kind, name);
    return same === null ? exact : [same];
  }

  /**
   * The other name of the file a person said this one means, as far as it goes: of three ways to
   * write it the last one said counts. Where the answers run in a circle the first of its names in
   * the alphabet does, so every row reads them alike. Null when nothing was said.
   */
  private otherWay(kind: PartyKind, name: string): string | null {
    const chain = [name];
    for (;;) {
      const next = this.choice(kind, chain.at(-1) ?? '')?.sameAs;
      if (next === undefined) break;
      const at = chain.findIndex((one) => normalizeName(one) === normalizeName(next));
      if (at >= 0) {
        const [first = name] = chain
          .slice(at)
          .sort((a, b) => compareText(normalizeName(a), normalizeName(b)));
        return normalizeName(first) === normalizeName(name) ? null : first;
      }
      chain.push(next);
    }
    return chain.length === 1 ? null : (chain.at(-1) ?? null);
  }

  /** The one record that differs from a name by its legal form alone, unless a person said another. */
  private byRule(kind: PartyKind, name: string): Party | null {
    if (this.choice(kind, name) !== undefined) return null;
    return this.names[kind].inOtherForm(name, (party) => this.mayName(party));
  }

  /** Whether a name is close to one on record that may be named, or a person has said which record it is. */
  isClose(kind: PartyKind, name: string): boolean {
    return (
      this.choice(kind, name) !== undefined ||
      this.near(kind, name).some(({ record }) => record.onRecord && this.mayName(record))
    );
  }

  /** The sponsor of what nobody has named a sponsor for. */
  sponsorNotStated(): Party {
    this.notStated ??= newParty('sponsor', NOT_STATED);
    return this.notStated;
  }

  /**
   * The record a name of the row means. Null when it needs a person, with the question on the row.
   * A new one is opened under this name and listed on the row.
   */
  link(row: DraftRow, kind: PartyKind, field: string, name: string): Party | null {
    const exact = this.names[kind].exact(name);
    const only = exact.length === 1 ? exact[0] : undefined;
    if (only !== undefined) {
      const by = this.otherNames.get(choiceKey(kind, name));
      if (by !== undefined) {
        const message = `"${name}" is read as ${only.name}: ${rowWords(by, row)} gives it as another name of it.`;
        finding(row, 'note', 'other_name', message, field);
      }
      return this.use(row, only, name);
    }
    if (kind === 'company' && this.standIns.has(normalizeName(name))) {
      const message = `"${name}" is on record as a sponsor's fund, not as a company. Give it as the fund.`;
      finding(row, 'error', 'name_of_fund', message, field);
      return null;
    }
    const answer = this.choice(kind, name);
    const other = exact.length === 0 ? this.otherWay(kind, name) : null;
    if (other !== null) return this.oneWith(row, kind, field, name, other);
    if (exact.length === 0 && answer?.recordId === null) return this.open(row, kind, name);
    const same = exact.length === 0 ? this.byRule(kind, name) : null;
    if (same !== null) {
      const what =
        inLaw(name).form === inLaw(same.name).form
          ? 'only "The" or "and"'
          : 'only the legal form at the end';
      const message = `"${name}" is read as ${same.name}: ${what} is different.`;
      finding(row, 'note', 'legal_form', message, field);
      return this.use(row, same, name);
    }
    const near = this.near(kind, name);
    if (answer !== undefined && answer.recordId !== null) {
      const chosen = this.byId.get(answer.recordId);
      const guard = near.find((n) => n.record === chosen)?.guard ?? null;
      if (chosen !== undefined && guard === null) return this.keepName(row, chosen, name);
      if (chosen !== undefined && guard !== null) {
        this.question(row, kind, field, name, [chosen], guard);
        return null;
      }
    }
    const candidates =
      exact.length > 1
        ? exact.map((record) => ({ record, guard: null }))
        : near.filter(({ record }) => record.onRecord);
    const offered = candidates.filter(({ record }) => this.mayName(record));
    if (offered.length > 0) {
      this.question(
        row,
        kind,
        field,
        name,
        offered.map((o) => o.record),
        offered[0]?.guard ?? null,
      );
      return null;
    }
    const inFile = near.find(({ record }) => !record.onRecord && this.mayName(record))?.record;
    if (inFile !== undefined) this.closeInFile(row, kind, field, name, inFile);
    return this.open(row, kind, name);
  }

  /**
   * A name the person said is another name of the file written differently: the row is about what
   * that one means, which it opens where no row before it did.
   */
  private oneWith(
    row: DraftRow,
    kind: PartyKind,
    field: string,
    name: string,
    other: string,
  ): Party | null {
    const before = row.links.length;
    const party = this.link(row, kind, field, other);
    if (party === null) return null;
    // The row names it once, the way the file writes it here.
    const added = row.links.splice(before).filter((link) => link.name !== other);
    row.links.push(...added);
    return this.keepName(row, party, name);
  }

  /** Another name a row gives a company: every later row that uses it means that company. */
  alsoCalled(row: DraftRow, party: Party, name: string): void {
    this.names[party.kind].add(party, name);
    this.otherNames.set(choiceKey(party.kind, name), row);
  }

  /** A record the row names without writing its name: the only vehicle that holds a company, a fund's sponsor. */
  implied(row: DraftRow, party: Party): Party {
    this.show(row, { party: party.kind, name: party.name, entity: party });
    return party;
  }

  private near(kind: PartyKind, name: string): NearName<Party>[] {
    const key = choiceKey(kind, name);
    const before = this.nearNames.get(key);
    if (before !== undefined) return before;
    const found = this.names[kind].near(name);
    this.nearNames.set(key, found);
    return found;
  }

  private use(row: DraftRow, party: Party, name: string): Party {
    if (!party.onRecord) row.opens.add(party);
    this.show(row, { party: party.kind, name, entity: party });
    return party;
  }

  private open(row: DraftRow, kind: PartyKind, name: string): Party {
    const party = newParty(kind, name);
    this.names[kind].add(party, name);
    this.byId.set(party.id, party);
    this.firstUse.set(party, row);
    return this.use(row, party, name);
  }

  /** The person said the name is this record: it is kept as another name of it when the row is taken in. */
  private keepName(row: DraftRow, party: Party, name: string): Party {
    row.writes.push({ what: 'alias', party, name });
    finding(
      row,
      'note',
      'name_kept',
      `"${name}" is read as ${party.name}, and is kept as another name of it.`,
      kindField(row, party.kind),
    );
    this.show(row, { party: party.kind, name, entity: party });
    return party;
  }

  private question(
    row: DraftRow,
    kind: PartyKind,
    field: string,
    name: string,
    candidates: readonly Party[],
    guard: string | null,
  ): void {
    row.links.push({
      party: kind,
      name,
      state: 'near',
      recordId: null,
      recordName: null,
      candidates: candidates.slice(0, 8).map((c) => ({ id: c.id, name: c.name })),
    });
    mention(row, ...candidates);
    const names = listNames(candidates.map((c) => c.name));
    const same = this.names[kind].exact(name).length > 1;
    finding(
      row,
      'error',
      'near_name',
      guard !== null
        ? `"${name}" is never read as ${names} (${guard}). Say it is a new ${kind}, or write the name of the one it is.`
        : same
          ? `"${name}" is the name of more than one ${kind}: ${names}. Say which one it is.`
          : `"${name}" is close to ${names}. Say whether it is the same ${kind} or a new one.`,
      field,
    );
  }

  private closeInFile(
    row: DraftRow,
    kind: PartyKind,
    field: string,
    name: string,
    other: Party,
  ): void {
    const first = this.firstUse.get(other);
    mention(row, other);
    finding(
      row,
      'warning',
      'near_in_file',
      `"${name}" is close to "${other.name}"${first === undefined ? '' : ` in ${rowWords(first, row).toLowerCase()}`}: they are opened as two ${kind} records.`,
      field,
      { otherName: other.name },
    );
  }

  private show(row: DraftRow, link: { party: BookParty; name: string; entity: Entity }): void {
    showLink(row, link.party, link.name, link.entity);
  }
}

/** The link of a row to a record, as the person sees it. */
export function showLink(row: DraftRow, party: BookParty, name: string, entity: Entity): void {
  if (row.links.some((l) => l.party === party && l.name === name && l.state !== 'near')) return;
  const link: BookLink = {
    party,
    name,
    state: entity.onRecord ? 'found' : 'new',
    recordId: entity.onRecord ? entity.id : null,
    recordName: entity.onRecord
      ? entity.kind === 'investment'
        ? `${entity.number ?? ''} ${entityName(entity)}`.trim()
        : entityName(entity)
      : null,
    candidates: [],
  };
  row.links.push(link);
}

/** The field of the row's kind that names a party; the party's own word when it has none. */
const kindField = (row: DraftRow, kind: PartyKind): string | null =>
  Object.hasOwn(row.values, kind) ? kind : null;

/** "Example Growth Partners III", or "A, B and 3 more". */
export function listNames(names: readonly string[]): string {
  const shown = names.slice(0, 5);
  const more = names.length - shown.length;
  if (more > 0) return `${shown.join(', ')} and ${more} more`;
  return shown.length < 2
    ? (shown[0] ?? '')
    : `${shown.slice(0, -1).join(', ')} and ${shown.at(-1) ?? ''}`;
}
