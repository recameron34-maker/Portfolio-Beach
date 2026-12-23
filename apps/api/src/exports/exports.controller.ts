import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import type { Principal } from '@pb/adapters';
import { everythingCommand, exportCommand } from '@pb/contracts';
import type { Everything, ExportRecord } from '@pb/contracts';
import { CurrentPrincipal } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { parseOrProblem } from '../common/validate.js';
import { ExportsService } from './exports.service.js';

@Controller('api/v1')
export class ExportsController {
  constructor(private readonly service: ExportsService) {}

  @Post('exports')
  @HttpCode(201)
  record(
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<ExportRecord> {
    const input = parseOrProblem(exportCommand, body, 'body');
    return this.service.record(principal, req.id ?? 'unknown', input);
  }

  @Post('exports/everything')
  @HttpCode(201)
  everything(
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<Everything> {
    const input = parseOrProblem(everythingCommand, body, 'body');
    return this.service.everything(principal, req.id ?? 'unknown', input);
  }
}
