import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import type { Principal } from '@pb/adapters';
import { doubleCommandBody } from '@pb/contracts';
import type { DoublePair, Doubles } from '@pb/contracts';
import { CurrentPrincipal, Roles } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { legible } from '../book/values.js';
import { parseOrProblem } from '../common/validate.js';
import { DoublesService } from './doubles.service.js';

/** Two records that are one (decision 0041 D39, docs/18 section 28). */
@Controller('api/v1/book/doubles')
export class DoublesController {
  constructor(private readonly service: DoublesService) {}

  @Get()
  @Roles('operations', 'deal_team', 'approver', 'auditor')
  list(
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<Doubles> {
    return this.service.list(principal, req.id ?? 'unknown');
  }

  @Get(':kind/:stays/:leaves')
  @Roles('operations', 'deal_team', 'approver', 'auditor')
  show(
    @Param('kind') kind: string,
    @Param('stays') stays: string,
    @Param('leaves') leaves: string,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<DoublePair> {
    return this.service.show(principal, req.id ?? 'unknown', kind, [stays, leaves]);
  }

  @Post(':kind/:stays/:leaves/commands')
  @Roles('operations', 'deal_team', 'approver')
  @HttpCode(200)
  command(
    @Param('kind') kind: string,
    @Param('stays') stays: string,
    @Param('leaves') leaves: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<DoublePair> {
    const command = legible(parseOrProblem(doubleCommandBody, body, 'command'));
    return this.service.command(principal, req.id ?? 'unknown', kind, [stays, leaves], command);
  }
}
