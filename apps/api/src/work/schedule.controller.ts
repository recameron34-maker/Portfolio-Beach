import { Body, Controller, Get, Headers, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { Principal } from '@pb/adapters';
import { scheduleCommandBody, scheduleEntriesBody, scheduleEntryBody } from '@pb/contracts';
import type { ScheduleEntriesAdded, ScheduleEntryRow } from '@pb/contracts';
import { CurrentPrincipal, Roles } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { ifMatchVersions, withEtag } from '../common/row-version.js';
import { parseOrProblem } from '../common/validate.js';
import { ScheduleService } from './schedule.service.js';

/** What the team writes on its schedule itself (routes-schedule.ts of the contracts, whose roles these mirror). */
@Controller('api/v1/schedule-entries')
export class ScheduleController {
  constructor(private readonly schedule: ScheduleService) {}

  @Post()
  @Roles('deal_team', 'operations', 'approver', 'investor_relations')
  @HttpCode(201)
  async add(
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ScheduleEntryRow> {
    const parsed = parseOrProblem(scheduleEntryBody, body, 'body');
    return withEtag(res, await this.schedule.add(principal, req.id ?? 'unknown', parsed));
  }

  @Post('batch')
  @Roles('deal_team', 'operations', 'approver', 'investor_relations')
  @HttpCode(201)
  addAll(
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<ScheduleEntriesAdded> {
    const { entries } = parseOrProblem(scheduleEntriesBody, body, 'body');
    return this.schedule.addAll(principal, req.id ?? 'unknown', entries);
  }

  @Get(':id')
  async one(
    @Param('id') id: string,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ScheduleEntryRow> {
    return withEtag(res, await this.schedule.one(principal, req.id ?? 'unknown', id));
  }

  @Post(':id/commands')
  @Roles('deal_team', 'operations', 'approver', 'investor_relations')
  @HttpCode(200)
  async command(
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | string[] | undefined,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ScheduleEntryRow> {
    const versions = ifMatchVersions(ifMatch);
    const parsed = parseOrProblem(scheduleCommandBody, body, 'body');
    return withEtag(
      res,
      await this.schedule.command(principal, req.id ?? 'unknown', id, parsed, versions),
    );
  }
}
