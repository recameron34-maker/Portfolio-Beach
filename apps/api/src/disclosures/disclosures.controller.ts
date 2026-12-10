import { Body, Controller, Get, Headers, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { Principal } from '@pb/adapters';
import { disclosureCommandBody, disclosureDraftBody } from '@pb/contracts';
import type { DisclosureLibrary, DisclosureVersion } from '@pb/contracts';
import { CurrentPrincipal, Roles } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { ifMatchVersions, withEtag } from '../common/row-version.js';
import { parseOrProblem } from '../common/validate.js';
import { DisclosuresService } from './disclosures.service.js';

/**
 * The disclosure library (docs/18 section 20, decision 0031 D25). The role lists mirror the
 * contract's DISCLOSURE_ROUTES (routes-disclosures.ts); the state machine refuses a role per
 * command again, and row-level security decides which versions a caller reads. A write and a
 * command answer the version, with its row version as the ETag a command may send as If-Match.
 */
@Controller('api/v1')
export class DisclosuresController {
  constructor(private readonly service: DisclosuresService) {}

  @Get('disclosures')
  list(
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<DisclosureLibrary> {
    return this.service.list(principal, req.id ?? 'unknown');
  }

  @Post('disclosures')
  @Roles('investor_relations')
  @HttpCode(201)
  async write(
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<DisclosureVersion> {
    const parsed = parseOrProblem(disclosureDraftBody, body, 'body');
    return withEtag(res, await this.service.write(principal, req.id ?? 'unknown', parsed));
  }

  @Post('disclosures/:id/commands')
  @Roles('approver')
  @HttpCode(200)
  async command(
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<DisclosureVersion> {
    const parsed = parseOrProblem(disclosureCommandBody, body, 'command');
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
