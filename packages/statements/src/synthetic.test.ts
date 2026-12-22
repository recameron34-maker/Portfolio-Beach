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
import { readAccount } from './account.js';
import { paperOfPdf } from './paper.js';
import type { ReadFigure } from './reading.js';
import { sheetOf } from './sheet.js';
import { ACCOUNT_WORDS } from './vocabulary.js';

/*
 * Every made-up document of the synthetic data against what its writer recorded. They are the
 * easy case: one layout for each kind, each figure beside its label.
 */

const small = generateDataset({ profile: 'small', seed: 42 });
const { documents } = generateDocuments(small);
const folded = (text: string): string => text.replace(/\s+/g, ' ');

/** Holds the figures of a reading to the recorded ones: value, unit, quote, and the page the quote stands on. */
async function holds(
  { bytes, truth }: SyntheticDocument,
  figures: Readonly<Record<string, ReadFigure>>,
): Promise<void> {
  const pdf = await readPdf(bytes, { inflate: nodeInflate });
  for (const [key, asked] of Object.entries(truth.fields)) {
    const read = figures[key];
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
}

describe('the made-up statements', () => {
  const read = async ({ bytes }: SyntheticDocument): Promise<ReturnType<typeof readAccount>> =>
    readAccount(sheetOf(paperOfPdf(await readPdf(bytes, { inflate: nodeInflate })), ACCOUNT_WORDS));

  for (const document of documents) {
    if (document.truth.docType !== 'doc_type.capital_account_statement') continue;
    it(`reads ${document.fileName} as it was written`, async () => {
      await holds(document, (await read(document)).figures);
    });
  }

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
      const document = statementExample(key, target);
      await holds(document, (await read(document)).figures);
    });
  }
});
