import { Inject, Injectable } from '@nestjs/common';
import { and, eq, ne } from 'drizzle-orm';
import type { AdapterSet, Principal } from '@pb/adapters';
import type {
  ClosingChecklist,
  ClosingConfirmBody,
  ClosingMonth,
  ComingBackList,
  Committee,
  CommitteeBody,
  DecisionList,
  DecisionQuery,
  OfferLog,
  OfferLogQuery,
  TeamList,
} from '@pb/contracts';
import { SYSTEM_USER_ID, schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { CLOSING_ENTITY } from '../closing/summary.js';
import type { KeptFile } from '../common/attachment.js';
import { ADAPTERS, CLOSING_CHECKLIST, DEAL_PAPERS, DEFINITIONS } from '../common/tokens.js';
import { DbService } from '../db/db.service.js';
import { loadCommittee, setCommittee } from '../pipeline/committee.js';
import { comingBackMonthsOf, quorumAboveOf } from '../pipeline/settings.js';
import { loadAnswers } from './answers.js';
import type { AnsweredDeal } from './answers.js';
import { closingMemo } from './closing-memo.js';
import { confirmClosing, loadClosingMonth } from './closings.js';
import { loadDecisions } from './decisions.js';
import { loadComingBack } from './funds.js';
import { loadOfferLog } from './offers.js';
import type { DealPapersSet } from './settings.js';

/*
 * What is learned from all the deals together (docs/04 M5 and M8, decision 0041 D33): the log of
 * offers, every decision, the funds that come back, who sits on the committee, and the closings of
 * a month. Each list holds the deals the caller may see and says nothing of any other.
 */

@Injectable()
export class DealListsService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
    @Inject(DEFINITIONS) private readonly definitions: { pipeline?: unknown },
    @Inject(CLOSING_CHECKLIST) private readonly checklist: ClosingChecklist,
    @Inject(DEAL_PAPERS) private readonly papers: DealPapersSet,
  ) {}

  private answers(tx: Tx): Promise<AnsweredDeal[]> {
    return loadAnswers(tx, this.adapters.clock.zone);
  }

  offers(principal: Principal, requestId: string, query: OfferLogQuery): Promise<OfferLog> {
    return this.db.run(principal, requestId, async (tx) =>
      loadOfferLog(tx, await this.answers(tx), query),
    );
  }

  decisions(principal: Principal, requestId: string, query: DecisionQuery): Promise<DecisionList> {
    return this.db.run(principal, requestId, async (tx) =>
      loadDecisions(tx, await this.answers(tx), query, this.adapters.clock.zone),
    );
  }

  comingBack(
    principal: Principal,
    requestId: string,
    asOf: string | undefined,
  ): Promise<ComingBackList> {
    return this.db.run(principal, requestId, async (tx) =>
      loadComingBack(
        tx,
        await this.answers(tx),
        asOf ?? this.adapters.clock.today(),
        comingBackMonthsOf(this.definitions),
      ),
    );
  }

  /** The people who work here now, without the one who stands for the system itself. */
  team(principal: Principal, requestId: string): Promise<TeamList> {
    const u = schema.appUser;
    return this.db.run(principal, requestId, async (tx) => ({
      items: await tx
        .select({ id: u.id, name: u.displayName })
        .from(u)
        .where(and(eq(u.isActive, true), ne(u.id, SYSTEM_USER_ID)))
        .orderBy(u.displayName, u.id),
    }));
  }

  committee(principal: Principal, requestId: string): Promise<Committee> {
    return this.db.run(principal, requestId, (tx) =>
      loadCommittee(tx, quorumAboveOf(this.definitions)),
    );
  }

  setCommittee(principal: Principal, requestId: string, body: CommitteeBody): Promise<Committee> {
    const share = quorumAboveOf(this.definitions);
    return this.db.run(principal, requestId, async (tx, audit) => {
      await setCommittee(tx, audit, body, principal.userId, share);
      return loadCommittee(tx, share);
    });
  }

  closingMonth(
    principal: Principal,
    requestId: string,
    month: string | undefined,
  ): Promise<ClosingMonth> {
    return this.db.run(principal, requestId, (tx) =>
      loadClosingMonth(tx, month, this.adapters.clock.today()),
    );
  }

  confirmClosing(
    principal: Principal,
    requestId: string,
    id: string,
    body: ClosingConfirmBody,
  ): Promise<ClosingMonth> {
    return this.db.run(principal, requestId, async (tx, audit) =>
      loadClosingMonth(
        tx,
        await confirmClosing(tx, audit, principal, id, body),
        this.adapters.clock.today(),
      ),
    );
  }

  closingMemo(principal: Principal, requestId: string, id: string): Promise<KeptFile> {
    return this.db.run(principal, requestId, async (tx, audit) => {
      const file = await closingMemo(
        tx,
        principal,
        id,
        this.checklist,
        this.papers.look,
        this.adapters.clock,
      );
      await audit({ action: 'closing.memo_download', entity: CLOSING_ENTITY, entityId: id });
      return file;
    });
  }
}
