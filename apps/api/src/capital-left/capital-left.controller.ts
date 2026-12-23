import { Controller, Get, Inject, Param, Query, Req } from '@nestjs/common';
import type { AdapterSet, Principal } from '@pb/adapters';
import type { CapitalLeftDetail, CapitalLeftList } from '@pb/contracts';
import { ALL_CLIENT_ROLES } from '@pb/contracts';
import { CurrentPrincipal, Roles } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { ADAPTERS } from '../common/tokens.js';
import { asOfOrToday, requireUuid } from '../common/validate.js';
import { CapitalLeftService } from './capital-left.service.js';

/**
 * What each vehicle has left to invest (docs/08 rule 27.4). It is worked out from what every client
 * committed, so it is for those who read every client alone (SEC-5.2).
 */
@Controller('api/v1/capital-left')
@Roles(...ALL_CLIENT_ROLES)
export class CapitalLeftController {
  constructor(
    private readonly service: CapitalLeftService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
  ) {}

  @Get()
  list(
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<CapitalLeftList> {
    return this.service.list(
      principal,
      req.id ?? 'unknown',
      asOfOrToday(query, this.adapters.clock),
    );
  }

  @Get(':id')
  detail(
    @Param('id') id: string,
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<CapitalLeftDetail> {
    requireUuid(id, 'Vehicle not found');
    return this.service.detail(
      principal,
      req.id ?? 'unknown',
      id,
      asOfOrToday(query, this.adapters.clock),
    );
  }
}
