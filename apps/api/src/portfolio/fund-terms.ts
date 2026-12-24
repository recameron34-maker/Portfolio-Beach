import { D } from '@pb/calc';
import type { FundTerms } from '@pb/contracts';
import { schema } from '@pb/db';

const f = schema.sponsorFund;

/** The columns that hold what a sponsor's fund charges and how long it runs, for any query that reads the fund. */
export const FUND_TERMS = {
  managementFee: f.managementFee,
  carriedInterest: f.carriedInterest,
  preferredReturn: f.preferredReturn,
  investmentPeriodEnd: f.investmentPeriodEnd,
  termEnd: f.termEnd,
  noticeDays: f.noticeDays,
} as const;

const share = (value: string | null): string | null => (value === null ? null : D(value).toFixed());

/** A fund's terms as it was given them: the shares without the zeros their column pads them with. */
export const fundTermsOf = (row: FundTerms): FundTerms => ({
  managementFee: share(row.managementFee),
  carriedInterest: share(row.carriedInterest),
  preferredReturn: share(row.preferredReturn),
  investmentPeriodEnd: row.investmentPeriodEnd,
  termEnd: row.termEnd,
  noticeDays: row.noticeDays,
});
