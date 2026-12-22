import { describe, expect, it } from 'vitest';
import { readPdf } from '@pb/pdf';
import { nodeInflate } from '@pb/pdf/node';
import {
  STATEMENT_EXAMPLES,
  generateDataset,
  generateDocuments,
  statementExample,
} from '@pb/synthetic';
import type { SyntheticDocument } from '@pb/synthetic';
import { paperOfPdf } from './paper.js';
import { readPaper } from './read.js';
import type { PaperReading } from './reading.js';

/*
 * Every made-up document of the synthetic data against what its writer recorded. They are the
 * easy case: one layout for each kind, each figure beside its label.
 */

const small = generateDataset({ profile: 'small', seed: 42 });
const { documents } = generateDocuments(small);
const folded = (text: string): string => text.replace(/\s+/g, ' ');

const KINDS: Readonly<Record<string, PaperReading['kind']>> = {
  'doc_type.capital_account_statement': 'capital_account',
  'doc_type.capital_call': 'capital_call',
  'doc_type.distribution_notice': 'distribution',
  'doc_type.quarterly_financials': 'company_report',
};

/** Holds a reading to the recorded answers: kind, value, unit, quote, and the page the quote stands on. */
async function holds({ bytes, truth }: SyntheticDocument): Promise<PaperReading> {
  const pdf = await readPdf(bytes, { inflate: nodeInflate });
  const reading = readPaper(paperOfPdf(pdf));
  expect(reading.kind).toBe(KINDS[truth.docType]);
  for (const [key, asked] of Object.entries(truth.fields)) {
    const read = reading.figures[key];
    const { value = null, unit = null, quote = null, page = null } = read ?? {};
    expect({ key, value, unit, quote }, `${key}: ${read?.why ?? ''}`).toEqual({
      key,
      value: asked.value,
      unit: asked.unit,
      quote: asked.value === null ? quote : asked.quote,
    });
    if (value !== null && page !== null)
      expect(folded(pdf.pages[page - 1]?.text ?? ''), key).toContain(quote);
  }
  return reading;
}

describe('the made-up documents', () => {
  for (const document of documents) {
    it(`reads ${document.fileName} as it was written`, async () => {
      const { figures, checks } = await holds(document);
      // They are written clean, so nothing on them is in doubt and every sum adds up.
      const doubts = Object.entries(figures).filter(
        ([, { value, sure }]) => value !== null && !sure,
      );
      expect(doubts).toEqual([]);
      expect(checks.filter(({ agrees }) => !agrees)).toEqual([]);
    });
  }
});

describe('the worked examples of a statement', () => {
  const inv = small.investments.find(({ id }) => id === small.scenarios.stale_valuation?.[0]);
  const fund = small.sponsorFunds.find(({ id }) => id === inv?.sponsorFundId);
  const company = small.portfolioCompanies.find(({ id }) => id === inv?.portfolioCompanyId);
  if (inv === undefined || fund === undefined)
    throw new Error('no position to write a statement for');
  const target = {
    periodEnd: small.asOf,
    fund,
    vehicleName: small.vehicles.find(({ id }) => id === inv.vehicleId)?.name ?? '',
    investment: {
      id: inv.id,
      investmentNumber: inv.investmentNumber,
      companyName: company?.name ?? '',
    },
  };
  for (const key of Object.keys(STATEMENT_EXAMPLES) as (keyof typeof STATEMENT_EXAMPLES)[]) {
    if (key === 'euro') continue;
    it(`reads the worked example "${key}"`, async () => {
      await holds(statementExample(key, target));
    });
  }
});
