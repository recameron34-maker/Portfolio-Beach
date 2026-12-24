import { Body, Controller, Get, Headers, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { Principal } from '@pb/adapters';
import { labelCommandBody, labelProposalBody } from '@pb/contracts';
import type { LabelsOfFile, PapersByManager, RememberedLabel } from '@pb/contracts';
import { CurrentPrincipal, Roles } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { ifMatchVersions, withEtag } from '../common/row-version.js';
import { parseOrProblem } from '../common/validate.js';
import { LabelsService } from './labels.service.js';

/**
 * What the papers of a manager call a figure (docs/18 section 29). The role lists mirror
 * LABEL_ROUTES of the contracts; the machine refuses a role per command again, and row-level
 * security decides what each caller reads.
 */
@Controller('api/v1')
export class LabelsController {
  constructor(private readonly service: LabelsService) {}

  @Get('data/labels')
  @Roles('operations', 'deal_team', 'approver', 'auditor')
  byManager(
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<PapersByManager> {
    return this.service.byManager(principal, req.id ?? 'unknown');
  }

  @Get('book/files/:id/labels')
  @Roles('operations', 'deal_team', 'approver', 'auditor')
  ofFile(
    @Param('id') id: string,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<LabelsOfFile> {
    return this.service.ofFile(principal, req.id ?? 'unknown', id);
  }

  @Post('book/files/:id/labels')
  @Roles('operations', 'deal_team')
  @HttpCode(201)
  async propose(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RememberedLabel> {
    const parsed = parseOrProblem(labelProposalBody, body, 'body');
    return withEtag(res, await this.service.propose(principal, req.id ?? 'unknown', id, parsed));
  }

  @Post('remembered-labels/:id/commands')
  @Roles('operations', 'deal_team', 'approver')
  @HttpCode(200)
  async command(
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RememberedLabel> {
    const parsed = parseOrProblem(labelCommandBody, body, 'command');
    return withEtag(
      res,
      await this.service.command(
        principal,
        req.id ?? 'unknown',
        id,
        parsed,
        ifMatchVersions(ifMatch),
      ),
    );
  }
}
