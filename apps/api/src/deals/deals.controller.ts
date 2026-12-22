import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  StreamableFile,
} from '@nestjs/common';
import type { Principal } from '@pb/adapters';
import {
  asOfQuery,
  backgroundCheckBody,
  backgroundCheckCommandBody,
  closingConfirmBody,
  closingMonthQuery,
  committeeBody,
  conflictCheckBody,
  dealFollowUpBody,
  decisionQuery,
  icVoteBody,
  offerLogQuery,
  paperBody,
  paperDraftQuery,
  paperPartBody,
  splitBody,
  splitCommandBody,
} from '@pb/contracts';
import type {
  ClosingMonth,
  ComingBackList,
  Committee,
  DealDossier,
  DecisionList,
  OfferLog,
  TeamList,
} from '@pb/contracts';
import { CurrentPrincipal, Roles } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { attachment } from '../common/attachment.js';
import { parseOrProblem } from '../common/validate.js';
import { DealListsService } from './deal-lists.service.js';
import { DealsService } from './deals.service.js';

/**
 * What stands beside a deal, and what is learned from all of them (docs/04 M5, docs/18 section 4,
 * decision 0041 D33): the role lists mirror the contract's route table (packages/contracts
 * routes-deals.ts); each machine refuses a role per transition again, and row-level security hides
 * what the caller may not see.
 */
const READ_ROLES = [
  'viewer',
  'deal_team',
  'operations',
  'approver',
  'investor_relations',
  'auditor',
] as const;
const VOTING_ROLES = ['deal_team', 'operations', 'approver', 'investor_relations'] as const;
const WRITES = ['deal_team', 'approver'] as const;

const idOf = (req: RequestWithPrincipal): string => req.id ?? 'unknown';

@Controller('api/v1')
export class DealsController {
  constructor(
    private readonly deals: DealsService,
    private readonly lists: DealListsService,
  ) {}

  @Get('opportunities/:id/dossier')
  @Roles(...READ_ROLES)
  dossier(
    @Param('id') id: string,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<DealDossier> {
    return this.deals.dossier(principal, idOf(req), id);
  }

  @Post('opportunities/:id/follow-ups')
  @Roles(...WRITES)
  @HttpCode(201)
  followUp(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<DealDossier> {
    const parsed = parseOrProblem(dealFollowUpBody, body, 'body');
    return this.deals.followUp(principal, idOf(req), id, parsed);
  }

  @Post('opportunities/:id/conflict-checks')
  @Roles('approver')
  @HttpCode(201)
  conflictCheck(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<DealDossier> {
    const parsed = parseOrProblem(conflictCheckBody, body, 'body');
    return this.deals.conflictCheck(principal, idOf(req), id, parsed);
  }

  @Post('opportunities/:id/votes')
  @Roles(...VOTING_ROLES)
  @HttpCode(201)
  vote(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<DealDossier> {
    const parsed = parseOrProblem(icVoteBody, body, 'body');
    return this.deals.vote(principal, idOf(req), id, parsed);
  }

  @Post('opportunities/:id/splits')
  @Roles('deal_team', 'operations')
  @HttpCode(201)
  split(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<DealDossier> {
    const parsed = parseOrProblem(splitBody, body, 'body');
    return this.deals.split(principal, idOf(req), id, parsed);
  }

  @Post('opportunities/:id/splits/:splitId/commands')
  @Roles('deal_team', 'operations', 'approver')
  @HttpCode(200)
  splitCommand(
    @Param('id') id: string,
    @Param('splitId') splitId: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<DealDossier> {
    const parsed = parseOrProblem(splitCommandBody, body, 'command');
    return this.deals.splitCommand(principal, idOf(req), id, splitId, parsed);
  }

  @Post('opportunities/:id/background-checks')
  @Roles(...WRITES)
  @HttpCode(201)
  backgroundCheck(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<DealDossier> {
    const parsed = parseOrProblem(backgroundCheckBody, body, 'body');
    return this.deals.backgroundCheck(principal, idOf(req), id, parsed);
  }

  @Post('opportunities/:id/background-checks/:checkId/commands')
  @Roles(...WRITES)
  @HttpCode(200)
  backgroundCheckCommand(
    @Param('id') id: string,
    @Param('checkId') checkId: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<DealDossier> {
    const parsed = parseOrProblem(backgroundCheckCommandBody, body, 'command');
    return this.deals.backgroundCheckCommand(principal, idOf(req), id, checkId, parsed);
  }

  @Put('opportunities/:id/paper-parts/:part')
  @Roles(...WRITES)
  @HttpCode(200)
  paperPart(
    @Param('id') id: string,
    @Param('part') part: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<DealDossier> {
    const parsed = parseOrProblem(paperPartBody, body, 'body');
    return this.deals.paperPart(principal, idOf(req), id, part, parsed);
  }

  @Post('opportunities/:id/papers')
  @Roles(...WRITES)
  @HttpCode(201)
  sendPaper(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<DealDossier> {
    const { kind } = parseOrProblem(paperBody, body, 'body');
    return this.deals.sendPaper(principal, idOf(req), id, kind);
  }

  @Get('opportunities/:id/papers/draft')
  @Roles(...READ_ROLES)
  async draft(
    @Param('id') id: string,
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<StreamableFile> {
    const { kind } = parseOrProblem(paperDraftQuery, query, 'query');
    return attachment(await this.deals.draft(principal, idOf(req), id, kind));
  }

  @Get('opportunities/:id/papers/:paperId/file')
  @Roles(...READ_ROLES)
  async paperFile(
    @Param('id') id: string,
    @Param('paperId') paperId: string,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<StreamableFile> {
    return attachment(await this.deals.paperFile(principal, idOf(req), id, paperId));
  }

  @Get('opportunities/:id/ic-decisions/:decisionId/minute')
  @Roles(...READ_ROLES)
  async minute(
    @Param('id') id: string,
    @Param('decisionId') decisionId: string,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<StreamableFile> {
    return attachment(await this.deals.minute(principal, idOf(req), id, decisionId));
  }

  @Get('deals/offers')
  @Roles(...READ_ROLES)
  offers(
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<OfferLog> {
    return this.lists.offers(principal, idOf(req), parseOrProblem(offerLogQuery, query, 'query'));
  }

  @Get('deals/decisions')
  @Roles(...READ_ROLES)
  decisions(
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<DecisionList> {
    const q = parseOrProblem(decisionQuery, query, 'query');
    return this.lists.decisions(principal, idOf(req), q);
  }

  @Get('deals/coming-back')
  @Roles(...READ_ROLES)
  comingBack(
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<ComingBackList> {
    const { asOf } = parseOrProblem(asOfQuery, query, 'query');
    return this.lists.comingBack(principal, idOf(req), asOf);
  }

  @Get('deals/team')
  @Roles(...READ_ROLES)
  team(
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<TeamList> {
    return this.lists.team(principal, idOf(req));
  }

  @Get('committee')
  @Roles(...READ_ROLES)
  committee(
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<Committee> {
    return this.lists.committee(principal, idOf(req));
  }

  @Put('committee')
  @Roles('approver')
  @HttpCode(200)
  setCommittee(
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<Committee> {
    const parsed = parseOrProblem(committeeBody, body, 'body');
    return this.lists.setCommittee(principal, idOf(req), parsed);
  }

  @Get('closings')
  @Roles(...READ_ROLES)
  closingMonth(
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<ClosingMonth> {
    const { month } = parseOrProblem(closingMonthQuery, query, 'query');
    return this.lists.closingMonth(principal, idOf(req), month);
  }

  @Post('closings/:id/confirmations')
  @Roles('operations', 'approver')
  @HttpCode(201)
  confirmClosing(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<ClosingMonth> {
    const parsed = parseOrProblem(closingConfirmBody, body, 'body');
    return this.lists.confirmClosing(principal, idOf(req), id, parsed);
  }

  @Get('closings/:id/memo')
  @Roles(...READ_ROLES)
  async closingMemo(
    @Param('id') id: string,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<StreamableFile> {
    return attachment(await this.lists.closingMemo(principal, idOf(req), id));
  }
}
