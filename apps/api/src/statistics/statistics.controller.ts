import { Body, Controller, Get, Headers, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { Principal } from '@pb/adapters';
import { statisticCommandBody, statisticProposalBody } from '@pb/contracts';
import type { ApprovedStatistic, StatisticRegister } from '@pb/contracts';
import { CurrentPrincipal, Roles } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { ifMatchVersions, withEtag } from '../common/row-version.js';
import { parseOrProblem } from '../common/validate.js';
import { StatisticsService } from './statistics.service.js';

/**
 * The approved statistics register (docs/18 section 21, decision 0031 D26). The role lists
 * mirror the contract's STATISTIC_ROUTES (routes-statistics.ts); the list answers 404 to anyone
 * who does not read the register, the state machine refuses a role per command again, and
 * row-level security decides what a caller reads. A proposal and a command answer the statistic,
 * with its row version as the ETag a command may send as If-Match.
 */
@Controller('api/v1')
export class StatisticsController {
  constructor(private readonly service: StatisticsService) {}

  @Get('approved-statistics')
  list(
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<StatisticRegister> {
    return this.service.list(principal, req.id ?? 'unknown');
  }

  @Post('approved-statistics')
  @Roles('investor_relations')
  @HttpCode(201)
  async propose(
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ApprovedStatistic> {
    const parsed = parseOrProblem(statisticProposalBody, body, 'body');
    return withEtag(res, await this.service.propose(principal, req.id ?? 'unknown', parsed));
  }

  @Post('approved-statistics/:id/commands')
  @Roles('approver')
  @HttpCode(200)
  async command(
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ApprovedStatistic> {
    const parsed = parseOrProblem(statisticCommandBody, body, 'command');
    return withEtag(
      res,
      await this.service.command(
        principal,
        req.id ?? 'unknown',
        id,
        parsed,
        ifMatchVersions(ifMatch),
      ),
    );
  }
}
