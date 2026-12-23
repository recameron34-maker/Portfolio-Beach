import { Controller, Get, Query, Req } from '@nestjs/common';
import type { Principal } from '@pb/adapters';
import { searchQuery } from '@pb/contracts';
import type { SearchAnswer } from '@pb/contracts';
import { CurrentPrincipal } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { parseOrProblem } from '../common/validate.js';
import { SearchService } from './search.service.js';

@Controller('api/v1')
export class SearchController {
  constructor(private readonly service: SearchService) {}

  @Get('search')
  search(
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<SearchAnswer> {
    const { q } = parseOrProblem(searchQuery, query, 'query');
    return this.service.search(principal, req.id ?? 'unknown', q);
  }
}
