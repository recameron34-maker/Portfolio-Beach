import { Controller, Get, Inject, Param, Query, Req } from '@nestjs/common';
import type { AdapterSet, Principal } from '@pb/adapters';
import type { CompanyDetail, CompanyList } from '@pb/contracts';
import { CurrentPrincipal } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { ADAPTERS } from '../common/tokens.js';
import { asOfOrToday, requireUuid } from '../common/validate.js';
import { CompaniesService } from './companies.service.js';

/**
 * Companies across our vehicles and the funds that hold them (docs/04 M9). Open to every role:
 * row-level security says which positions and which funds exist for whom.
 */
@Controller('api/v1/companies')
export class CompaniesController {
  constructor(
    private readonly service: CompaniesService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
  ) {}

  @Get()
  list(
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<CompanyList> {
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
  ): Promise<CompanyDetail> {
    requireUuid(id, 'Company not found');
    return this.service.detail(
      principal,
      req.id ?? 'unknown',
      id,
      asOfOrToday(query, this.adapters.clock),
    );
  }
}
