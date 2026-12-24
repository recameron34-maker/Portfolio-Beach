import {
  CALC_VERSION,
  CalcError,
  D,
  FIT_MEASURES,
  ZERO,
  dealFit,
  linearScore,
  median,
  openIn,
  ratesMissing,
  sizeScore,
  toDecimalString,
} from '@pb/calc';
import type { Decimal, FundCommitment } from '@pb/calc';
import type { FitMeasureKey, FitThresholds, OpportunityFit } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { configDecimal, configError } from '../common/definitions.js';
import { FUND_COMMITMENT_DEAL_TYPE } from '../portfolio/commitment-position.js';
import { loadCommitmentsOnRecord } from '../portfolio/commitments.js';
import { figuresInput, loadInvestmentsWithFigures, withValue } from '../portfolio/loaders.js';
import type { InvestmentFigures, LoadedPosition } from '../portfolio/loaders.js';
import { pooledPositionMetrics, waitsForARate } from '../portfolio/metrics.js';
import { loadExchange, ratesSaid } from '../portfolio/money.js';
import type { BookCurrency, ExchangeFrom } from '../portfolio/money.js';

/*
 * Deal fit (docs/08 section 8, decision 0018): the figures of one opportunity against the book
 * the caller may see, and the seven scores @pb/calc makes of them. Every figure here is one
 * another page already reports the same way: shares of held NAV as the Exposure tab has them,
 * the sponsor's pooled MOIC and commitments as the sponsor page has them. All of them are in the
 * book's currency, and so is a target once it is compared: what a deal and a commitment are for is
 * open, so it counts at the last exchange rate by the date (docs/08 rule 19.4).
 */

type Raw = Record<string, unknown>;

const groupOf = (raw: Raw, key: string): Raw => {
  const value = raw[key];
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw configError(`dealFit.${key}`);
  return value as Raw;
};

const decimalOf = (group: Raw, name: string, key: string): Decimal =>
  configDecimal(group[name], `dealFit.${key}`);

/** A configured score: from 0 to 100. */
function scoreOf(group: Raw, name: string, key: string): string {
  const score = decimalOf(group, name, key);
  if (score.lt(ZERO) || score.gt(D('100'))) throw configError(`dealFit.${key}`);
  return score.toString();
}

/**
 * `dealFit` of config/definitions.json as the thresholds the calculation takes, every one checked
 * here so a bad one names its key; never a default in code (rules 9 and 10).
 */
export function fitThresholdsOf(definitions: { dealFit?: unknown }): FitThresholds {
  const raw = (definitions.dealFit ?? {}) as Raw;

  const tiers = groupOf(raw, 'tierScores');
  if (Object.keys(tiers).length === 0) throw configError('dealFit.tierScores');
  const tierScores = Object.fromEntries(
    Object.keys(tiers).map((tier) => [tier, scoreOf(tiers, tier, 'tierScores')]),
  );

  const record = groupOf(raw, 'trackRecord');
  const trackRecord = {
    zeroAtMoic: decimalOf(record, 'zeroAtMoic', 'trackRecord').toString(),
    fullAtMoic: decimalOf(record, 'fullAtMoic', 'trackRecord').toString(),
  };

  const relationship = groupOf(raw, 'fundRelationship');
  const fundRelationship = {
    fund: scoreOf(relationship, 'fund', 'fundRelationship'),
    otherFund: scoreOf(relationship, 'otherFund', 'fundRelationship'),
    none: scoreOf(relationship, 'none', 'fundRelationship'),
  };

  const capGroup = groupOf(raw, 'caps');
  const cap = (name: string): string => {
    const value = decimalOf(capGroup, name, 'caps');
    if (value.lte(ZERO)) throw configError('dealFit.caps');
    return value.toString();
  };
  const caps = { sector: cap('sector'), sponsor: cap('sponsor'), geography: cap('geography') };

  const sizeGroup = groupOf(raw, 'size');
  const size = {
    low: decimalOf(sizeGroup, 'low', 'size').toString(),
    high: decimalOf(sizeGroup, 'high', 'size').toString(),
    limit: decimalOf(sizeGroup, 'limit', 'size').toString(),
  };

  // The line and the band are tried once, so thresholds that make neither are refused by name.
  const tried = (key: string, run: () => unknown): void => {
    try {
      run();
    } catch (error) {
      if (error instanceof CalcError) throw configError(`dealFit.${key}`);
      throw error;
    }
  };
  tried('trackRecord', () =>
    linearScore(trackRecord.zeroAtMoic, trackRecord.zeroAtMoic, trackRecord.fullAtMoic),
  );
  tried('size', () => sizeScore(size.low, size.low, size.high, size.limit));

  return { tierScores, trackRecord, fundRelationship, caps, size };
}

/** The floors of the fund-fit flag by measure: a measure left out never raises it. */
export type FitFlagFloors = Partial<Record<FitMeasureKey, string>>;

/**
 * `dealFit.flagAtOrBelow` of config/definitions.json: the score at or below which a measure
 * raises the fund-fit flag on the board (decision 0033). Every key must be a fit measure and
 * every floor a score from 0 to 100; the group must be there, though it may be empty.
 */
export function fitFlagFloorsOf(definitions: { dealFit?: unknown }): FitFlagFloors {
  const group = groupOf((definitions.dealFit ?? {}) as Raw, 'flagAtOrBelow');
  const floors: FitFlagFloors = {};
  for (const name of Object.keys(group)) {
    if (name.startsWith('_')) continue;
    const key = FIT_MEASURES.find((k) => k === name);
    if (key === undefined) throw configError('dealFit.flagAtOrBelow');
    floors[key] = scoreOf(group, name, 'flagAtOrBelow');
  }
  return floors;
}

/** The opportunity fields the fit reads (the row rows.ts loads carries them). */
export interface FitDeal {
  id: string;
  sponsorId: string;
  sponsorFundId: string | null;
  dealType: string;
  sector: string | null;
  geography: string | null;
  targetCommitment: string | null;
  currency: string;
}

/**
 * The book a fit is measured against, as the caller may see it on a date: read once, so the board
 * can flag every deal in flight from one load and the fit card answers from the same figures.
 */
export interface FitBook {
  asOf: string;
  positions: LoadedPosition<InvestmentFigures>[];
  /** Every pooled and separate commitment by the date, with its sponsor and fund. */
  commitments: Awaited<ReturnType<typeof loadCommitmentsOnRecord>>;
  /** The tier of each sponsor the caller may read. */
  tiers: Map<string, string | null>;
  /** What puts the amounts of a deal or of a commitment into the currency of all of this. */
  exchangeFrom: ExchangeFrom;
}

export async function loadFitBook(
  tx: Tx,
  asOf: string,
  asked: BookCurrency,
  deals: readonly Pick<FitDeal, 'currency'>[],
): Promise<FitBook> {
  const positions = await loadInvestmentsWithFigures(tx, asOf, asked);
  const commitments = await loadCommitmentsOnRecord(tx, asOf);
  const sponsors = await tx
    .select({ id: schema.sponsor.id, tier: schema.sponsor.tier })
    .from(schema.sponsor);
  const exchangeFrom = await loadExchange(
    tx,
    asked,
    [...deals, ...commitments].map(({ currency }) => currency),
  );
  const tiers = new Map(sponsors.map((x) => [x.id, x.tier]));
  return { asOf, positions, commitments, tiers, exchangeFrom };
}

/** The fit of one opportunity the caller can already see, as of a date. */
export async function loadOpportunityFit(
  tx: Tx,
  deal: FitDeal,
  asOf: string,
  thresholds: FitThresholds,
  asked: BookCurrency,
): Promise<OpportunityFit> {
  return fitOf(await loadFitBook(tx, asOf, asked, [deal]), deal, thresholds);
}

/** What a deal in another currency than the book's is for, in the book's; nothing for any other. */
function targetInBook(
  { asOf, exchangeFrom }: FitBook,
  { targetCommitment, currency }: FitDeal,
): Pick<OpportunityFit['inputs'], 'converted'> {
  const exchange = exchangeFrom(currency);
  if (targetCommitment === null || exchange.from === exchange.to) return {};
  const { amount, used, needed } = openIn(targetCommitment, asOf, exchange);
  return {
    converted: {
      targetCommitment: toDecimalString(amount),
      openAt: ratesSaid(used),
      ...(needed.length === 0 ? {} : { ratesMissing: ratesMissing(needed) }),
    },
  };
}

/** The fit of one opportunity against a book already read. */
export function fitOf(book: FitBook, deal: FitDeal, thresholds: FitThresholds): OpportunityFit {
  const { asOf, positions } = book;
  const held = positions.filter((p) => p.row.isActive);

  // Shares of held NAV, as the Exposure tab takes them: over the positions that have a value, and
  // with them what is still owed on a sale.
  const marked = withValue(positions).filter((p) => p.summary.nav !== null);
  const navOf = (rows: typeof marked): Decimal =>
    rows.reduce((sum, p) => sum.plus(p.summary.nav ?? '0'), ZERO);
  const totalNav = marked.length === 0 ? null : navOf(marked);
  const shareOf = (belongs: (p: (typeof marked)[number]) => boolean): string | null =>
    totalNav === null || totalNav.isZero()
      ? null
      : toDecimalString(navOf(marked.filter(belongs)).div(totalNav));
  // What the record gives none for; a fund has none of its own, which is known (decision 0027).
  const unplaced = (of: 'sector' | 'geography'): string =>
    shareOf((p) => p.row[of] === null && p.row.dealType !== FUND_COMMITMENT_DEAL_TYPE) ?? '0';

  // The sponsor, as the sponsor page has it: every position with it, pooled, and its commitments.
  const withSponsor = positions.filter((p) => p.row.sponsorId === deal.sponsorId);
  const pooled = pooledPositionMetrics(withSponsor.map(figuresInput), asOf);
  const funds = new Set(
    book.commitments.filter((c) => c.sponsorId === deal.sponsorId).map((c) => c.sponsorFundId),
  );
  let commitment: FundCommitment = 'none';
  if (deal.sponsorFundId !== null && funds.has(deal.sponsorFundId)) commitment = 'fund';
  else if (funds.size > 0) commitment = 'otherFund';

  // Size against the held positions of the deal's own type: what each has paid in. A deal that
  // would be a fund commitment is set against what we commit to funds instead, the amounts of
  // the pooled commitments that have a position: a fund position's paid-in is a part of its
  // commitment drawn so far, which is another quantity (decision 0027).
  const toFund = deal.dealType === FUND_COMMITMENT_DEAL_TYPE;
  const ofType = toFund ? [] : held.filter((p) => p.row.dealType === deal.dealType);
  const compared = toFund ? book.commitments.filter((c) => c.positionId !== null) : [];
  const sizes = toFund
    ? compared.flatMap(
        (c) => openIn(c.amount, asOf, book.exchangeFrom(c.currency)).amount?.toFixed() ?? [],
      )
    : ofType.flatMap((p) => p.summary.invested ?? []);
  const typical = median(sizes);
  const medianPosition = toDecimalString(typical);
  const target = targetInBook(book, deal);
  const comparable =
    target.converted === undefined ? deal.targetCommitment : target.converted.targetCommitment;
  const isWaiting = (figure: 'value' | 'paid_in', rows: typeof held): number =>
    rows.filter((p) => waitsForARate(p.summary, figure)).length;
  const comparableWithoutRate = toFund
    ? compared.length - sizes.length
    : isWaiting('paid_in', ofType);
  const withoutRate = isWaiting('value', held);
  const sizeRatio =
    comparable === null || typical === null || typical.lte(ZERO)
      ? null
      : toDecimalString(D(comparable).div(typical));

  const inputs: OpportunityFit['inputs'] = {
    sponsorTier: book.tiers.get(deal.sponsorId) ?? null,
    sponsorPositions: withSponsor.length,
    sponsorMoic: pooled.grossMoic,
    sponsorCoverage: pooled.coverage,
    commitment,
    sector: deal.sector,
    sectorShare: deal.sector === null ? null : shareOf((p) => p.row.sector === deal.sector),
    sectorUnplaced: unplaced('sector'),
    sponsorShare: shareOf((p) => p.row.sponsorId === deal.sponsorId),
    geography: deal.geography,
    geographyShare:
      deal.geography === null ? null : shareOf((p) => p.row.geography === deal.geography),
    geographyUnplaced: unplaced('geography'),
    withoutValue: held.filter((p) => p.summary.nav === null).length - withoutRate,
    targetCommitment: deal.targetCommitment,
    currency: deal.currency,
    comparablePositions: sizes.length,
    comparableMissing: ofType.filter((p) => p.summary.payments === 'missing').length,
    medianPosition,
    sizeRatio,
    ...target,
    ...(withoutRate === 0 ? {} : { withoutRate }),
    ...(comparableWithoutRate === 0 ? {} : { comparableWithoutRate }),
  };

  const measures = dealFit(
    {
      sponsorTier: inputs.sponsorTier,
      sponsorMoic: inputs.sponsorMoic,
      commitment: inputs.commitment,
      sectorShare: inputs.sectorShare,
      sectorUnplaced: inputs.sectorUnplaced,
      sponsorShare: inputs.sponsorShare,
      geographyShare: inputs.geographyShare,
      geographyUnplaced: inputs.geographyUnplaced,
      targetCommitment: comparable,
      medianPosition,
    },
    thresholds,
  );

  return {
    opportunityId: deal.id,
    asOf,
    measures: measures.map((m) => ({
      key: m.key,
      score: toDecimalString(m.score),
      missing: m.missing,
    })),
    inputs,
    thresholds,
    calcVersion: CALC_VERSION,
  };
}
