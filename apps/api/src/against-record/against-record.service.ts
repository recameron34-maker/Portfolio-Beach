import { Inject, Injectable } from '@nestjs/common';
import type { Principal } from '@pb/adapters';
import type { CheckedStatement, StatementsAgainstRecord } from '@pb/contracts';
import { ProblemError } from '../common/problem.js';
import { DEFINITIONS } from '../common/tokens.js';
import { DbService } from '../db/db.service.js';
import type { StatementRow } from '../portfolio/statements.js';
import { suggestionSettingsOf } from '../suggestions/settings.js';
import { answered, countOfDiffering, inOrder, checkLines } from './lines.js';
import type { CheckTolerances } from './lines.js';
import { loadAccounts, loadPapers } from './load.js';
import type { LoadedAccount } from './load.js';

/*
 * A statement against our record (docs/04 M1, docs/08 section 28, decision 0041 D41): of every
 * account the caller can see the latest approved statement by a date, or every one of one account,
 * line by line beside what our own record gives. A read: nothing is corrected, and the one figure
 * that no record of ours gives stays open and says what is missing.
 */

@Injectable()
export class AgainstRecordService {
  constructor(
    private readonly db: DbService,
    @Inject(DEFINITIONS) private readonly definitions: unknown,
  ) {}

  async read(
    principal: Principal,
    requestId: string,
    { asOf, account }: { asOf: string; account: string | null },
  ): Promise<StatementsAgainstRecord> {
    const tolerances = suggestionSettingsOf(this.definitions);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const accounts = await loadAccounts(tx, asOf, account === null ? null : [account]);
      if (account !== null && accounts.length === 0)
        throw new ProblemError(404, 'not-found', 'No such position or commitment');
      const checked = accounts.flatMap((one) =>
        checkedOf(one, asOf, tolerances).slice(0, account === null ? 1 : undefined),
      );
      const papers = await loadPapers(
        tx,
        checked.map(({ statementId }) => statementId),
      );
      await audit({ action: 'statement_check.read', entity: 'mon.position_statement' });
      // Naming a client's own account is a read of its commitment (SEC-11.1).
      if (accounts.some(({ about }) => about.clientName !== null))
        await audit({ action: 'commitment.read', entity: 'core.commitment' });
      const items = checked.map((one) => ({ ...one, paper: papers.get(one.statementId) ?? null }));
      return {
        asOf,
        accounts: accounts.length,
        // What a person has to look at comes first; the sort is stable, so the rest keeps its order.
        items: account === null ? items.sort((a, b) => rank(a) - rank(b)) : items,
      };
    });
  }
}

/** The ones that differ, then those the record cannot say all of, then the rest. */
const rank = ({ differs, lines }: Pick<CheckedStatement, 'differs' | 'lines'>): number =>
  differs > 0 ? 0 : lines.some(({ answer }) => answer === 'not_compared') ? 1 : 2;

/** The statements of an account by a date that give a line to compare, the newest first. */
export function checkedOf(
  account: LoadedAccount,
  asOf: string,
  tolerances: CheckTolerances,
): Omit<CheckedStatement, 'paper'>[] {
  const by = inOrder(account.statements.filter((said) => said.asOf <= asOf));
  const found = by.flatMap((said: StatementRow) => {
    const checks = checkLines(said, account, tolerances);
    return checks.length === 0 ? [] : [{ said, checks }];
  });
  return found.map(({ said, checks }) => ({
    statementId: said.id,
    ...account.about,
    asOf: said.asOf,
    periodStart: said.periodStart,
    source: said.source,
    currency: said.currency,
    lines: answered(checks, said.source),
    differs: countOfDiffering(checks),
    others: found.length - 1,
  }));
}
