import { randomUUID } from 'node:crypto';
import type { BookNameChoice } from '@pb/contracts';
import { compareText } from '../common/order.js';
import { entityName, finding, holderName, mention } from './model.js';
import type { Commitment, DraftRow, Holder, Party, Position, Text } from './model.js';
import { listNames, newParty, showLink } from './links.js';
import type { PartyLinks } from './links.js';
import type { OnRecord, ReaderSees } from './record.js';

/*
 * Which investment or fund account a row is about. An investment is found by its number, else by
 * its company and vehicle; a fund account by fund, vehicle and client. Where a row leaves the
 * vehicle or the client out it is found only when there is one it can be: everything else is said
 * back to the person with what there is to choose from. What the reader may not see is never
 * counted among the choices.
 */

const numberKey = (number: string): string => number.trim().toUpperCase();
/** A number the book gave because nobody had one ('INV-0042'): the team's own replaces it. */
const isGiven = (number: Text): boolean => number !== null && /^INV-\d+$/.test(number);
/** The number an investment goes by, or the position that carries a commitment. */
const numberOf = (holder: Holder): Text =>
  (holder.kind === 'commitment' ? holder.position?.number : holder.number) ?? null;
/** Names to choose from, in one order whichever came on record first. */
const inOrder = (names: string[]): string => listNames(names.sort(compareText));

function push<T>(map: Map<string, T[]>, key: string, item: T): void {
  const list = map.get(key);
  if (list === undefined) map.set(key, [item]);
  else list.push(item);
}

export interface PositionNamed {
  number: Text;
  company: Party | null;
  vehicle: Party | null;
  /** The date the row speaks of: an investment that had ended by then is not meant while another runs. */
  at: Text;
}

/** Whether a row may open what is not there: 'first' only where the vehicle has no commitment to the fund at all. */
export type MayOpen = boolean | 'first';

export class PositionLinks {
  private readonly byNumber = new Map<string, Position>();
  private readonly byPair = new Map<string, Position[]>();
  private readonly byCompany = new Map<string, Position[]>();
  private readonly byFund = new Map<string, Commitment[]>();
  private readonly byThrough = new Map<string, Position[]>();
  /** The figures read by their names because nobody has their number on record, by what they are of. */
  private readonly byNames = new Map<Holder, { row: DraftRow; number: string }[]>();

  constructor(
    record: OnRecord,
    private readonly sees: ReaderSees,
    private readonly parties: PartyLinks,
    /** Every investment number the file's rows give. */
    private readonly numbersInFile: ReadonlySet<string>,
  ) {
    for (const position of record.positions) this.keep(position);
    for (const commitment of record.commitments) push(this.byFund, commitment.fund.id, commitment);
  }

  static numberKey = numberKey;

  private keep(position: Position): void {
    if (position.number !== null) this.byNumber.set(numberKey(position.number), position);
    push(this.byPair, `${position.company.id}|${position.vehicle.id}`, position);
    push(this.byCompany, position.company.id, position);
    if (position.fund !== null && position.commitment === null)
      push(this.byThrough, position.fund.id, position);
  }

  /** Whether the reader may know of a position: it is on their screens only with its sponsor (SEC-5.3). */
  private readonly named = (position: Position): boolean =>
    !position.onRecord ||
    (this.sees.investments.has(position.id) &&
      (position.sponsor === null || this.parties.mayName(position.sponsor)));

  private readonly namedAccount = ({ fund, position }: Commitment): boolean =>
    (position === null || this.named(position)) && this.parties.mayName(fund);

  /** Every position that holds a company, as far as the reader may know of them. */
  holding(company: Party): readonly Position[] {
    return (this.byCompany.get(company.id) ?? []).filter(this.named);
  }

  /** The investment that goes by this number, whatever its case. */
  numbered(number: string): Position | null {
    return this.byNumber.get(numberKey(number)) ?? null;
  }

  /** What the reader may know of the positions one company has in one vehicle. */
  heldIn(company: Party, vehicle: Party): readonly Position[] {
    return this.pair(company, vehicle).filter(this.named);
  }

  /** What a vehicle, or a client through it, committed to a fund. */
  accounts(fund: Party, vehicle: Party): readonly Commitment[] {
    return (this.byFund.get(fund.id) ?? []).filter((c) => c.vehicle === vehicle);
  }

  /** The accounts on record that only a client named, or not named, tells from this one. */
  beside({ fund, vehicle, client }: Commitment): readonly Commitment[] {
    return this.accounts(fund, vehicle).filter(
      (c) => c.onRecord && (c.client === null) !== (client === null) && this.namedAccount(c),
    );
  }

  /** The vehicles with a commitment to a fund, as far as the reader may know of them. */
  vehiclesOf(fund: Party): readonly Party[] {
    return (this.byFund.get(fund.id) ?? []).filter(this.namedAccount).map((c) => c.vehicle);
  }

  /** Whether anything is committed to the fund, by this vehicle when one is named. */
  hasAccount(fund: Party, vehicle: Party | null): boolean {
    return vehicle === null ? this.byFund.has(fund.id) : this.accounts(fund, vehicle).length > 0;
  }

  /** The investments in companies made through a fund, as far as the reader may know of them. */
  through(fund: Party): readonly Position[] {
    return (this.byThrough.get(fund.id) ?? []).filter(this.named);
  }

  /**
   * The position that carries the value of a pooled commitment (docs/03 section 2): the one on
   * record, else one that is opened with it. A client's own commitment carries none.
   */
  positionFor(commitment: Commitment): Position | null {
    if (commitment.client !== null) return null;
    commitment.position ??= {
      kind: 'investment',
      id: randomUUID(),
      onRecord: false,
      number: null,
      vehicle: commitment.vehicle,
      company: { ...newParty('company', commitment.fund.name), standsForFund: true },
      fund: commitment.fund,
      sponsor: commitment.fund.sponsor,
      commitment,
      facts: {},
      said: new Map(),
    };
    return commitment.position;
  }

  /** Another number of an investment, for the rows that follow; said to be another's when it is. */
  giveNumber(row: DraftRow, position: Position, number: string): boolean {
    const held = this.numbered(number);
    if (held === null) this.byNumber.set(numberKey(number), position);
    if (held === null || held === position) return true;
    this.numberTaken(row, held, number, holderName(PositionLinks.holderOf(position)));
    return false;
  }

  /**
   * Whether the names of a figure say which investment or account it is of, although nobody has its
   * number on record. They do while that one has no number of the team's own: a ledger often
   * carries numbers that the list of holdings left out. One the book would give is a slip.
   */
  private saysByName(row: DraftRow, number: string, holder: Holder): boolean {
    const own = numberOf(holder);
    if ((own !== null && !isGiven(own)) || isGiven(numberKey(number))) return false;
    const rows = this.byNames.get(holder) ?? [];
    rows.push({ row, number });
    this.byNames.set(holder, rows);
    return true;
  }

  /** The fund account a figure names beside a number nobody has on record; null when it goes by another. */
  accountUnder(row: DraftRow, number: string, account: Holder): Holder | null {
    if (this.saysByName(row, number, account)) return account;
    this.otherNumber(row, number, holderName(account), [account]);
    return null;
  }

  private otherNumber(row: DraftRow, number: string, what: string, known: readonly Holder[]): void {
    mention(row, ...known);
    const numbers = known.map(numberOf).filter((n) => n !== null);
    finding(
      row,
      'error',
      'no_investment',
      numbers.length === 0
        ? `Investment number ${number} is not on record. Leave it out: the names say what this is of.`
        : `Investment number ${number} is not on record. ${what} is ${listNames(numbers)}: use that number, or leave it out.`,
      'investmentNumber',
    );
  }

  /**
   * What is said of those numbers once every row is linked. Two of them may well be two
   * investments, or two clients of one commitment, whichever row comes first.
   */
  settleNumbers(): void {
    for (const [holder, rows] of this.byNames) {
      const numbers = new Map(rows.map(({ number }) => [numberKey(number), number]));
      const [kept, two] =
        holder.kind === 'commitment'
          ? [
              'The number is not kept: a commitment goes by its names.',
              'If they are the commitments of two clients, name the client on each row; if they are one, leave the numbers out.',
            ]
          : [
              'To keep the number, give it in the form of that investment.',
              'If they are two investments, add each as a holding with its number first; if they are one, leave the numbers out.',
            ];
      for (const { row, number } of rows) {
        const others = [...numbers].filter(([key]) => key !== numberKey(number)).map(([, n]) => n);
        const unknown = `Investment number ${number} is not on record`;
        const [severity, code, message] =
          others.length === 0
            ? ([
                'note',
                'number_not_on_record',
                `${unknown}: this is read as ${holderName(holder)}, by the names. ${kept}`,
              ] as const)
            : ([
                'error',
                'no_investment',
                `${unknown}, and the file gives ${holderName(holder)} the number ${inOrder(others)} too. ${two}`,
              ] as const);
        finding(row, severity, code, message, 'investmentNumber');
      }
    }
  }

  private numberTaken(row: DraftRow, held: Position, number: string, not: string): void {
    const mayName = this.named(held);
    if (mayName) mention(row, held);
    finding(
      row,
      'error',
      'number_of_another',
      mayName
        ? `Investment number ${number} is ${entityName(PositionLinks.holderOf(held))}, not ${not}. Correct the number or the name.`
        : `Investment number ${number} cannot be used here. Check it, or leave it out.`,
      'investmentNumber',
    );
  }

  /** The numbers of the positions one company has in one vehicle; what a second one is told apart by. */
  pair(company: Party, vehicle: Party): readonly Position[] {
    return this.byPair.get(`${company.id}|${vehicle.id}`) ?? [];
  }

  openPosition(row: DraftRow, company: Party, vehicle: Party, number: Text): Position {
    const position: Position = {
      kind: 'investment',
      id: randomUUID(),
      onRecord: false,
      number,
      vehicle,
      company,
      fund: null,
      sponsor: null,
      commitment: null,
      facts: { investmentNumber: number },
      said: new Map(),
    };
    this.keep(position);
    row.opens.add(position);
    return position;
  }

  /** The investment a row names, one it opens when it may, or null with the reason on the row. */
  position(row: DraftRow, named: PositionNamed, mayOpen: boolean): Position | null {
    const { company } = named;
    if (named.number !== null) return this.byItsNumber(row, named, named.number, mayOpen);
    if (company === null) return null;
    let vehicle = named.vehicle;
    if (vehicle === null) {
      vehicle = this.onlyVehicle(row, company, this.holding(company), mayOpen);
      if (vehicle === null) return null;
    }
    const all = this.pair(company, vehicle);
    const running = all.filter((p) => !this.endedBefore(p, named.at));
    const held = running.length > 0 ? running : all;
    const only = held.length === 1 ? held[0] : undefined;
    if (only !== undefined) return this.use(row, only, mayOpen);
    if (held.length > 1) return this.oneOfSeveral(row, company, vehicle, held, mayOpen);
    return mayOpen
      ? this.openPosition(row, company, vehicle, null)
      : this.notHeld(row, company, vehicle);
  }

  /**
   * The investments in a company that still run on a day, in one vehicle or in every one, as far
   * as the reader may know of them; every one of them when all had ended.
   */
  running(company: Party, vehicle: Party | null, at: Text): readonly Position[] {
    const held = vehicle === null ? this.holding(company) : this.heldIn(company, vehicle);
    const still = held.filter((p) => !this.endedBefore(p, at));
    return still.length > 0 ? still : held;
  }

  /**
   * Links a row to every one of these investments in a company, for what the company says of
   * itself. The one vehicle there is gets named on the row; several are each shown on it.
   */
  useEvery(
    row: DraftRow,
    company: Party,
    vehicle: Party | null,
    held: readonly Position[],
  ): readonly Position[] {
    if (held.length === 0) {
      if (vehicle === null) this.onlyVehicle(row, company, held, false);
      else this.notHeld(row, company, vehicle);
      return held;
    }
    const vehicles = [...new Set(held.map((p) => p.vehicle))];
    if (vehicle === null && vehicles.length === 1) this.onlyVehicle(row, company, held, false);
    for (const position of held) {
      if (vehicles.length > 1) this.parties.implied(row, position.vehicle);
      this.use(row, position, false);
    }
    if (vehicles.length > 1)
      finding(
        row,
        'note',
        'every_holder',
        `This is about the company, so it is recorded for each vehicle that holds it: ${listNames(vehicles.map((v) => v.name))}.`,
      );
    return held;
  }

  /** The only one of them the reader knows of, by its number from here on; else the number is asked for. */
  private oneOfSeveral(
    row: DraftRow,
    company: Party,
    vehicle: Party,
    held: readonly Position[],
    mayOpen: boolean,
  ): Position | null {
    const named = this.toChooseFrom(held);
    const only = named.length === 1 ? named[0] : undefined;
    if (only !== undefined && only.number !== null) {
      row.values.investmentNumber = only.number;
      return this.use(row, only, mayOpen);
    }
    mention(row, ...named);
    finding(
      row,
      'error',
      'several_investments',
      `${company.name} is held more than once in ${vehicle.name}: ${listNames(named.map((p) => p.number ?? 'one without a number'))}. Give the investment number.`,
      'investmentNumber',
    );
    return null;
  }

  /**
   * What a question about these offers: the ones the reader may know of. With none of them the
   * question itself would give them away, so it names them all and the row is not the reader's.
   */
  private toChooseFrom(held: readonly Position[]): readonly Position[] {
    const named = held.filter(this.named);
    return named.length > 0 ? named : held;
  }

  private endedBefore(position: Position, at: Text): boolean {
    const exit = position.facts.exitDate ?? null;
    return exit !== null && at !== null && exit < at;
  }

  /** One an earlier row opens: a row that could open it itself does so when the other is not taken in. */
  private use(row: DraftRow, position: Position, mayOpen: boolean): Position {
    if (position.onRecord) showLink(row, 'investment', position.number ?? '', position);
    else (mayOpen ? row.opens : row.needs).add(position);
    return position;
  }

  private notHeld(row: DraftRow, company: Party, vehicle: Party): null {
    finding(
      row,
      'error',
      'no_investment',
      `${company.name} is not on record as an investment of ${vehicle.name}. Add it as a holding first, or put the holding in the same file.`,
      Object.hasOwn(row.values, 'company') ? 'company' : null,
    );
    return null;
  }

  /** The one vehicle that holds a company, named on the row so everyone reads it the same way. */
  private onlyVehicle(
    row: DraftRow,
    company: Party,
    held: readonly Position[],
    mayOpen: boolean,
  ): Party | null {
    const vehicles = [...new Set(held.map((p) => p.vehicle))];
    const only = vehicles.length === 1 ? vehicles[0] : undefined;
    if (only !== undefined) return this.impliedVehicle(row, only, company.name);
    if (vehicles.length > 1) this.whichVehicle(row, company.name, held);
    else if (!mayOpen)
      finding(
        row,
        'error',
        'no_investment',
        `No investment in ${company.name} is on record. Add it as a holding first, or put the holding in the same file.`,
        Object.hasOwn(row.values, 'company') ? 'company' : null,
      );
    return null;
  }

  private impliedVehicle(row: DraftRow, vehicle: Party, held: string): Party {
    this.parties.implied(row, vehicle);
    // Named from here on: whoever approves the row reads the vehicle it was compared with.
    row.values.vehicle = vehicle.name;
    finding(
      row,
      'note',
      'vehicle_found',
      `No vehicle is given: read as ${vehicle.name}, the only one that holds ${held}.`,
      'vehicle',
    );
    return vehicle;
  }

  private whichVehicle(row: DraftRow, name: string, held: readonly Holder[]): void {
    mention(row, ...held);
    const vehicles = new Set(held.map(({ vehicle }) => vehicle.name));
    row.links.push({
      party: 'vehicle',
      name: '',
      state: 'missing',
      recordId: null,
      recordName: null,
      candidates: [],
    });
    finding(
      row,
      'error',
      'which_vehicle',
      `${name} is held by ${inOrder([...vehicles])}. Say which vehicle this is for.`,
      'vehicle',
    );
  }

  private byItsNumber(
    row: DraftRow,
    { company, vehicle, at }: PositionNamed,
    number: string,
    mayOpen: boolean,
  ): Position | null {
    const found = this.byNumber.get(numberKey(number));
    if (found !== undefined) {
      const { company: ofCompany, vehicle: ofVehicle } = found;
      // A row may name the fund it is held through and no company.
      const fund = found.commitment?.fund ?? found.fund;
      const sameCompany =
        company === null || company === ofCompany || (fund !== null && company === fund);
      if (sameCompany && (vehicle === null || vehicle === ofVehicle))
        return this.use(row, found, mayOpen);
      this.numberTaken(
        row,
        found,
        number,
        [company?.name, vehicle?.name].filter((name) => name !== undefined).join(' in '),
      );
      return null;
    }
    if (company !== null && !mayOpen) {
      const held = this.running(company, vehicle, at);
      const only = held.length === 1 ? held[0] : undefined;
      if (only !== undefined && this.saysByName(row, number, PositionLinks.holderOf(only))) {
        if (vehicle === null) this.impliedVehicle(row, only.vehicle, company.name);
        return this.use(row, only, false);
      }
    }
    if (company === null || vehicle === null) {
      if (company !== null && !mayOpen) {
        finding(
          row,
          'error',
          'no_investment',
          `Investment number ${number} is not on record. Correct it, or name the company and the vehicle instead.`,
          'investmentNumber',
        );
        return null;
      }
      if (company === null)
        finding(
          row,
          'error',
          'no_investment',
          `Investment number ${number} is not on record. Correct it, or add the investment as a holding first.`,
          'investmentNumber',
        );
      return null;
    }
    const held = this.pair(company, vehicle);
    if (mayOpen) return this.numberIsNew(row, { company, vehicle, held, number });
    const known = held.filter(this.named);
    if (known.length > 0)
      this.otherNumber(row, number, `${company.name} in ${vehicle.name}`, known);
    else
      finding(
        row,
        'error',
        'no_investment',
        `Investment number ${number} is not on record, and ${company.name} is not held by ${vehicle.name}. Add it as a holding first, or put the holding in the same file.`,
        'investmentNumber',
      );
    return null;
  }

  /**
   * A number nobody has used, for a company the vehicle may already hold. The team's own number
   * takes the place of one the book gave, or of none; a second number in one file is a second
   * investment; anything else is asked, also a number like the book's own, which the team may
   * have given both.
   */
  private numberIsNew(
    row: DraftRow,
    is: { company: Party; vehicle: Party; held: readonly Position[]; number: string },
  ): Position | null {
    const { company, vehicle, held, number } = is;
    const open = (): Position => this.openPosition(row, company, vehicle, number);
    const free = held.filter(
      (p) => p.number === null || !this.numbersInFile.has(numberKey(p.number)),
    );
    if (free.length === 0) return open();
    const answer: BookNameChoice | undefined = this.parties.choice('investment', number);
    if (answer?.recordId === null) return open();
    const only = held.length === 1 ? free[0] : undefined;
    const chosen =
      answer !== undefined
        ? free.find((p) => p.id === answer.recordId)
        : only !== undefined &&
            (only.number === null || (isGiven(only.number) && !isGiven(numberKey(number))))
          ? only
          : undefined;
    if (chosen !== undefined) {
      this.byNumber.set(numberKey(number), chosen);
      if (!chosen.onRecord) chosen.facts.investmentNumber = chosen.number = number;
      return this.use(row, chosen, true);
    }
    const offered = this.toChooseFrom(free);
    mention(row, ...offered);
    row.links.push({
      party: 'investment',
      name: number,
      state: 'near',
      recordId: null,
      recordName: null,
      candidates: offered.map((p) => ({
        id: p.id,
        name: `${p.number ?? ''} ${entityName(p)}`.trim(),
      })),
    });
    finding(
      row,
      'error',
      'near_number',
      `Investment number ${number} is not on record, and ${company.name} in ${vehicle.name} is there as ${listNames(offered.map((p) => p.number ?? ''))}. Say whether it is that investment or a second one.`,
      'investmentNumber',
    );
    return null;
  }

  /** The account of a vehicle, or of one client, in a fund; one it opens when it may, or null with the reason. */
  account(
    row: DraftRow,
    named: { fund: Party; vehicle: Party | null; client: Party | null },
    mayOpen: MayOpen,
  ): Commitment | null {
    const { fund, client } = named;
    const all = this.byFund.get(fund.id) ?? [];
    let vehicle = named.vehicle;
    if (vehicle === null) {
      const held = all.filter(
        (c) => this.namedAccount(c) && (client === null || c.client === client),
      );
      const vehicles = [...new Set(held.map((c) => c.vehicle))];
      const only = vehicles.length === 1 ? vehicles[0] : undefined;
      if (only === undefined) {
        if (vehicles.length > 1) this.whichVehicle(row, fund.name, held);
        else this.noAccount(row, fund.name);
        return null;
      }
      vehicle = this.impliedVehicle(row, only, fund.name);
    }
    const everyone = this.accounts(fund, vehicle);
    const exact = everyone.find((c) => c.client === client);
    if (exact !== undefined) return this.useAccount(row, exact, mayOpen !== false);
    if (mayOpen === true || (mayOpen === 'first' && everyone.length === 0))
      return this.openAccount(row, { fund, vehicle, client });
    const here = everyone.filter(this.namedAccount);
    if (client !== null) {
      this.noAccount(row, `${fund.name} for ${client.name} through ${vehicle.name}`);
      return null;
    }
    const only = here.length === 1 ? here[0] : undefined;
    if (only !== undefined) {
      finding(
        row,
        'note',
        'client_found',
        `The only commitment to ${fund.name} in ${vehicle.name} is ${only.client?.name ?? 'its own'}'s: read as that one.`,
        Object.hasOwn(row.values, 'client') ? 'client' : null,
      );
      return this.useAccount(row, only, false);
    }
    if (here.length > 1) {
      mention(row, ...here);
      finding(
        row,
        'error',
        'which_client',
        `${vehicle.name} holds ${fund.name} for ${inOrder(here.map((c) => c.client?.name ?? 'the vehicle itself'))}. Say which client this is for.`,
        Object.hasOwn(row.values, 'client') ? 'client' : null,
      );
    } else this.noAccount(row, `${fund.name} by ${vehicle.name}`);
    return null;
  }

  private noAccount(row: DraftRow, what: string): void {
    finding(
      row,
      'error',
      'no_commitment',
      `No commitment to ${what} is on record. Add it as a fund commitment first, or put it in the same file.`,
      Object.hasOwn(row.values, 'fund') ? 'fund' : null,
    );
  }

  private useAccount(row: DraftRow, commitment: Commitment, mayOpen: boolean): Commitment {
    if (commitment.onRecord) showLink(row, 'commitment', holderName(commitment), commitment);
    else (mayOpen ? row.opens : row.needs).add(commitment);
    return commitment;
  }

  private openAccount(
    row: DraftRow,
    named: { fund: Party; vehicle: Party; client: Party | null },
  ): Commitment {
    const commitment: Commitment = {
      kind: 'commitment',
      id: randomUUID(),
      onRecord: false,
      ...named,
      position: null,
      facts: {},
      said: new Map(),
    };
    push(this.byFund, named.fund.id, commitment);
    row.opens.add(commitment);
    return commitment;
  }

  /**
   * Where money and statements of an investment belong: a position that carries a fund
   * commitment's value has its flows and statements on the commitment (docs/03).
   */
  static holderOf(position: Position): Holder {
    return position.commitment ?? position;
  }
}
