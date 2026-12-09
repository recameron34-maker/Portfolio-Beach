import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Req } from '@nestjs/common';
import type { AdapterSet, Principal } from '@pb/adapters';
import { weeklyIssueBody } from '@pb/contracts';
import type { WeeklyIssueDetail, WeeklyIssueList, WeeklyReport } from '@pb/contracts';
import { CurrentPrincipal, Roles } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { ADAPTERS } from '../common/tokens.js';
import { asOfOrToday, parseOrProblem } from '../common/validate.js';
import { ReportsService } from './reports.service.js';

@Controller('api/v1')
export class ReportsController {
  constructor(
    private readonly service: ReportsService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
  ) {}

  @Get('reports/weekly')
  weekly(
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<WeeklyReport> {
    return this.service.weekly(
      principal,
      req.id ?? 'unknown',
      asOfOrToday(query, this.adapters.clock),
    );
  }

  /**
   * Issue the report as the caller reads it (docs/18 section 23). The role mirrors the
   * contract's route; the machine refuses any other role again.
   */
  @Post('reports/weekly/issues')
  @Roles('operations')
  @HttpCode(201)
  issue(
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<WeeklyIssueDetail> {
    const parsed = parseOrProblem(weeklyIssueBody, body ?? {}, 'body');
    return this.service.issue(
      principal,
      req.id ?? 'unknown',
      parsed.asOf ?? this.adapters.clock.today(),
    );
  }

  @Get('reports/weekly/issues')
  issues(
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<WeeklyIssueList> {
    return this.service.issues(principal, req.id ?? 'unknown');
  }

  @Get('reports/weekly/issues/:id')
  issued(
    @Param('id') id: string,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<WeeklyIssueDetail> {
    return this.service.detail(principal, req.id ?? 'unknown', id);
  }
}
