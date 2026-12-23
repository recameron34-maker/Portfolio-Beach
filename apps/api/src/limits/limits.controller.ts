import { Controller, Get, Inject, Param, Query, Req } from '@nestjs/common';
import type { AdapterSet, Principal } from '@pb/adapters';
import type { DealLimits, LimitList } from '@pb/contracts';
import { ALL_CLIENT_ROLES, limitListQuery } from '@pb/contracts';
import { CurrentPrincipal, Roles } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { ADAPTERS } from '../common/tokens.js';
import { asOfOrToday, parseOrProblem, requireUuid } from '../common/validate.js';
import { NOT_FOUND } from '../pipeline/rows.js';
import { LimitsService } from './limits.service.js';

/**
 * The limits of vehicles and clients (docs/08 rule 27.5). Open to every role as the list of clients
 * is: row-level security says whose limits there are for whom (SEC-5.2). What a deal would do to
 * them is worked out over every client of a vehicle, so it is for those who read every client.
 */
@Controller('api/v1')
export class LimitsController {
  constructor(
    private readonly service: LimitsService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
  ) {}

  @Get('limits')
  list(
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<LimitList> {
    const { asOf, ...of } = parseOrProblem(limitListQuery, query, 'query');
    return this.service.list(principal, req.id ?? 'unknown', {
      ...of,
      asOf: asOf ?? this.adapters.clock.today(),
    });
  }

  @Get('opportunities/:id/limits')
  @Roles(...ALL_CLIENT_ROLES)
  ofDeal(
    @Param('id') id: string,
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<DealLimits> {
    requireUuid(id, NOT_FOUND);
    return this.service.ofDeal(
      principal,
      req.id ?? 'unknown',
      id,
      asOfOrToday(query, this.adapters.clock),
    );
  }
}
