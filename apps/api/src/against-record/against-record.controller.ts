import { Controller, Get, Inject, Query, Req } from '@nestjs/common';
import type { AdapterSet, Principal } from '@pb/adapters';
import { statementsQuery } from '@pb/contracts';
import type { StatementsAgainstRecord } from '@pb/contracts';
import { CurrentPrincipal } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { ADAPTERS } from '../common/tokens.js';
import { parseOrProblem } from '../common/validate.js';
import { AgainstRecordService } from './against-record.service.js';

@Controller('api/v1')
export class AgainstRecordController {
  constructor(
    private readonly service: AgainstRecordService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
  ) {}

  @Get('data/statements')
  read(
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<StatementsAgainstRecord> {
    const { asOf, account } = parseOrProblem(statementsQuery, query, 'query');
    return this.service.read(principal, req.id ?? 'unknown', {
      asOf: asOf ?? this.adapters.clock.today(),
      account: account ?? null,
    });
  }
}
