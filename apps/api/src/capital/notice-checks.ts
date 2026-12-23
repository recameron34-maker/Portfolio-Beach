import { and, eq, inArray, or } from 'drizzle-orm';
import { statementTieTolerance } from '@pb/calc';
import type { CapitalNoticeCheck, CapitalNoticePage, CapitalNoticeRow } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { isSettled, isToBePaid, isToReview, noticeChecks, whatStandsOut } from '@pb/workflows';
import type { NoticeAccount, NoticeCheck, NoticeCheckSettings } from '@pb/workflows';
import { loadAccounts } from '../against-record/load.js';
import type { LoadedAccount } from '../against-record/load.js';
import { configDecimal, configInteger } from '../common/definitions.js';
import { suggestionSettingsOf } from '../suggestions/settings.js';
import { checkSays } from './check-words.js';

/*
 * What stands out about a notice before it is paid, over the database (docs/18 section 3, decision
 * 0041 D41). The rule is that of @pb/workflows (controls-notice.ts); here is what it reads, as the
 * person who asks may see it: an account behind a wall, or of a client the person has no part in,
 * is neither counted nor named (SEC-5.2, SEC-5.3). Nothing of it is stored: a check answers from
 * the record as it stands, so it is gone once the notice that was missing is on record.
 */

/** What config/definitions.json says of the checks (rule 9). */
export function noticeCheckSettingsOf(definitions: {
  capitalActivity?: unknown;
}): NoticeCheckSettings {
  const capital = (definitions.capitalActivity ?? {}) as Record<string, unknown>;
  return {
    sameCallDays: configInteger(capital.sameCallDays, 'capitalActivity.sameCallDays'),
    shareTolerance: configDecimal(
      capital.noticeShareTolerance,
      'capitalActivity.noticeShareTolerance',
    ).toFixed(),
    // A notice gives its amount to the cent, or rounded to a whole unit of its currency.
    tieTolerance: statementTieTolerance(['USD'], suggestionSettingsOf(definitions)).toFixed(),
  };
}

/** What the register says of a notice that is asked about. */
type Asked = Pick<
  CapitalNoticeRow,
  | 'id'
  | 'state'
  | 'noticeType'
  | 'issueDate'
  | 'dueDate'
  | 'amount'
  | 'currency'
  | 'split'
  | 'investmentId'
  | 'commitmentId'
  | 'settledAmount'
>;

/** What the checks say of each notice whose money has not moved, by its id. */
export async function checkNotices(
  tx: Tx,
  definitions: { capitalActivity?: unknown },
  asOf: string,
  notices: readonly Asked[],
): Promise<Map<string, NoticeCheck[]>> {
  const open = notices.filter(
    ({ state, settledAmount }) => isToBePaid(state) && settledAmount === null,
  );
  if (open.length === 0) return new Map();
  const settings = noticeCheckSettingsOf(definitions);
  const accountOf = await loadHeld(tx, asOf, open);
  return new Map(
    open.flatMap((notice) => {
      const held = accountOf(notice);
      if (held === null) return [];
      const { own, others, agreed } = held;
      const { split, state: _state, ...facts } = notice;
      const checks = noticeChecks(
        {
          notice: { ...facts, isPaid: false },
          parts: Object.values(split),
          own,
          others,
          ...(agreed === undefined ? {} : { agreed }),
        },
        settings,
      );
      return [[notice.id, checks]];
    }),
  );
}

/** The checks as the page shows them: what stands out first, then what is not known. */
export const checksShown = (
  checks: readonly NoticeCheck[],
  notice: Pick<Asked, 'noticeType' | 'dueDate'>,
): CapitalNoticeCheck[] =>
  (['stands_out', 'not_known', 'fits'] as const).flatMap((answer) =>
    checks
      .filter((check) => check.answer === answer)
      .map((check) => ({ rule: check.rule, answer, says: checkSays(check, notice) })),
  );

/** The notices among these that nobody has reviewed and that something stands out about. */
export async function noticesToCheck(
  tx: Tx,
  definitions: { capitalActivity?: unknown },
  asOf: string,
  notices: readonly Asked[],
): Promise<CapitalNoticePage['toCheck']> {
  const waiting = new Map(
    notices.filter(({ state }) => isToReview(state)).map((notice) => [notice.id, notice]),
  );
  const checked = await checkNotices(tx, definitions, asOf, [...waiting.values()]);
  return [...checked]
    .map(([id, checks]) => ({ id, count: whatStandsOut(checks).length }))
    .filter(({ count }) => count > 0);
}

/* ---- What is on record of the accounts ---- */

interface Held {
  own: Omit<NoticeAccount, 'committed'> & { committed: string | null };
  others: NoticeAccount[];
  /** The days its fund's agreement gives; left out where the notice is of no fund. */
  agreed: number | null | undefined;
}

/** The accounts of the funds these notices are of, and the positions of the rest. */
async function loadHeld(
  tx: Tx,
  asOf: string,
  notices: readonly Asked[],
): Promise<(notice: Asked) => Held | null> {
  const [c, f] = [schema.commitment, schema.sponsorFund];
  const ids = (of: 'commitmentId' | 'investmentId'): string[] => [
    ...new Set(notices.flatMap((notice) => notice[of] ?? [])),
  ];
  const [commitmentIds, investmentIds] = [ids('commitmentId'), ids('investmentId')];
  if (commitmentIds.length + investmentIds.length === 0) return () => null;
  const named = or(
    ...(commitmentIds.length === 0 ? [] : [inArray(c.id, commitmentIds)]),
    ...(investmentIds.length === 0 ? [] : [inArray(c.positionId, investmentIds)]),
  );
  const funds = tx.selectDistinct({ id: c.sponsorFundId }).from(c).where(named);
  const commitments = await tx
    .select({
      id: c.id,
      positionId: c.positionId,
      currency: c.currency,
      fundId: c.sponsorFundId,
      agreed: f.noticeDays,
    })
    .from(c)
    .innerJoin(f, eq(f.id, c.sponsorFundId))
    .where(inArray(c.sponsorFundId, funds));

  /** Each commitment by the account it is kept under: its position, or itself. */
  const under = new Map(commitments.map((one) => [one.positionId ?? one.id, one]));
  const accountOfCommitment = new Map(commitments.map((one) => [one.id, one.positionId ?? one.id]));
  const loaded = await loadAccounts(tx, asOf, [...new Set([...investmentIds, ...under.keys()])]);
  const paid = await paidAmong(tx, loaded);
  const accounts = new Map(
    loaded.map((account): [string, Held['own']] => [
      account.id,
      {
        name: nameOf(account),
        committed: account.committed,
        began: account.began,
        flows: account.flows,
        statements: account.statements,
        notices: account.notices.map(({ state, ...notice }) => ({
          ...notice,
          isPaid: isSettled(state) || paid.has(notice.id),
        })),
      },
    ]),
  );

  return ({ investmentId, commitmentId, currency }) => {
    const id = investmentId ?? accountOfCommitment.get(commitmentId ?? '');
    const account = accounts.get(id ?? '');
    if (id === undefined || account === undefined) return null;
    const commitment = under.get(id);
    // Two amounts in different currencies say nothing of each other.
    const isAlike = (one: { currency: string } | undefined): boolean => one?.currency === currency;
    return {
      own: isAlike(commitment) ? account : { ...account, committed: null },
      others: [...under]
        .filter(([other, one]) => other !== id && one.fundId === commitment?.fundId && isAlike(one))
        .flatMap(([other]) => {
          const beside = accounts.get(other);
          const committed = beside?.committed ?? null;
          return beside === undefined || committed === null ? [] : [{ ...beside, committed }];
        }),
      agreed: commitment?.agreed,
    };
  };
}

/** What a sentence calls an account of ours in a fund. */
const nameOf = ({ about: { vehicleName, clientName } }: LoadedAccount): string =>
  clientName === null ? vehicleName : `${vehicleName} (${clientName})`;

/** Of the notices of these accounts that are open, those a payment on record names. */
async function paidAmong(tx: Tx, accounts: readonly LoadedAccount[]): Promise<Set<string>> {
  const flow = schema.cashFlow;
  const open = accounts.flatMap(({ notices }) =>
    notices.filter(({ state }) => !isSettled(state)).map(({ id }) => id),
  );
  if (open.length === 0) return new Set();
  const rows = await tx
    .selectDistinct({ id: flow.sourceNoticeId })
    .from(flow)
    .where(and(inArray(flow.sourceNoticeId, open), eq(flow.status, 'record_status.approved')));
  return new Set(rows.flatMap(({ id }) => id ?? []));
}
