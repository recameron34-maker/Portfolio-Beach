import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { AdapterSet, Principal } from '@pb/adapters';
import type {
  BackgroundCheckBody,
  BackgroundCheckCommandBody,
  ConflictCheckBody,
  ConflictMatch,
  DealConflicts,
  DealDossier,
  DealFollowUpBody,
  IcVoteBody,
  DealPaperKind,
  PaperPartBody,
  SplitBody,
  SplitCommandBody,
} from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import type { KeptFile } from '../common/attachment.js';
import { ProblemError } from '../common/problem.js';
import { ADAPTERS, DEAL_PAPERS, DEFINITIONS } from '../common/tokens.js';
import { requireUuid } from '../common/validate.js';
import { DbService } from '../db/db.service.js';
import type { AuditWriter } from '../db/db.service.js';
import { castVote, loadCommittee, loadDealVotes } from '../pipeline/committee.js';
import { loadConflictGate } from '../pipeline/conflict-check.js';
import { fitThresholdsOf } from '../pipeline/fit.js';
import { icConditionTaskConfigOf } from '../pipeline/ic.js';
import { loadOffer } from '../pipeline/offer.js';
import { ENTITY, NOT_FOUND, loadOpportunities, lockOpportunity } from '../pipeline/rows.js';
import type { LoadedOpportunity } from '../pipeline/rows.js';
import {
  backgroundCheckRequired,
  conflictCheckRequired,
  quorumAboveOf,
  splitPolicyOf,
} from '../pipeline/settings.js';
import { answerSplit, loadDealSplit, sendSplit } from '../pipeline/split.js';
import { inBookCurrency } from '../portfolio/money.js';
import type { CurrencyDefinitions } from '../portfolio/money.js';
import { loadAnswers, loadFollowUps, recordFollowUp } from './answers.js';
import type { AnsweredDeal } from './answers.js';
import {
  backgroundCheckCommand,
  loadDealBackground,
  requestBackgroundCheck,
} from './background.js';
import { loadConflictMatches, loadDealConflicts, recordConflictCheck } from './conflicts.js';
import { loadEarlierFunds } from './funds.js';
import { loadMemory } from './memory.js';
import { minuteFile } from './minute.js';
import { loadCompanyNames, loadFundNames } from './names.js';
import type { NameIndex } from './names.js';
import { draftPaper, loadDealPapers, loadPaperFile, sendPaper, writePaperPart } from './papers.js';
import type { DealOnRecord, PaperRules } from './papers.js';
import type { DealPapersSet } from './settings.js';

/*
 * What stands beside a deal on its page, and what is said of it there (docs/04 M5, docs/18 section
 * 4, decision 0041 D33): the terms offered, what we know from before, conflicts, the committee's
 * votes, the split, background checks and the papers. Every command reads the deal under the
 * caller's own access first, holds its row while it writes, and answers with all of it again. A
 * deal the caller may not see is 404 everywhere.
 */

type Command = (tx: Tx, audit: AuditWriter, deal: LoadedOpportunity) => Promise<void>;

/** What a deal is compared with: every other deal the caller may see, and the names on record. */
interface Compared {
  deal: LoadedOpportunity;
  answers: AnsweredDeal[];
  companies: NameIndex;
  funds: NameIndex;
}

@Injectable()
export class DealsService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
    @Inject(DEFINITIONS)
    private readonly definitions: CurrencyDefinitions & { dealFit?: unknown; pipeline?: unknown },
    @Inject(DEAL_PAPERS) private readonly papers: DealPapersSet,
  ) {}

  private today(): string {
    return this.adapters.clock.today();
  }

  /** The time zone the days of the portal are counted in. */
  private get zone(): string {
    return this.adapters.clock.zone;
  }

  private rules(): PaperRules {
    return {
      ...this.papers,
      thresholds: fitThresholdsOf(this.definitions),
      conditionTasks: icConditionTaskConfigOf(this.definitions),
      asked: inBookCurrency(this.definitions),
    };
  }

  private async dealOf(tx: Tx, id: string): Promise<LoadedOpportunity> {
    const deal = (
      await loadOpportunities(tx, { zone: this.zone, where: eq(schema.opportunity.id, id) })
    )[0];
    if (deal === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
    return deal;
  }

  private async compared(tx: Tx, id: string): Promise<Compared> {
    const answers = await loadAnswers(tx, this.zone);
    const deal = answers.find((a) => a.deal.id === id)?.deal;
    if (deal === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
    return {
      deal,
      answers,
      companies: await loadCompanyNames(tx),
      funds: await loadFundNames(tx),
    };
  }

  private matchesOf(
    tx: Tx,
    { deal, answers, companies, funds }: Compared,
  ): Promise<ConflictMatch[]> {
    const others = answers.map((a) => a.deal);
    return loadConflictMatches(tx, deal, others, companies, funds, this.today());
  }

  /** The deal as its page and its papers read it. */
  private async read(
    tx: Tx,
    principal: Principal,
    id: string,
  ): Promise<DealOnRecord & { conflicts: DealConflicts }> {
    const asOf = this.today();
    const all = await this.compared(tx, id);
    const { deal, answers, companies, funds } = all;
    const isRequired = conflictCheckRequired(this.definitions);
    const matches = await this.matchesOf(tx, all);
    const conflicts = await loadDealConflicts(tx, id, matches, principal, isRequired);
    const { result } = await loadConflictGate(tx, deal, isRequired);
    return {
      asOf,
      zone: this.zone,
      deal,
      offer: await loadOffer(tx, id),
      memory: await loadMemory(
        tx,
        deal,
        answers,
        companies,
        funds,
        asOf,
        inBookCurrency(this.definitions),
      ),
      earlierFunds: await loadEarlierFunds(tx, deal, answers, asOf),
      split: await loadDealSplit(tx, deal, splitPolicyOf(this.definitions)),
      conflicts,
      conflict: result === null ? null : (conflicts.checks[0] ?? null),
    };
  }

  private async load(tx: Tx, principal: Principal, id: string): Promise<DealDossier> {
    const { asOf, deal, offer, memory, earlierFunds, split, conflicts } = await this.read(
      tx,
      principal,
      id,
    );
    return {
      opportunityId: id,
      dealName: deal.name,
      asOf,
      offer,
      askedAmount: deal.askedAmount,
      receivedAmount: deal.receivedAmount,
      followUps: (await loadFollowUps(tx, id)).get(id) ?? [],
      memory,
      earlierFunds,
      conflicts,
      committee: await loadCommittee(tx, quorumAboveOf(this.definitions)),
      votes: await loadDealVotes(tx, deal, principal),
      split,
      background: await loadDealBackground(
        tx,
        deal,
        principal,
        backgroundCheckRequired(this.definitions),
      ),
      papers: await loadDealPapers(tx, id, this.papers.config),
    };
  }

  async dossier(principal: Principal, requestId: string, id: string): Promise<DealDossier> {
    requireUuid(id, NOT_FOUND);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const dossier = await this.load(tx, principal, id);
      await audit({ action: 'opportunity.dossier.read', entity: ENTITY, entityId: id });
      return dossier;
    });
  }

  /** A command on a deal, with its row held so that no move of its stage passes by. */
  private say(
    principal: Principal,
    requestId: string,
    id: string,
    run: Command,
  ): Promise<DealDossier> {
    requireUuid(id, NOT_FOUND);
    return this.db.run(principal, requestId, async (tx, audit) => {
      await lockOpportunity(tx, id);
      await run(tx, audit, await this.dealOf(tx, id));
      return this.load(tx, principal, id);
    });
  }

  followUp(
    principal: Principal,
    requestId: string,
    id: string,
    body: DealFollowUpBody,
  ): Promise<DealDossier> {
    return this.say(principal, requestId, id, (tx, audit, deal) =>
      recordFollowUp(tx, audit, principal, deal, body, this.today()),
    );
  }

  conflictCheck(
    principal: Principal,
    requestId: string,
    id: string,
    body: ConflictCheckBody,
  ): Promise<DealDossier> {
    return this.say(principal, requestId, id, (tx, audit, deal) =>
      recordConflictCheck(
        tx,
        audit,
        principal,
        deal,
        body,
        conflictCheckRequired(this.definitions),
        async () => this.matchesOf(tx, await this.compared(tx, id)),
      ),
    );
  }

  /** A member may be somebody who changes no deal, so the vote takes the row its own way. */
  async vote(
    principal: Principal,
    requestId: string,
    id: string,
    body: IcVoteBody,
  ): Promise<DealDossier> {
    requireUuid(id, NOT_FOUND);
    return this.db.run(principal, requestId, async (tx, audit) => {
      await this.dealOf(tx, id);
      await castVote(tx, audit, id, body, principal);
      return this.load(tx, principal, id);
    });
  }

  split(
    principal: Principal,
    requestId: string,
    id: string,
    body: SplitBody,
  ): Promise<DealDossier> {
    return this.say(principal, requestId, id, (tx, audit, deal) =>
      sendSplit(tx, audit, principal, deal, body, splitPolicyOf(this.definitions)),
    );
  }

  splitCommand(
    principal: Principal,
    requestId: string,
    id: string,
    splitId: string,
    body: SplitCommandBody,
  ): Promise<DealDossier> {
    return this.say(principal, requestId, id, (tx, audit, deal) =>
      answerSplit(tx, audit, principal, deal, splitId, body, this.adapters.clock.now()),
    );
  }

  backgroundCheck(
    principal: Principal,
    requestId: string,
    id: string,
    body: BackgroundCheckBody,
  ): Promise<DealDossier> {
    return this.say(principal, requestId, id, (tx, audit, deal) =>
      requestBackgroundCheck(
        tx,
        audit,
        principal,
        deal,
        body,
        backgroundCheckRequired(this.definitions),
      ),
    );
  }

  backgroundCheckCommand(
    principal: Principal,
    requestId: string,
    id: string,
    checkId: string,
    body: BackgroundCheckCommandBody,
  ): Promise<DealDossier> {
    return this.say(principal, requestId, id, (tx, audit) =>
      backgroundCheckCommand(tx, audit, principal, id, checkId, body, this.today()),
    );
  }

  paperPart(
    principal: Principal,
    requestId: string,
    id: string,
    part: string,
    body: PaperPartBody,
  ): Promise<DealDossier> {
    return this.say(principal, requestId, id, (tx, audit) =>
      writePaperPart(tx, audit, id, part, body, this.papers.config),
    );
  }

  sendPaper(
    principal: Principal,
    requestId: string,
    id: string,
    kind: DealPaperKind,
  ): Promise<DealDossier> {
    return this.say(principal, requestId, id, async (tx, audit) =>
      sendPaper(tx, audit, principal, await this.read(tx, principal, id), kind, this.rules()),
    );
  }

  /** A file of a deal the caller can see; that it was opened is on record. */
  private file(
    principal: Principal,
    requestId: string,
    id: string,
    action: string,
    make: (tx: Tx) => Promise<KeptFile>,
    details: Record<string, unknown>,
  ): Promise<KeptFile> {
    requireUuid(id, NOT_FOUND);
    return this.db.run(principal, requestId, async (tx, audit) => {
      const file = await make(tx);
      await audit({ action, entity: ENTITY, entityId: id, details });
      return file;
    });
  }

  draft(
    principal: Principal,
    requestId: string,
    id: string,
    kind: DealPaperKind,
  ): Promise<KeptFile> {
    return this.file(
      principal,
      requestId,
      id,
      'paper.draft_download',
      async (tx) =>
        draftPaper(tx, principal, await this.read(tx, principal, id), kind, this.rules()),
      { kind },
    );
  }

  paperFile(
    principal: Principal,
    requestId: string,
    id: string,
    paperId: string,
  ): Promise<KeptFile> {
    return this.file(
      principal,
      requestId,
      id,
      'paper.file_download',
      async (tx) => {
        await this.dealOf(tx, id);
        return loadPaperFile(tx, id, paperId);
      },
      { paperId },
    );
  }

  minute(
    principal: Principal,
    requestId: string,
    id: string,
    decisionId: string,
  ): Promise<KeptFile> {
    return this.file(
      principal,
      requestId,
      id,
      'ic_decision.minute_download',
      async (tx) =>
        minuteFile(
          tx,
          await this.dealOf(tx, id),
          decisionId,
          this.papers.look,
          icConditionTaskConfigOf(this.definitions),
          this.zone,
        ),
      { decisionId },
    );
  }
}
