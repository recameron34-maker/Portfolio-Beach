import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import type { Principal } from '@pb/adapters';
import { bookKind, takeBackCommandBody } from '@pb/contracts';
import type { BookOrigins, TakeBack, TakeBacksWaiting } from '@pb/contracts';
import { CurrentPrincipal, Roles } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { legible } from '../book/values.js';
import { ProblemError } from '../common/problem.js';
import { parseOrProblem } from '../common/validate.js';
import { TakeBackService } from './take-back.service.js';

/** Taking back what a file or a form wrote (decision 0041 D39, docs/18 section 28). */
@Controller('api/v1/book')
export class TakeBackController {
  constructor(private readonly service: TakeBackService) {}

  @Get('files/:id/take-back')
  @Roles('operations', 'deal_team', 'approver', 'auditor')
  show(
    @Param('id') id: string,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<TakeBack> {
    return this.service.show(principal, req.id ?? 'unknown', id);
  }

  @Post('files/:id/take-back/commands')
  @Roles('operations', 'deal_team', 'approver')
  @HttpCode(200)
  command(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<TakeBack> {
    const command = legible(parseOrProblem(takeBackCommandBody, body, 'command'));
    return this.service.command(principal, req.id ?? 'unknown', id, command);
  }

  @Get('take-backs')
  @Roles('operations', 'deal_team', 'approver', 'auditor')
  waiting(
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<TakeBacksWaiting> {
    return this.service.waiting(principal, req.id ?? 'unknown');
  }

  @Get('records/:kind/:id/origins')
  @Roles('operations', 'deal_team', 'approver', 'auditor')
  origins(
    @Param('kind') kind: string,
    @Param('id') id: string,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<BookOrigins> {
    const known = bookKind.safeParse(kind);
    if (!known.success)
      throw new ProblemError(404, 'not-found', 'There are no records of this kind');
    return this.service.origins(principal, req.id ?? 'unknown', known.data, id);
  }
}
