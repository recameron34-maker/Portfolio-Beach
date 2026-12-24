import { Controller, Get, Inject, Query, Req } from '@nestjs/common';
import type { AdapterSet, Principal } from '@pb/adapters';
import { figureTraceQuery } from '@pb/contracts';
import type { FigureTrace } from '@pb/contracts';
import { CurrentPrincipal } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { ADAPTERS } from '../common/tokens.js';
import { parseOrProblem } from '../common/validate.js';
import { FiguresService } from './figures.service.js';

@Controller('api/v1')
export class FiguresController {
  constructor(
    private readonly figures: FiguresService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
  ) {}

  @Get('figures/trace')
  trace(
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<FigureTrace> {
    const { asOf = this.adapters.clock.today(), ...asked } = parseOrProblem(
      figureTraceQuery,
      query,
      'query',
    );
    return this.figures.trace(principal, req.id ?? 'unknown', { ...asked, asOf });
  }
}
