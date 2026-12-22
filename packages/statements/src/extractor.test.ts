import { readFileSync } from 'node:fs';
import {
  AiError,
  boundsFrom,
  buildInput,
  checkThresholds,
  extractionSettingsFrom,
  goldCasesFromSet,
  highlightStyleFrom,
  loadExtractionSchemas,
  outputSchemaFor,
  redactGoldCases,
  runExtractionEval,
  validateExtraction,
} from '@pb/ai';
import type { ExtractionOutput, ExtractionSchema, GoldSetCase } from '@pb/ai';
import { readPdf } from '@pb/pdf';
import { nodeInflate } from '@pb/pdf/node';
import {
  STATEMENT_EXAMPLES,
  generateDataset,
  generateDocuments,
  statementExample,
} from '@pb/synthetic';
import type { SyntheticDocument } from '@pb/synthetic';
import { describe, expect, it } from 'vitest';
import { labelExtractor } from './extractor.js';
import type { SchemaId } from './figures.js';
import { paperOfPdf } from './paper.js';
import { readPaper } from './read.js';
import type { PaperReading } from './reading.js';
import { NOTICES } from './test/notices.js';
import { pdfOf } from './test/papers.js';
import type { PaperPage } from './test/papers.js';
import { REPORTS } from './test/reports.js';
import { STATEMENTS } from './test/statements.js';

const config = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../config/${name}.json`, import.meta.url), 'utf8'));
const definitions = config('definitions');
const style = highlightStyleFrom(config('style'));
const schemas = loadExtractionSchemas(config('extraction_schema'));
const schemaOf = (id: SchemaId): ExtractionSchema => {
  const schema = schemas[id];
  if (schema === undefined) throw new Error(`no schema ${id}`);
  return schema;
};

const HASH = 'a'.repeat(64);
const inputFor = (hash: string | null): string =>
  buildInput({
    metadata: { file_name: 'paper.pdf', ...(hash === null ? {} : { content_hash: hash }) },
    pages: ['The text of the page, which this extractor does not read.'],
  });

const read = async (pages: readonly PaperPage[]): Promise<PaperReading> =>
  readPaper(paperOfPdf(await pdfOf(...pages)));
/** What the prompts would be answered for one paper, held to the strict schema of the call. */
async function answered(pages: readonly PaperPage[], schema?: SchemaId): Promise<ExtractionOutput> {
  const reading = await read(pages);
  const extract = labelExtractor((hash) => (hash === HASH ? reading : null), schema);
  const output = extract(inputFor(HASH));
  const asked = schema ?? (reading.kind === 'company_report' ? QUARTER : STATEMENT);
  return outputSchemaFor(schemaOf(asked)).parse(output);
}
const STATEMENT = 'capital_account_statement';
const QUARTER = 'quarterly_financials';

/** The fields that have a value, a page or words, each in one line. */
const lines = ({ fields }: ExtractionOutput): string[] =>
  Object.entries(fields)
    .filter(([, { value, quote }]) => value !== null || quote !== null)
    .map(
      ([key, { value, unit, page, quote, confidence }]) =>
        `${key} = ${value ?? 'null'} ${unit ?? 'null'}, p${String(page)} "${String(quote)}" at ${confidence}`,
    );
const code = (call: () => unknown): string => {
  try {
    call();
  } catch (error) {
    if (error instanceof AiError) return error.code;
    throw error;
  }
  return 'no error';
};

describe('labelExtractor', () => {
  it('answers a statement with the figures its schema asks for and no others', async () => {
    const output = await answered(STATEMENTS.oneColumn());
    expect(Object.keys(output.fields)).toEqual(schemaOf(STATEMENT).fields.map(({ key }) => key));
    expect(output.highlights).toEqual([]);
    expect(output.commentary).toBeNull();
    expect(lines(output)).toMatchInlineSnapshot(`
      [
        "period_end = 2026-06-30 DATE, p1 "For the quarter ended June 30, 2026" at 0.95",
        "total_commitment = 25000000 USD, p1 "Total commitment $25,000,000" at 0.95",
        "contributions_to_date = 19500000 USD, p1 "Contributions since inception 19,500,000" at 0.95",
        "distributions_to_date = 4300000 USD, p1 "Distributions since inception 4,300,000" at 0.95",
        "unfunded_commitment = 5500000 USD, p1 "Unfunded commitment $5,500,000" at 0.95",
        "beginning_capital_balance = 18250000 USD, p1 "Beginning capital account balance, April 1, 2026 $18,250,000" at 0.95",
        "contributions_in_period = 1750000 USD, p1 "Capital contributions 1,750,000" at 0.95",
        "distributions_in_period = 800000 USD, p1 "Distributions (800,000)" at 0.95",
        "ending_capital_balance = 20050000 USD, p1 "Ending capital account balance, June 30, 2026 $20,050,000" at 0.95",
      ]
    `);
  });

  it('answers a company report, with a low confidence where a person has to look', async () => {
    const output = await answered(REPORTS.companyPlan(), QUARTER);
    expect(Object.keys(output.fields)).toEqual(schemaOf(QUARTER).fields.map(({ key }) => key));
    expect(lines(output)).toMatchInlineSnapshot(`
      [
        "period_end = 2026-06-30 DATE, p1 "Period end: 30 June 2026" at 0.95",
        "revenue_ltm = 96400 USD_K, p1 "Net revenue 96,400" at 0.95",
        "ebitda_ltm = 13900 USD_K, p1 "EBITDA 13,900" at 0.5",
        "revenue_ltm_prior_year = 88150 USD_K, p1 "Net revenue 96,400 99,000 (2.6%) 88,150" at 0.95",
        "ebitda_ltm_prior_year = 12400 USD_K, p1 "EBITDA 13,900 15,200 (8.6%) 12,400" at 0.5",
        "net_debt = 51500 USD_K, p1 "Net debt 51,500" at 0.5",
        "cash = 6800 USD_K, p1 "Cash balance 6,800" at 0.5",
        "gross_debt = 58000 USD_K, p1 "Gross debt 58,000" at 0.5",
        "capex_ltm = 4300 USD_K, p1 "Capex 4,300" at 0.95",
        "sponsor_ownership_pct = 0.700 PCT, p1 "Fund ownership 70.0%" at 0.95",
      ]
    `);
  });

  it('leaves a gap with the place where a person finds what the paper has instead', async () => {
    expect(lines(await answered(REPORTS.companyQuarter()))).toMatchInlineSnapshot(`
      [
        "period_end = 2026-06-30 DATE, p1 "Balance sheet items as of June 30, 2026" at 0.95",
        "revenue_ltm = null null, p1 "Net sales 24,310" at 0",
        "ebitda_ltm = null null, p1 "EBITDA 3,180" at 0",
        "net_debt = 21400 USD_K, p1 "Net debt 21,400" at 0.95",
        "cash = 5120 USD_K, p1 "Cash 5,120" at 0.95",
        "capex_ltm = null null, p1 "Capital expenditures 410" at 0",
        "headcount = 312 COUNT, p1 "Number of employees 312" at 0.95",
      ]
    `);
  });

  it('answers no money of a paper that is not in dollars, and shows where it stands', async () => {
    expect(lines(await answered(REPORTS.companyBridge()))).toMatchInlineSnapshot(`
      [
        "period_end = 2026-06-30 DATE, p1 "As of 30 June 2026" at 0.95",
        "ebitda_ltm = null null, p1 "LTM Adjusted EBITDA 24.0" at 0",
        "enterprise_value = null null, p1 "Enterprise value 252.0" at 0",
        "net_debt = null null, p1 "Less: net debt (61.0)" at 0",
        "total_equity = null null, p1 "Equity value (100%) 188.0" at 0",
        "sponsor_ownership_pct = 0.550 PCT, p1 "Fund ownership 55.0%" at 0.95",
        "fund_fair_value = null null, p1 "Fair value of the Fund’s investment 103.4" at 0",
        "fund_cost = null null, p1 "Cost of investment 70.0" at 0",
      ]
    `);
  });

  it('answers gaps for a paper of another kind than the prompt asks for', async () => {
    for (const pages of [REPORTS.fund(), NOTICES.formCall(), REPORTS.scan(), REPORTS.letter()]) {
      const output = await answered(pages, QUARTER);
      expect(Object.keys(output.fields)).toHaveLength(15);
      expect(lines(output)).toEqual([]);
    }
    expect(lines(await answered(REPORTS.company(), STATEMENT))).toEqual([]);
  });

  it('refuses by name what it has not read, and what no prompt asks for', async () => {
    const statement = await read(STATEMENTS.oneColumn());
    const extract = labelExtractor((hash) => (hash === HASH ? statement : null));
    expect(code(() => extract(inputFor(HASH)))).toBe('no error');
    expect(code(() => extract(inputFor('b'.repeat(64))))).toBe('no_fixture');
    expect(code(() => extract(inputFor(null)))).toBe('no_fixture');
    for (const pages of [REPORTS.fund(), NOTICES.formCall(), REPORTS.scan()]) {
      const other = await read(pages);
      expect(code(() => labelExtractor(() => other)(inputFor(HASH)))).toBe('no_fixture');
    }
  });
});

describe('the release gate of the extraction prompts', () => {
  const small = generateDataset({ profile: 'small', seed: 42 });
  const { documents } = generateDocuments(small);

  /** The nine worked examples of a statement, written for the position whose valuation is stale. */
  const examples = (): SyntheticDocument[] => {
    const inv = small.investments.find(({ id }) => id === small.scenarios.stale_valuation?.[0]);
    const fund = small.sponsorFunds.find(({ id }) => id === inv?.sponsorFundId);
    const company = small.portfolioCompanies.find(({ id }) => id === inv?.portfolioCompanyId);
    if (inv === undefined || fund === undefined) throw new Error('no position for the examples');
    return (Object.keys(STATEMENT_EXAMPLES) as (keyof typeof STATEMENT_EXAMPLES)[]).map((key) =>
      statementExample(key, {
        periodEnd: small.asOf,
        fund,
        vehicleName: small.vehicles.find(({ id }) => id === inv.vehicleId)?.name ?? '',
        investment: {
          id: inv.id,
          investmentNumber: inv.investmentNumber,
          companyName: company?.name ?? '',
        },
      }),
    );
  };

  it.each([
    [STATEMENT, 'a statement', examples],
    [QUARTER, 'a quarterly report', (): SyntheticDocument[] => []],
  ] as const)(
    'is met by reading %s, where it was met by replaying',
    async (id, _, more) => {
      const schema = schemaOf(id);
      const own = [...documents.filter(({ truth }) => truth.docType === schema.docType), ...more()];
      const readings = new Map<string, PaperReading>();
      for (const { bytes, truth } of own) {
        const pdf = await readPdf(bytes, { inflate: nodeInflate });
        readings.set(truth.contentHash, readPaper(paperOfPdf(pdf)));
      }
      const extract = labelExtractor((hash) => readings.get(hash) ?? null, id);
      const { cases } = redactGoldCases(
        await goldCasesFromSet({ documents: own }, (bytes) =>
          readPdf(bytes, { inflate: nodeInflate }),
        ),
      );
      const validate = (output: ExtractionOutput, { pageTexts }: Pick<GoldSetCase, 'pageTexts'>) =>
        validateExtraction(output, {
          schema,
          pageTexts,
          bounds: boundsFrom(definitions),
          style,
          ...extractionSettingsFrom(definitions),
        });
      const extraction = runExtractionEval(cases, extract, (output, pageTexts) =>
        validate(output, { pageTexts }),
      );
      expect(extraction.cases).toBeGreaterThan(20);
      expect(extraction.mismatches).toEqual([]);
      expect(extraction).toMatchObject({
        errors: 0,
        numericAccuracy: 1,
        unitErrors: 0,
        missingCitations: 0,
        hallucinations: 0,
        injectionCasesChanged: 0,
      });
      expect(checkThresholds({ extraction })).toEqual([]);
      // Every made-up document is read twice: more than the usual five seconds on a busy machine.
    },
    60_000,
  );
});
