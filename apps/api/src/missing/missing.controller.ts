import { Controller, Get, Inject, Query, Req } from '@nestjs/common';
import type { AdapterSet, Principal } from '@pb/adapters';
import type { MissingData } from '@pb/contracts';
import { CurrentPrincipal } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { ADAPTERS } from '../common/tokens.js';
import { asOfOrToday } from '../common/validate.js';
import { MissingService } from './missing.service.js';

@Controller('api/v1')
export class MissingController {
  constructor(
    private readonly service: MissingService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
  ) {}

  @Get('data/missing')
  read(
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<MissingData> {
    return this.service.read(
      principal,
      req.id ?? 'unknown',
      asOfOrToday(query, this.adapters.clock),
    );
  }
}
