import type { BookFinding, BookSheet } from '@pb/contracts';
import { normalizeName } from '@pb/validation';
import { POSITION_FIGURES, rowWords } from './model.js';
import type { DraftRow, Text } from './model.js';
import type { Plan } from './plan.js';
import { PositionLinks } from './positions.js';

/*
 * What the rows of a file prove of each other (decision 0041, D52). One empty cell under "Vehicle"
 * in a list of holdings holds up every payment and value of that investment, although each of them
 * names the vehicle. So it is read from them where they all name the same one, and the row says
 * from which. It stays a question where they name two, where the file or the record has the company
 * a second time, or where a row gives the number to another company: a wrong vehicle would put
 * every one of those figures in the wrong place.
 */

/** The kinds that stand for what a vehicle holds, so that one of them names its vehicle for all. */
const NAMES_IT: ReadonlySet<string> = new Set([
  ...POSITION_FIGURES,
  'holding',
  'commitment',
  'base_case',
  'base_case_year',
]);
const isLack = ({ code, field }: BookFinding): boolean => code === 'missing' && field === 'vehicle';

const given = (row: DraftRow, field: string): Text => row.values[field] ?? null;
const named = (row: DraftRow, field: string): Text => {
  const name = given(row, field);
  return name === null ? null : normalizeName(name);
};
const numbered = (row: DraftRow): Text => {
  const number = given(row, 'investmentNumber');
  return number === null ? null : PositionLinks.numberKey(number);
};

/** Reads the vehicle of holdings and fund commitments that lack it from the rest of the file. */
export function vehiclesFromTheFile(plan: Plan): void {
  const lacking = plan.rows.filter(
    (row) =>
      (row.kind === 'holding' || row.kind === 'commitment') &&
      row.recordId === null &&
      !row.done &&
      given(row, 'vehicle') === null &&
      row.findings.some(isLack),
  );
  if (lacking.length === 0) return;
  const rows = plan.rows.filter((row) => NAMES_IT.has(row.kind));
  for (const row of lacking) {
    const found = row.kind === 'holding' ? ofHolding(plan, row, rows) : ofAccount(plan, row, rows);
    if (found === null) continue;
    row.values.vehicle = found.vehicle;
    const message = `No vehicle is given: read as ${found.vehicle}, ${found.why}.`;
    const said: BookFinding = {
      code: 'vehicle_found',
      severity: 'note',
      message,
      field: 'vehicle',
      cell: null,
    };
    // Kept as what was read of the row: whoever approves it plans it again without the others.
    for (const list of [row.findings, row.read]) {
      const kept = list.filter((one) => !isLack(one));
      list.splice(0, list.length, ...kept, said);
    }
  }
}

interface Found {
  vehicle: string;
  why: string;
}

function ofHolding(plan: Plan, row: DraftRow, rows: readonly DraftRow[]): Found | null {
  const number = numbered(row);
  const company = named(row, 'company');
  if (number !== null) {
    const words = given(row, 'investmentNumber') ?? '';
    const held = plan.positions.numbered(words);
    if (held !== null) {
      // A number on record under another company is a slip in one of the two.
      const isIt = holdersOf(plan, row).includes(held);
      return isIt ? { vehicle: held.vehicle.name, why: `which has ${words} on record` } : null;
    }
    const alike = rows.filter((one) => one !== row && numbered(one) === number);
    if (alike.some((one) => company !== null && (named(one, 'company') ?? company) !== company))
      return null;
    if (alike.some((one) => given(one, 'vehicle') !== null)) return onlyOne(row, alike, words);
  }
  if (company === null) return null;
  const alike = rows.filter((one) => one !== row && named(one, 'company') === company);
  if (alike.some((one) => (numbered(one) ?? number) !== number) || isTwice(row, alike)) return null;
  const found = onlyOne(row, alike, given(row, 'company') ?? '');
  const elsewhere = holdersOf(plan, row).some(({ vehicle }) => !isCalled(vehicle.name, found));
  return elsewhere ? null : found;
}

function ofAccount(plan: Plan, row: DraftRow, rows: readonly DraftRow[]): Found | null {
  const name = given(row, 'fund');
  if (name === null) return null;
  const fund = named(row, 'fund');
  const alike = rows.filter(
    (one) => one !== row && named(one, 'fund') === fund && given(one, 'company') === null,
  );
  if (isTwice(row, alike)) return null;
  const found = onlyOne(row, alike, name);
  const elsewhere = plan.parties
    .known('fund', name)
    .flatMap((one) => plan.positions.vehiclesOf(one))
    .some((vehicle) => !isCalled(vehicle.name, found));
  return elsewhere ? null : found;
}

const isCalled = (name: string, found: Found | null): boolean =>
  found !== null && normalizeName(name) === normalizeName(found.vehicle);

/** The investments on record in the company a row names, as far as the reader may know of them. */
const holdersOf = (plan: Plan, row: DraftRow): ReturnType<Plan['positions']['holding']> =>
  plan.parties
    .known('company', given(row, 'company') ?? '')
    .flatMap((company) => plan.positions.holding(company));

/** Whether the file lists the same thing a second time, and not only at another date: that may be another vehicle's. */
const isTwice = (row: DraftRow, alike: readonly DraftRow[]): boolean =>
  alike.some(
    (one) =>
      one.kind === row.kind &&
      (given(one, 'vehicle') !== null || given(one, 'asOf') === given(row, 'asOf')),
  );

/** The vehicle all of these rows name; null when they name two, or none. */
function onlyOne(row: DraftRow, alike: readonly DraftRow[], what: string): Found | null {
  const [first, ...others] = alike.filter((one) => given(one, 'vehicle') !== null);
  const vehicle = first === undefined ? null : given(first, 'vehicle');
  if (first === undefined || vehicle === null) return null;
  if (others.some((one) => named(one, 'vehicle') !== named(first, 'vehicle'))) return null;
  const where = rowWords(first, row).replace(/^Row/, 'row');
  return { vehicle, why: `the only one the file names for ${what} (${where})` };
}

/** Which vehicle the rows of a sheet are of is asked once for all of them: not when each of them has one. */
export const withVehiclesFound = (
  sheets: readonly BookSheet[],
  rows: readonly Pick<DraftRow, 'sheet' | 'values' | 'read'>[],
): BookSheet[] =>
  sheets.map((sheet) => {
    const own = rows.filter((row) => row.sheet === sheet.name);
    const isSettled =
      own.some(({ read }) => read.some(({ code }) => code === 'vehicle_found')) &&
      own.every(({ values }) => (values.vehicle ?? null) !== null);
    return isSettled
      ? { ...sheet, needs: sheet.needs.filter(({ field }) => field !== 'vehicle') }
      : sheet;
  });
