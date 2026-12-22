import type {
  CommitmentAccount,
  CommitmentAccountInput,
  IsoDate,
  PoolCoverage,
  PooledFigures,
  PositionOnDate,
  PositionOnDateInput,
  ReportedFacts,
  StatedFacts,
} from '../index.js';
import {
  commitmentAccount,
  movedBetween,
  poolCoverage,
  pooledFigures,
  pooledOnDate,
  positionOnDate,
  reportedAsItTravels,
  statedAsItTravels,
  toDecimalString,
} from '../index.js';

/*
 * The answers of docs/08 sections 2 and 18 as they travel, for a golden file and for the random
 * cases the Python twin recomputes: one rendering, so that both ask for the same things.
 */

type Position = Omit<PositionOnDateInput, 'asOf'>;

/** Positions by name, and what is asked of them. */
export interface StatedQuestions {
  positions: Record<string, Position>;
  cases: readonly { position: string; asOf: IsoDate }[];
  pools: readonly { positions: readonly string[]; asOf: IsoDate }[];
  accounts: readonly CommitmentAccountInput[];
}

export interface StatedAnswers {
  cases: (PooledFigures &
    Pick<PositionOnDate, 'payments' | 'missing' | 'shortOf'> & {
      firstContributionDate: IsoDate | null;
      stated: StatedFacts | null;
      reported: ReportedFacts | null;
    })[];
  pools: (PooledFigures & { coverage: PoolCoverage | null })[];
  accounts: CommitmentAccount[];
}

function named(positions: Record<string, Position>, name: string): Position {
  const position = positions[name];
  if (position === undefined) throw new Error(`no position is named ${name}`);
  return position;
}

/** Each position on its day, each pool and each commitment. */
export function statedAnswers(asked: StatedQuestions): StatedAnswers {
  const on = (name: string, asOf: IsoDate): PositionOnDate =>
    positionOnDate({ ...named(asked.positions, name), asOf });
  return {
    cases: asked.cases.map(({ position, asOf }) => {
      const held = on(position, asOf);
      return {
        ...pooledFigures(pooledOnDate([held])),
        payments: held.payments,
        missing: held.missing,
        shortOf: held.shortOf,
        firstContributionDate: held.totals.firstContributionDate,
        stated: statedAsItTravels(held.stated),
        reported: reportedAsItTravels(held.reported),
      };
    }),
    pools: asked.pools.map(({ positions, asOf }) => {
      const held = positions.map((name) => on(name, asOf));
      return { ...pooledFigures(pooledOnDate(held)), coverage: poolCoverage(held) };
    }),
    accounts: asked.accounts.map((account) => commitmentAccount(account)),
  };
}

/** The same of positions that were sold, and what moved between two days (rule 18.10). */
export interface SaleQuestions extends StatedQuestions {
  moves: readonly { position: string; from: IsoDate | null; to: IsoDate }[];
}

export interface SaleAnswers extends StatedAnswers {
  moves: { paidIn: string | null; received: string | null; hasMoved: boolean }[];
}

export function afterASaleAnswers(asked: SaleQuestions): SaleAnswers {
  return {
    ...statedAnswers(asked),
    moves: asked.moves.map(({ position, from, to }) => {
      const { paidIn, received, hasMoved } = movedBetween(
        named(asked.positions, position),
        from,
        to,
      );
      return { paidIn: toDecimalString(paidIn), received: toDecimalString(received), hasMoved };
    }),
  };
}
