import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req } from '@nestjs/common';
import type { Principal } from '@pb/adapters';
import { changeViewCommand, keepViewCommand } from '@pb/contracts';
import type { KeptViews } from '@pb/contracts';
import { CurrentPrincipal } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { parseOrProblem, requireUuid } from '../common/validate.js';
import { NOT_THERE, ViewsService } from './views.service.js';

/** The views that are kept of the lists (decision 0041, D31); every one answers them as they are now. */
@Controller('api/v1/views')
export class ViewsController {
  constructor(private readonly service: ViewsService) {}

  @Get()
  list(
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<KeptViews> {
    return this.service.list(principal, req.id ?? 'unknown');
  }

  @Post()
  @HttpCode(201)
  keep(
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<KeptViews> {
    const input = parseOrProblem(keepViewCommand, body, 'body');
    return this.service.keep(principal, req.id ?? 'unknown', input);
  }

  @Patch(':id')
  change(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<KeptViews> {
    requireUuid(id, NOT_THERE);
    const input = parseOrProblem(changeViewCommand, body, 'body');
    return this.service.change(principal, req.id ?? 'unknown', id, input);
  }

  @Delete(':id')
  remove(
    @Param('id') id: string,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<KeptViews> {
    requireUuid(id, NOT_THERE);
    return this.service.remove(principal, req.id ?? 'unknown', id);
  }
}
