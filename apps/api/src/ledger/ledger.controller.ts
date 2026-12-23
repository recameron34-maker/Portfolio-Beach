import { Controller, Get, Query, Req } from '@nestjs/common';
import type { Principal } from '@pb/adapters';
import { cashFlowListQuery } from '@pb/contracts';
import type { CashFlowPage } from '@pb/contracts';
import { CurrentPrincipal } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { parseOrProblem } from '../common/validate.js';
import { LedgerService } from './ledger.service.js';

/**
 * Every payment on record in one list (docs/04 M16). Open to every role: row-level security says
 * which payments exist for whom, each read where its position or its commitment is.
 */
@Controller('api/v1/cash-flows')
export class LedgerController {
  constructor(private readonly service: LedgerService) {}

  @Get()
  list(
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<CashFlowPage> {
    return this.service.list(
      principal,
      req.id ?? 'unknown',
      parseOrProblem(cashFlowListQuery, query, 'query'),
    );
  }
}
