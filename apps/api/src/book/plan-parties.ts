import { randomUUID } from 'node:crypto';
import type { BookKind } from '@pb/contracts';
import { normalizeName, placeOf } from '@pb/validation';
import { fmtDate } from '../common/dates.js';
import { joinList } from '../common/format.js';
import { CLIENT_COLUMNS } from './client-columns.js';
import { factNow, finding, labelOf, mention } from './model.js';
import type {
  ClientCommitment,
  Contact,
  Deal,
  DraftRow,
  Entity,
  FundHolding,
  Party,
  PartyKind,
  RestrictedName,
} from './model.js';
import { DEAL_FACTS, leadOf, offeredShares, standingOf } from './plan-deals.js';
import { compareHeld } from './plan-held.js';
import type { KindPlanner, Plan } from './plan.js';

/*
 * The rows that say who and what there is: vehicles, clients, sponsors, funds, companies, what a
 * client committed, what a fund holds, people and deals.
 */

/** What a fund takes, and what its investors earn first: shares, each of the whole. */
const CHARGES = ['managementFee', 'carriedInterest', 'preferredReturn'] as const;

/** The facts of a party beyond its name, by the field that gives them. */
const FACTS: Readonly<Record<PartyKind, readonly string[]>> = {
  vehicle: [
    'vehicleType',
    'vintage',
    'currency',
    'finalCloseDate',
    'investmentPeriodEnd',
    'termEnd',
  ],
  sponsor: ['tier', 'geography', 'description'],
  fund: [
    'vintage',
    'strategy',
    'sizeTarget',
    'sizeHardCap',
    'sizeFinal',
    'currency',
    ...CHARGES,
    'investmentPeriodEnd',
    'termEnd',
    'nextRaise',
    'investedShare',
    'investedAsOf',
    'decidedBy',
    'wantedToSee',
  ],
  company: ['sector', 'geography', 'description', 'headOfficeCity', 'headOfficeCountry'],
  client: Object.keys(CLIENT_COLUMNS),
};
/** A fact its table cannot leave empty: a form that empties it is told so. */
const NEVER_EMPTY = new Set([
  'vehicleType',
  'tier',
  'currency',
  'dealType',
  'receivedDate',
  'reason',
]);

/** The new record of a kind that is no party and no position. */
const opened = <T extends Entity>(
  row: DraftRow,
  entity: Omit<T, 'id' | 'onRecord' | 'facts' | 'said'>,
): T => {
  const made = {
    ...entity,
    id: randomUUID(),
    onRecord: false,
    facts: {},
    said: new Map(),
  } as unknown as T;
  row.opens.add(made);
  return made;
};

/** Every fact the row gives of a record, one by one. */
export function facts(plan: Plan, row: DraftRow, entity: Entity, fields: readonly string[]): void {
  for (const field of fields) {
    if (!plan.speaks(row, field)) continue;
    if ((row.values[field] ?? null) !== null || !NEVER_EMPTY.has(field))
      plan.fact(row, entity, field);
    else if (entity.onRecord)
      finding(
        row,
        'note',
        'never_empty',
        `${labelOf(row, field)} is never empty, so the one on record is kept. Give another to change it.`,
        field,
      );
  }
}

const itself = (kind: PartyKind): KindPlanner => ({
  link: (plan, row) => {
    linkParty(plan, row, kind);
  },
});

export const PARTY_PLANNERS = {
  vehicle: itself('vehicle'),
  sponsor: itself('sponsor'),
  fund: itself('fund'),
  company: itself('company'),
  client: itself('client'),
  client_commitment: { link: linkClientCommitment },
  fund_holding: { link: linkFundHolding, compare: compareHeld },
  contact: { link: linkContact },
  deal: { link: linkDeal },
  restricted_name: { link: linkRestrictedName },
} satisfies Partial<Record<BookKind, KindPlanner>>;

function linkParty(plan: Plan, row: DraftRow, kind: PartyKind): void {
  const party = row.recordId === null ? plan.party(row, kind) : renamed(plan, row, kind);
  row.subject = party;
  // The sponsor is linked even when the fund's own name is a question, so both are asked at once.
  const sponsor = kind === 'fund' ? plan.party(row, 'sponsor') : null;
  if (party === null) return;
  facts(plan, row, party, FACTS[kind]);
  if (kind === 'fund') {
    charges(plan, row);
    investedOnADay(plan, row, party);
  }
  endsInOrder(plan, row, party);
  if (sponsor !== null) fundSponsor(plan, row, party, sponsor, row.recordId !== null);
  if (kind === 'company' || kind === 'client') otherNames(plan, row, party);
  if (kind === 'company') onTheMap(row, party);
}

/** How many cities of one name are written out. */
const MOST_NAMED = 6;

/** Says of a head office the row gives why the map cannot show it, and what would put it there. */
function onTheMap(row: DraftRow, company: Party): void {
  const given = ['headOfficeCity', 'headOfficeCountry'].some(
    (f) => (row.values[f] ?? null) !== null,
  );
  const city = factNow(company, 'headOfficeCity');
  const country = factNow(company, 'headOfficeCountry');
  if (!given || city === null) return;
  const say = (message: string): void => {
    finding(row, 'note', 'not_on_the_map', message, 'headOfficeCity');
  };
  if (country === null) {
    say('A city stands on the map only with its country. Give the country of the head office too.');
    return;
  }
  const place = placeOf(city, country);
  if (place.is === 'unknown')
    say(
      `"${city}" is not on the list of cities the map is drawn from, so the company stands under "Not on the map". Check how it is spelled.`,
    );
  if (place.is !== 'several') return;
  const named = place.names.slice(0, MOST_NAMED);
  const which =
    named.length < place.names.length || named.length === 1
      ? `with its region, such as ${named[0] ?? ''}`
      : `which one: ${named.slice(0, -1).join('; ')} or ${named.at(-1) ?? ''}`;
  say(
    `More than one city of the country is called "${city}", so the company stands under "Not on the map". Write ${which}.`,
  );
}

/** What a fund takes is a share, held against what funds usually take. */
function charges(plan: Plan, row: DraftRow): void {
  for (const field of CHARGES)
    plan.charge(row, field, plan.input.unusualTerms[field], "the fund's documents");
}

/** What ends, by the field that says when. */
const ENDS = { investmentPeriodEnd: 'investment period', termEnd: 'term' } as const;

/**
 * The day a vehicle or a fund stops investing and the day it ends, held against each other and
 * against its beginning. Each may be in this row, in another row of the file or on record.
 */
function endsInOrder(plan: Plan, row: DraftRow, party: Party): void {
  const given = (['investmentPeriodEnd', 'termEnd'] as const).filter(
    (field) => (row.values[field] ?? null) !== null,
  );
  const investing = factNow(party, 'investmentPeriodEnd');
  const term = factNow(party, 'termEnd');
  if (given.length > 0 && investing !== null && term !== null && term < investing) {
    finding(
      row,
      'error',
      'ends_out_of_order',
      `The term ends ${fmtDate(term)}, before the investment period does (${fmtDate(investing)}). Correct one of the two.`,
      given.at(-1),
    );
    return;
  }
  const close = factNow(party, 'finalCloseDate');
  const vintage = factNow(party, 'vintage');
  for (const field of given) {
    const end = row.values[field] ?? '';
    const says = `The ${ENDS[field]} ends ${fmtDate(end)}, before`;
    if (close !== null && end < close)
      finding(
        row,
        'warning',
        'ends_before_start',
        `${says} the final close (${fmtDate(close)}). Check the two dates.`,
        field,
      );
    else if (vintage !== null && end.slice(0, 4) < vintage)
      finding(
        row,
        'warning',
        'ends_before_start',
        `${says} the vintage year ${vintage}. Check the two.`,
        field,
      );
  }
}

/** A fund that invests again what came back passes the whole of it, and none does so twice over. */
const MOST_INVESTED = 2;

/** How much of a fund is invested is true of a day: without one nobody can tell how old it is. */
function investedOnADay(plan: Plan, row: DraftRow, fund: Party): void {
  plan.share(row, 'investedShare', MOST_INVESTED);
  plan.notYet(row, 'investedAsOf');
  if ((row.values.investedShare ?? null) === null) return;
  if (factNow(fund, 'investedAsOf', row) !== null) return;
  const message =
    'No day is given for the share invested, so nobody can tell how old it is. Give it in "Invested as of".';
  finding(row, 'warning', 'no_day_of_share', message, 'investedAsOf');
}

/** The record a form changes, under its new name when the form gives one. Its old name is kept as another name. */
function renamed(plan: Plan, row: DraftRow, kind: PartyKind): Party | null {
  const party = plan.parties.find(row.recordId ?? '');
  if (party?.kind !== kind) return null;
  plan.parties.implied(row, party);
  const name = row.values[kind] ?? null;
  if (name === null || name === party.name) return party;
  const other = plan.parties.exact(kind, name).find((p) => p !== party);
  if (other !== undefined) {
    finding(
      row,
      'error',
      'name_taken',
      plan.parties.mayName(other)
        ? `${other.name} already goes by the name "${name}".`
        : `The name "${name}" cannot be used here. Choose another.`,
      kind,
    );
    return party;
  }
  const before = party.name;
  plan.fact(row, party, kind);
  if (normalizeName(before) !== normalizeName(name))
    row.writes.push({ what: 'alias', party, name: before });
  return party;
}

/**
 * The names a company or a client goes by beside its own, on its form or in a row of a file: each
 * one not kept yet is kept, and is that record's in the rest of the file. None is taken away.
 */
function otherNames(plan: Plan, row: DraftRow, known: Party): void {
  const listed = (row.values.alsoKnownAs ?? '').split(';').map((part) => part.trim());
  if (row.recordId !== null && row.given.has('alsoKnownAs')) {
    const said = new Set(listed.map(normalizeName));
    const left = plan.input.record.otherNames
      .filter(({ party, name }) => party === known && !said.has(normalizeName(name)))
      .map(({ name }) => `"${name}"`);
    if (left.length > 0)
      finding(
        row,
        'note',
        'names_kept',
        `${known.name} is still found by ${joinList(left)}: a name it goes by is not taken away.`,
        'alsoKnownAs',
      );
  }
  for (const name of listed) {
    if (normalizeName(name) === '') continue;
    const owners = plan.parties.exact(known.kind, name);
    if (owners.includes(known)) continue;
    const other = owners[0];
    if (other !== undefined) {
      const mayName = plan.parties.mayName(other);
      if (mayName) mention(row, other);
      finding(
        row,
        'error',
        'name_taken',
        mayName
          ? `"${name}" is the name of ${other.name}, so it cannot be another name of ${known.name}.`
          : `The name "${name}" cannot be used here. Leave it out.`,
        'alsoKnownAs',
      );
      continue;
    }
    row.writes.push({ what: 'alias', party: known, name });
    plan.parties.alsoCalled(row, known, name);
    if (known.onRecord)
      row.changes.push({ label: 'Also known as', field: 'alsoKnownAs', before: null, after: name });
  }
}

/**
 * The sponsor of a fund. A file may name it where nobody had; it never moves a fund from one
 * sponsor to another, which is done in the fund's own form. The positions and the deals that took
 * their sponsor from the fund follow it.
 */
export function fundSponsor(
  plan: Plan,
  row: DraftRow,
  fund: Party,
  sponsor: Party,
  mayMove: boolean,
): boolean {
  const named = plan.sponsorOf(fund);
  const inAnotherRow = (other: Party): false => {
    mention(row, other);
    finding(
      row,
      'error',
      'fund_of_another',
      `${fund.name} is a fund of ${other.name} in another row of the file, and of ${sponsor.name} here. Correct one of the two.`,
      'sponsor',
    );
    return false;
  };
  if (!fund.onRecord) {
    fund.sponsor ??= sponsor;
    plan.fact(row, fund, 'sponsor', { after: fund.sponsor.name, points: fund.sponsor, firm: true });
    return fund.sponsor === sponsor || inAnotherRow(fund.sponsor);
  }
  const held = fund.sponsor;
  if (held === null || held === sponsor) return true;
  mention(row, held);
  if (!mayMove && held !== plan.parties.sponsorNotStated()) {
    finding(
      row,
      'error',
      'fund_of_another',
      `${fund.name} is on record as a fund of ${held.name}, not ${sponsor.name}. If the record is wrong, change it in the fund's own form first.`,
      'sponsor',
    );
    return false;
  }
  if (named !== null && named !== held && named !== sponsor) return inAnotherRow(named);
  plan.fact(row, fund, 'sponsor', { after: sponsor.name, points: sponsor });
  for (const through of [...plan.input.record.positions, ...plan.input.record.deals])
    if (through.fund === fund && through.sponsor === held)
      plan.fact(row, through, 'sponsor', { after: sponsor.name, points: sponsor });
  return true;
}

function linkClientCommitment(plan: Plan, row: DraftRow): void {
  const client = plan.party(row, 'client');
  const vehicle = plan.party(row, 'vehicle');
  if (client === null || vehicle === null) return;
  const all = plan.input.record.clientCommitments;
  const found =
    row.recordId === null
      ? all.find((c) => c.client === client && c.vehicle === vehicle)
      : all.find((c) => c.id === row.recordId);
  if (found !== undefined && (found.client !== client || found.vehicle !== vehicle)) {
    finding(
      row,
      'error',
      'other_record',
      `This is what ${found.client.name} committed to ${found.vehicle.name}. Add another client's or another vehicle's as a new one.`,
      found.client === client ? 'vehicle' : 'client',
    );
    return;
  }
  const commitment = found ?? made(plan, row, client, vehicle);
  row.subject = commitment;
  for (const field of ['committed', 'commitmentDate', 'closingNumber', 'ownership'])
    if (plan.speaks(row, field) && ((row.values[field] ?? null) !== null || field === 'ownership'))
      plan.fact(row, commitment, field, { firm: true });
  plan.share(row, 'ownership');
  plan.countsOnce(row, commitment, null, ['committed']);
  if (!commitment.onRecord && (row.values.commitmentDate ?? null) === null)
    finding(
      row,
      'error',
      'missing',
      'Commitment date is missing. Give it here, or once for the whole sheet.',
      'commitmentDate',
    );
}

/** One client commits to one vehicle once: a second row of the file about the pair is about the same one. */
function made(plan: Plan, row: DraftRow, client: Party, vehicle: Party): ClientCommitment {
  const key = `${client.id}|${vehicle.id}`;
  const before = plan.newPairs.get(key);
  if (before?.kind === 'client_commitment') {
    row.opens.add(before);
    return before;
  }
  const commitment = opened<ClientCommitment>(row, { kind: 'client_commitment', client, vehicle });
  plan.newPairs.set(key, commitment);
  return commitment;
}

function linkFundHolding(plan: Plan, row: DraftRow): void {
  plan.notYet(row, 'asOf');
  plan.share(row, 'ownership');
  const fund = plan.party(row, 'fund');
  const company = plan.party(row, 'company');
  const sponsor = plan.party(row, 'sponsor');
  if (company !== null) facts(plan, row, company, ['sector', 'geography']);
  if (fund !== null && sponsor !== null) fundSponsor(plan, row, fund, sponsor, false);
  if (fund === null || company === null) return;
  const all = plan.input.record.fundHoldings;
  const own = row.recordId === null ? undefined : all.find((h) => h.id === row.recordId);
  if (own !== undefined && (own.fund !== fund || own.company !== company)) {
    finding(
      row,
      'error',
      'other_record',
      `This is what ${own.fund.name} holds of ${own.company.name}. Add another company or another fund as a new one.`,
      own.company === company ? 'fund' : 'company',
    );
    return;
  }
  const key = `${fund.id}|${company.id}`;
  const found = all.find((h) => h.fund === fund && h.company === company) ?? plan.newPairs.get(key);
  if (found?.kind === 'fund_holding') {
    if (!found.onRecord) row.opens.add(found);
    row.subject = found;
    return;
  }
  const holding = opened<FundHolding>(row, { kind: 'fund_holding', fund, company, dated: [] });
  plan.newPairs.set(key, holding);
  row.subject = holding;
}

/** A person is known by their email address, whatever their name is written as. */
function linkContact(plan: Plan, row: DraftRow): void {
  const sponsor = plan.party(row, 'sponsor');
  const email = row.values.email ?? null;
  if (sponsor === null || email === null) return;
  const all = plan.input.record.contacts;
  const byEmail =
    all.find((c) => c.facts.email === email) ?? all.find((c) => c.otherEmails.includes(email));
  const found = row.recordId === null ? byEmail : all.find((c) => c.id === row.recordId);
  /** Who has the address, as far as the reader may know. */
  const taken = (code: string, by: Contact, message: string): void => {
    const mayName = plan.parties.mayName(by.sponsor);
    if (mayName) mention(row, by.sponsor);
    const said = mayName ? message : 'This email address cannot be used here.';
    finding(row, 'error', code, said, 'email');
  };
  if (byEmail !== undefined && found !== byEmail)
    return taken('email_taken', byEmail, 'Another contact on record has this email address.');
  if (found !== undefined && found.sponsor !== sponsor)
    return taken(
      'contact_of_another',
      found,
      `The person with this email address is on record at ${found.sponsor.name}. A person who moves is added with a new address.`,
    );
  const again = plan.newPairs.get(email);
  if (again?.kind === 'contact' && again.sponsor !== sponsor) {
    mention(row, again.sponsor);
    finding(
      row,
      'error',
      'email_taken',
      `Another row of the file has this email address at ${again.sponsor.name}. Correct one of the two.`,
      'email',
    );
    return;
  }
  const contact =
    found ??
    (again?.kind === 'contact'
      ? again
      : opened<Contact>(row, { kind: 'contact', sponsor, otherEmails: [] }));
  if (!contact.onRecord) {
    row.opens.add(contact);
    plan.newPairs.set(email, contact);
  }
  row.subject = contact;
  // A file with another address of theirs is about them and leaves the main one: their form changes it.
  const isAnother = row.recordId === null && contact.otherEmails.includes(email);
  facts(plan, row, contact, ['fullName', ...(isAnother ? [] : ['email']), 'title']);
}

/**
 * A restricted name is known by the name itself, once on the register: one that is restricted again
 * gets other days and another reason, and its history keeps the ones before.
 */
function linkRestrictedName(plan: Plan, row: DraftRow): void {
  const name = row.values.name ?? null;
  if (name === null) return;
  const key = normalizeName(name);
  const all = plan.input.record.restrictedNames;
  const byName = all.find((held) => normalizeName(held.facts.name ?? '') === key);
  const found = row.recordId === null ? byName : all.find((held) => held.id === row.recordId);
  if (byName !== undefined && found !== byName)
    return finding(
      row,
      'error',
      'name_taken',
      `"${name}" is on the register already. Change that entry.`,
      'name',
    );
  const again = plan.newPairs.get(`restricted|${key}`);
  const held =
    found ??
    (again?.kind === 'restricted_name'
      ? again
      : opened<RestrictedName>(row, { kind: 'restricted_name' }));
  if (!held.onRecord) {
    row.opens.add(held);
    plan.newPairs.set(`restricted|${key}`, held);
  }
  row.subject = held;
  // A file that writes a name in another way means the entry it finds, and does not rename it.
  const isRenamed = row.recordId !== null || !held.onRecord;
  facts(plan, row, held, [...(isRenamed ? ['name'] : []), 'reason', 'startsOn', 'endsOn']);
  // Whoever does not read the register is not told what stands on it, nor that a name does: only
  // the two days of the row are held against each other. The others are once its approver reads it.
  const isRead = !plan.input.sees.closedKinds.has('restricted_name');
  const day = (field: 'startsOn' | 'endsOn'): string | null =>
    isRead ? factNow(held, field) : (row.values[field] ?? null);
  const [starts, ends] = [day('startsOn'), day('endsOn')];
  if (starts !== null && ends !== null && ends < starts)
    finding(
      row,
      'error',
      'days_in_order',
      'It ends before it begins. Correct one of the days.',
      'endsOn',
    );
}

/** A deal is known by its name and its sponsor. A file adds what it knows of one, and never moves it. */
function linkDeal(plan: Plan, row: DraftRow): void {
  plan.notYet(row, 'receivedDate');
  const sponsor = plan.party(row, 'sponsor');
  const fund = plan.party(row, 'fund');
  const name = row.values.name ?? null;
  if (sponsor === null || name === null || ((row.values.fund ?? null) !== null && fund === null))
    return;
  if (fund !== null && !fundSponsor(plan, row, fund, sponsor, false)) return;
  const key = `${sponsor.id}|${normalizeName(name)}`;
  const all = plan.input.record.deals;
  const byName = all.filter(
    (d) => d.sponsor === sponsor && normalizeName(d.facts.name ?? '') === normalizeName(name),
  );
  if (row.recordId === null && byName.length > 1) {
    mention(row, ...byName);
    finding(
      row,
      'error',
      'several_deals',
      `${byName.length} deals of ${sponsor.name} are called "${name}". Change the one you mean in the pipeline.`,
      'name',
    );
    return;
  }
  const found = row.recordId === null ? byName[0] : all.find((d) => d.id === row.recordId);
  if (found !== undefined && found.sponsor !== sponsor) {
    finding(
      row,
      'error',
      'other_record',
      `This deal is on record with ${found.sponsor.name}. Add a deal of another sponsor as a new one.`,
      'sponsor',
    );
    return;
  }
  const again = plan.newPairs.get(key);
  const deal =
    found ??
    (again?.kind === 'deal'
      ? again
      : opened<Deal>(row, {
          kind: 'deal',
          sponsor,
          fund,
          previousFund: null,
          ended: null,
        }));
  if (!deal.onRecord) {
    row.opens.add(deal);
    plan.newPairs.set(key, deal);
  }
  row.subject = deal;
  facts(plan, row, deal, [
    'name',
    'company',
    'dealType',
    'sector',
    'geography',
    'receivedDate',
    'targetCommitment',
    'source',
    ...DEAL_FACTS,
  ]);
  if (fund !== null || (deal.onRecord && plan.speaks(row, 'fund')))
    plan.fact(row, deal, 'fund', { after: fund?.name ?? null, points: fund });
  offeredShares(plan, row);
  leadOf(plan, row, deal);
  fundBefore(plan, row, deal, sponsor, fund);
  standingOf(plan, row, deal);
  if (!deal.onRecord) {
    if ((row.values.receivedDate ?? null) === null)
      finding(
        row,
        'error',
        'missing',
        'Date received is missing. Give it here, or once for the whole sheet.',
        'receivedDate',
      );
    if ((row.values.dealType ?? null) === null)
      finding(
        row,
        'warning',
        'deal_type_assumed',
        'No deal type is given: it is opened as a co-investment.',
        'dealType',
      );
  }
}

/** The fund of the same manager before the one a deal is for. */
function fundBefore(
  plan: Plan,
  row: DraftRow,
  deal: Deal,
  sponsor: Party,
  fund: Party | null,
): void {
  if (!plan.speaks(row, 'previousFund')) return;
  const before = plan.party(row, 'fund', 'previousFund', deal.previousFund);
  // A name that is a question is asked first.
  if (before === null && (row.values.previousFund ?? null) !== null) return;
  if (before !== null && before === (fund ?? deal.fund)) {
    const message = 'The fund before it is the fund the deal is for. Give the one before that.';
    finding(row, 'error', 'same_fund', message, 'previousFund');
    return;
  }
  if (before !== null && !fundSponsor(plan, row, before, sponsor, false)) return;
  plan.fact(row, deal, 'previousFund', { after: before?.name ?? null, points: before });
}
