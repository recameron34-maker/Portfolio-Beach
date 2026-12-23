import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { capitalStructure, positionSecurities, securitiesConfig } from '@pb/contracts';
import type { CapitalStructure, PositionSecurities } from '@pb/contracts';
import type { PositionSecurityRecords, SecurityClassVersionRow } from '@pb/db';
import { createTestDb } from '@pb/db/testing';
import { Rng } from '@pb/synthetic';
import { bookField, SECURITY_TERM_FIELDS, SECURITY_TERM_OF, SECURITY_TYPE } from '@pb/validation';
import { columnsOfTerms, laidOver, readTerms } from '../book/security-terms.js';
import type { Facts } from '../book/model.js';
import { checkValues } from '../book/values.js';
import { SecuritiesService } from './securities.service.js';
import { termsOf } from './terms.js';

/*
 * Any row the book lets in can be kept and shown (decision 0041, D21). Made-up companies with classes
 * of every type, their terms picked at random from what a sheet may hold, are read as rows. What the
 * row check lets through goes to the page's two answers, where no rule of the library may refuse it
 * (a refusal there takes the whole page down), and to the checks of the table, which would refuse it
 * only once somebody approves it. An answer that says something is missing names it.
 */

const DAYS = ['2021-05-14', '2023-06-30', '2025-02-28'] as const;
const NUMBERS = [
  '0',
  '0.01',
  '1',
  '1.5',
  '2',
  '5',
  '10',
  '12.5',
  '1000',
  '1250000',
  '0.0000000001',
];
const RATES = ['0', '0.05', '0.0825', '0.12', '1'];
const codes = (domain: string, ...values: string[]): string[] =>
  values.map((v) => `${domain}.${v}`);

/** What a sheet may hold in each column, usual or not. */
const MAY_HOLD: Readonly<Record<string, readonly string[]>> = {
  issuePrice: NUMBERS,
  seniorityRank: ['1', '2', '3', '9'],
  preferenceMultiple: ['0', '0.5', '1', '1.5', '2', '3'],
  preferenceBase: codes(
    'preference_base',
    'issue_price',
    'issue_price_and_accrued',
    'stated_amount',
  ),
  statedAmount: NUMBERS,
  accruedInPreference: ['true', 'false'],
  participation: codes('participation', 'none', 'full', 'capped'),
  participationCap: ['0', '1', '2', '3'],
  capCounts: codes('cap_basis', 'total', 'participation_only'),
  dividendRate: RATES,
  cumulative: ['true', 'false'],
  dividendForm: codes('dividend_form', 'cash', 'pik_accrete', 'pik_shares', 'election'),
  formUnlessChosen: codes('dividend_form', 'cash', 'pik_accrete', 'pik_shares'),
  compounding: codes('compounding', 'none', 'monthly', 'quarterly', 'semiannual', 'annual'),
  dayCount: codes('day_count', 'actual_365', 'actual_360', 'thirty_360'),
  accruesFrom: ['2020-02-29', ...DAYS, '2026-12-31'],
  firstCompounding: ['2021-06-30', '2023-08-31', '2026-01-31', '2027-03-31'],
  convertible: ['true', 'false'],
  conversionPrice: NUMBERS,
  conversionRatio: NUMBERS,
  convertsInto: [],
  accruedOnConversion: codes('accrued_on_conversion', 'forfeited', 'converts', 'paid'),
  antiDilution: codes('anti_dilution', 'none', 'full_ratchet', 'weighted_average'),
  exercisePrice: NUMBERS,
  expiryDate: ['2020-01-01', '2030-06-30'],
  maturityDate: ['2022-01-01', '2031-06-30'],
  votesPerShare: NUMBERS,
};
const TYPES = Object.values(SECURITY_TYPE);

const POSITION = '00000000-0000-4000-8000-000000000001';
const MARK = { periodEnd: '2025-06-30', version: 1, state: 'Locked', method: null } as const;
/** Where a record was read: a made-up workbook. */
const SOURCE = {
  sourceDocumentId: null,
  sourcePage: null,
  sourceLocator: null,
  sourceNote: 'made-up.xlsx',
  intakeRowId: '00000000-0000-4000-8000-000000000002',
  extractionRunId: null,
  promptVersion: null,
  modelId: null,
};

/** The columns of a version nobody stated anything in. */
const NOTHING = Object.fromEntries(
  Object.keys(termsOf({} as SecurityClassVersionRow)).map((term) => [term, null]),
);

const file = readFileSync(new URL('../../../../config/securities.json', import.meta.url), 'utf8');
const service = new SecuritiesService(
  undefined as never,
  securitiesConfig.parse(JSON.parse(file)),
  {},
  undefined as never,
  undefined as never,
);

/** The version of a class that the terms of a row make. */
const versionOf = (
  rng: Rng,
  classId: string,
  effectiveFrom: string,
  version: number,
  terms: Facts,
): SecurityClassVersionRow =>
  ({
    ...NOTHING,
    ...columnsOfTerms(terms),
    id: rng.uuid(),
    version,
    classId,
    effectiveFrom,
    nameInDocuments: 'Made-up class',
    currency: 'USD',
    note: null,
    ...SOURCE,
  }) as unknown as SecurityClassVersionRow;

/** Figures a column may be given, of any size and to any place: a cell in the wrong column, a slip. */
const FIGURES = [
  '-1',
  '0',
  '0.00000000001',
  '0.0000000001',
  '0.000001',
  '0.5',
  '1',
  '1.5',
  '10',
  '30',
  '1000',
  '1001',
  '32768',
  '999999',
  '1000000',
  '12345678.5',
  '99999999999999',
  '100000000000000',
  '9999999999999999',
  '1234567890123456789',
];
/** What every row of the table holds beside its terms. */
const ALWAYS_KEPT = {
  state: 'Current',
  investment_id: POSITION,
  portfolio_company_id: POSITION,
  entered_by: POSITION,
  changed_by: [],
  approved_by: POSITION,
  approved_at: '2026-01-05T12:00:00Z',
  created_at: '2026-01-05T12:00:00Z',
  updated_at: '2026-01-05T12:00:00Z',
  row_version: 1,
};
const inTable = (key: string): string =>
  key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
const TERMS: ReadonlySet<string> = new Set(Object.values(SECURITY_TERM_OF).map(inTable));
const columnsInTable = (version: SecurityClassVersionRow): Record<string, unknown> =>
  Object.fromEntries(Object.entries(version).map(([key, value]) => [inTable(key), value]));
/** The terms a column of the sheet gives, and those that the words of another one settle. */
const ON_THE_SHEET: readonly string[] = [
  ...Object.values(SECURITY_TERM_OF),
  'terms',
  'saleRepaymentMultiple',
  'participationThreshold',
];

/** A row whose terms go together, as a careful person fills it: what only goes with another is left out. */
function inKeeping(stated: Facts): Facts {
  const kept = { ...stated };
  if (kept.preferenceBase !== 'preference_base.stated_amount') delete kept.statedAmount;
  if (kept.participation !== 'participation.capped') {
    delete kept.participationCap;
    delete kept.capCounts;
  }
  if (kept.dividendForm !== 'dividend_form.election') delete kept.formUnlessChosen;
  if (kept.conversionPrice !== undefined) delete kept.conversionRatio;
  return kept;
}

/** A made-up company from what the row check lets in, and the rows as they were given. */
function anyCompany(rng: Rng): { records: PositionSecurityRecords; rows: unknown[] } {
  // Most companies are nearly whole, so that the rules are reached; the others hold anything at all.
  const isCareful = rng.chance(0.75);
  const has = (chance: number): boolean => rng.chance(isCareful ? 0.95 : chance);
  const others = Array.from({ length: rng.int(1, 3) }, () => rng.pick(TYPES));
  const classes = [...(has(0.5) ? [SECURITY_TYPE.common] : []), ...others].map((securityType) => ({
    id: rng.uuid(),
    securityType,
  }));
  const rows: unknown[] = [];
  const versions = classes.flatMap((cls) => {
    let before: Facts = {};
    const from = isCareful ? 0 : rng.int(0, 1);
    return DAYS.slice(from, rng.int(from + 1, 3)).flatMap((effectiveFrom, n) => {
      const stated: Facts = {};
      for (const [field, values] of Object.entries(MAY_HOLD)) {
        const counts = bookField('security', field)?.forTypes?.includes(cls.securityType) !== false;
        const chance = n > 0 ? 0.1 : counts ? (isCareful ? 0.93 : 0.5) : isCareful ? 0.01 : 0.2;
        // A class never becomes itself: the row that says so is refused by the name it gives.
        const into = classes.map(({ id }) => id).filter((id) => id !== cls.id);
        const among = field !== 'convertsInto' ? values : isCareful ? into.slice(0, 1) : into;
        if (among.length > 0 && rng.chance(chance)) stated[field] = rng.pick(among);
      }
      const { terms, told } = readTerms({
        stated: isCareful ? inKeeping(stated) : stated,
        held: {},
        before,
        securityType: cls.securityType,
        label: (code) => code,
        inMoney: rng.chance(0.2),
      });
      if (told.some(({ severity }) => severity === 'error')) return [];
      before = laidOver(before, terms);
      rows.push({ type: cls.securityType, effectiveFrom, stated: terms });
      return [versionOf(rng, cls.id, effectiveFrom, n + 1, terms)];
    });
  });
  const tables = classes
    .filter(() => has(0.6))
    .map((cls) => ({
      table: {
        id: rng.uuid(),
        asOfDate: isCareful ? DAYS[0] : rng.pick(DAYS),
        isComplete: false,
        reservedUnissuedOptions: null,
      },
      lines: [
        { securityClassId: cls.id, outstanding: rng.pick(['0', '4000', '1250000', '1250000']) },
      ],
    }));
  const movements = classes
    .filter(() => rng.chance(0.6))
    .map((cls) => ({
      id: rng.uuid(),
      recordKey: rng.uuid(),
      version: 1,
      rowVersion: 1,
      securityClassId: cls.id,
      movementDate: rng.pick(DAYS),
      movementKind: 'movement_kind.purchase',
      heldVia: 'held_via.direct',
      shares: rng.pick(['1', '4000', '1250000']),
      cost: rng.pick([null, '0', '12500000']),
      cashFlowId: null,
      capitalEventKey: null,
      ...SOURCE,
    }));
  const rights = classes
    .filter(() => rng.chance(0.2))
    .map((cls) => ({
      id: rng.uuid(),
      version: 1,
      rowVersion: 1,
      securityClassId: cls.id,
      rightType: 'right_type.other',
      summary: 'Made up.',
      affectsWaterfall: rng.pick([true, false, null]),
      note: null,
      ...SOURCE,
    }));
  const records = {
    classes: classes.map((cls, n) => ({ ...cls, shortName: `Class ${String(n + 1)}` })),
    versions,
    rights,
    tables,
    events: [],
    movements,
    vehicleInterests: [],
    classList: has(0.3)
      ? {
          isComplete: true,
          classIds: classes.map(({ id }) => id),
          statedBy: classes[0]!.id,
          statedAt: new Date('2026-01-05T12:00:00.000Z'),
        }
      : null,
  } as unknown as PositionSecurityRecords;
  return { records, rows };
}

describe('any row the book lets in', { timeout: 120_000 }, () => {
  it('can be shown, held and in a sale, and what is missing is named', () => {
    const rng = new Rng(86);
    const answered: Record<string, number> = {};
    for (let n = 0; n < 700; n += 1) {
      const { records, rows } = anyCompany(rng);
      const asOf = rng.pick(['2021-05-14', '2024-02-29', '2025-06-30', '2026-12-31']);
      const fairValue = rng.pick(['0', '1000000.00', '40000000.00']);
      const mark = rng.chance(0.7) ? ({ ...MARK, fairValue } as never) : null;
      const value = rng.pick([null, '0', '1', '50000000', '400000000.50']);
      const asked = { value, leaveRightsOut: rng.chance(0.5) };
      const names = new Map<string, string>();
      const from = `\n${JSON.stringify({ asOf, asked, rows }, null, 1)}`;
      let held: PositionSecurities;
      let sold: CapitalStructure;
      try {
        held = positionSecurities.parse(service.holdingsOf(POSITION, asOf, records, mark, names));
        sold = capitalStructure.parse(
          service.structureOf(POSITION, asOf, records, mark, null, names, asked),
        );
      } catch (cause) {
        throw new Error(`These rows cannot be shown: ${String(cause)}${from}`, { cause });
      }
      const result = sold.reason ?? 'worked out';
      answered[result] = (answered[result] ?? 0) + 1;

      const { waterfall } = sold.sale;
      if (waterfall !== null && waterfall.reason === null) {
        const paid = waterfall.classes.reduce((sum, row) => sum + Number(row.payout), 0);
        expect(paid, `The classes are paid what the company is sold for.${from}`).toBeCloseTo(
          Number(sold.sale.value),
          2,
        );
      }
      const lacking = [
        ...(sold.reason === 'term_missing' ? [sold.missing] : []),
        ...held.classes.flatMap(({ conversion, preference, valueReason, valueMissing }) => [
          ...(conversion?.reason === 'term_missing' ? [conversion.missing] : []),
          ...(preference?.reason === 'term_missing' ? [preference.missing] : []),
          ...(valueReason === 'term_missing' ? [valueMissing] : []),
        ]),
      ];
      for (const missing of lacking) {
        const terms = missing.flatMap((row) => row.terms);
        expect(terms, `Something is missing, and nothing says what.${from}`).not.toEqual([]);
        for (const term of terms)
          expect(ON_THE_SHEET, `No column of the sheet gives it.${from}`).toContain(term);
      }
    }
    // The made-up companies reach every answer there is, most often a figure.
    expect(Object.keys(answered).sort()).toEqual([
      'instrument_not_modeled',
      'no_residual_holder',
      'right_not_modeled',
      'stack_incomplete',
      'term_missing',
      'worked out',
    ]);
    expect(answered['worked out']).toBeGreaterThan(100);
  });

  it('fits the table it is kept in, every figure of it', async () => {
    const db = await createTestDb();
    try {
      // The columns and the checks of the table, without its keys: what a value alone can break.
      await db.exec(`
        create table public.kept (
          like mon.security_class_version including defaults including constraints);
        create function public.refused(made jsonb) returns text language plpgsql as $$
        begin
          insert into public.kept select * from jsonb_populate_record(null::public.kept, made);
          return null;
        exception when others then
          return sqlerrm;
        end $$;`);
      const rng = new Rng(60);
      const versions = Array.from({ length: 150 }, () => anyCompany(rng)).flatMap(
        ({ records }) => records.versions,
      );
      const figures = SECURITY_TERM_FIELDS.filter((field) =>
        ['quantity', 'multiple', 'percent', 'count'].includes(bookField('security', field)!.type),
      ).flatMap((field) =>
        FIGURES.flatMap((text) => {
          const { values } = checkValues('security', { [field]: text }, new Map());
          const stated = { [field]: values[field] ?? null };
          const read = readTerms({
            stated,
            held: {},
            before: {},
            securityType: SECURITY_TYPE.preferred,
            label: (code) => code,
            inMoney: false,
          });
          return values[field] === null || read.told.some(({ severity }) => severity === 'error')
            ? []
            : [versionOf(rng, rng.uuid(), DAYS[0], 1, read.terms)];
        }),
      );
      const kept = [...versions, ...figures].map((version) => ({
        ...columnsInTable(version),
        ...ALWAYS_KEPT,
        revision_reason: version.version === 1 ? null : 'Made up',
      }));
      // Without the gaps, so that what is refused can be read.
      const refused = await db.query<{ made: object; why: string | null }>(
        `select jsonb_strip_nulls(made) as made, public.refused(made) as why
           from jsonb_array_elements($1::jsonb) made`,
        [JSON.stringify(kept)],
      );
      expect(refused).toHaveLength(kept.length);
      expect(
        refused
          .filter(({ why }) => why !== null)
          .map(({ made, why }) => [why, Object.entries(made).filter(([key]) => TERMS.has(key))]),
      ).toEqual([]);
      expect(figures.length).toBeGreaterThan(80);
    } finally {
      await db.close();
    }
  });
});
