import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Req } from '@nestjs/common';
import type { AdapterSet, Principal } from '@pb/adapters';
import {
  asOfQuery,
  capitalStructureQuery,
  classListBody,
  securitiesAtMarkQuery,
} from '@pb/contracts';
import type {
  CapitalStructure,
  CompanyClasses,
  PositionSecurities,
  SecuritiesAtMark,
  SecuritiesPayoff,
  SecurityClassRead,
} from '@pb/contracts';
import { CurrentPrincipal, Roles } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { ADAPTERS } from '../common/tokens.js';
import { parseOrProblem, requireUuid } from '../common/validate.js';
import { SecuritiesService } from './securities.service.js';

/**
 * The reads of a position's securities (decision 0035, slices S9 and S9b), and a person's word on
 * whether the classes on record are all the company has (decision 0041, D21). The role lists mirror the
 * contract's SECURITIES_ROUTES (routes-securities.ts): the working roles read the records, and
 * row-level security decides which positions and classes a caller sees. A malformed id is simply
 * not found: existence is never revealed, and the database never sees garbage.
 */
@Controller('api/v1')
export class SecuritiesController {
  constructor(
    private readonly service: SecuritiesService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
  ) {}

  @Get('investments/:id/securities')
  @Roles('operations', 'deal_team', 'approver', 'auditor')
  holdings(
    @Param('id') id: string,
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<PositionSecurities> {
    requireUuid(id, 'Investment not found');
    const { asOf } = parseOrProblem(asOfQuery, query, 'query');
    return this.service.holdings(
      principal,
      req.id ?? 'unknown',
      id,
      asOf ?? this.adapters.clock.today(),
    );
  }

  @Get('investments/:id/securities/payoff')
  @Roles('operations', 'deal_team', 'approver', 'auditor')
  payoff(
    @Param('id') id: string,
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<SecuritiesPayoff> {
    requireUuid(id, 'Investment not found');
    const { asOf } = parseOrProblem(asOfQuery, query, 'query');
    return this.service.payoff(
      principal,
      req.id ?? 'unknown',
      id,
      asOf ?? this.adapters.clock.today(),
    );
  }

  @Get('investments/:id/securities/at-mark')
  @Roles('operations', 'deal_team', 'approver', 'auditor')
  atMark(
    @Param('id') id: string,
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<SecuritiesAtMark> {
    requireUuid(id, 'Investment not found');
    const { periodEnd } = parseOrProblem(securitiesAtMarkQuery, query, 'query');
    return this.service.atMark(
      principal,
      req.id ?? 'unknown',
      id,
      periodEnd,
      this.adapters.clock.today(),
    );
  }

  @Get('investments/:id/capital-structure')
  @Roles('operations', 'deal_team', 'approver', 'auditor')
  capitalStructure(
    @Param('id') id: string,
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<CapitalStructure> {
    requireUuid(id, 'Investment not found');
    const { asOf, value, withoutRights } = parseOrProblem(capitalStructureQuery, query, 'query');
    return this.service.capitalStructure(
      principal,
      req.id ?? 'unknown',
      id,
      asOf ?? this.adapters.clock.today(),
      { value: value ?? null, leaveRightsOut: withoutRights === 'true' },
    );
  }

  @Post('investments/:id/securities/class-list')
  @HttpCode(200)
  @Roles('operations', 'deal_team', 'approver')
  sayClassList(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<CompanyClasses> {
    requireUuid(id, 'Investment not found');
    const said = parseOrProblem(classListBody, body, 'body');
    return this.service.sayClassList(principal, req.id ?? 'unknown', id, said);
  }

  @Get('security-classes/:id')
  @Roles('operations', 'deal_team', 'approver', 'auditor')
  securityClass(
    @Param('id') id: string,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<SecurityClassRead> {
    requireUuid(id, 'Security class not found');
    return this.service.securityClass(principal, req.id ?? 'unknown', id);
  }
}
