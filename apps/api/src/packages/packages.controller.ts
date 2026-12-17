import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import type { Principal } from '@pb/adapters';
import {
  reportOverridePath,
  reportOverrideSetBody,
  reportOverrideWithdrawBody,
  reportPackageCommandBody,
  reportPackageCreateBody,
  reportPackageFileQuery,
} from '@pb/contracts';
import type { ReportPackageDetail, ReportPackageList } from '@pb/contracts';
import { CurrentPrincipal, Roles } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { ifMatchVersions, withEtag } from '../common/row-version.js';
import { parseOrProblem } from '../common/validate.js';
import { PackagesService } from './packages.service.js';
import type { KeptFile } from './packages.service.js';

/** The bytes of a file as an attachment, under the name the file carries. */
function attachment(made: KeptFile): StreamableFile {
  return new StreamableFile(made.bytes, {
    type: made.mediaType,
    disposition: `attachment; filename="${made.fileName}"`,
    length: made.bytes.length,
  });
}

/**
 * Reporting packages (docs/04 M14, docs/18 section 5). The role lists mirror the contract's
 * REPORTING_ROUTES (routes-reporting.ts); the machine refuses a role per transition again, and
 * row-level security shows each caller only the clients it reads (SEC-5.2). Every single-record
 * answer carries the row version as its ETag, which a command may send back as If-Match.
 */
const READ_ROLES = [
  'deal_team',
  'operations',
  'approver',
  'investor_relations',
  'auditor',
] as const;

@Controller('api/v1/report-packages')
export class PackagesController {
  constructor(private readonly service: PackagesService) {}

  @Get()
  @Roles(...READ_ROLES)
  list(
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<ReportPackageList> {
    return this.service.list(principal, req.id ?? 'unknown');
  }

  @Post()
  @Roles('investor_relations')
  @HttpCode(201)
  async create(
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ReportPackageDetail> {
    const parsed = parseOrProblem(reportPackageCreateBody, body, 'body');
    return withEtag(res, await this.service.create(principal, req.id ?? 'unknown', parsed));
  }

  @Get(':id')
  @Roles(...READ_ROLES)
  async detail(
    @Param('id') id: string,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ReportPackageDetail> {
    return withEtag(res, await this.service.detail(principal, req.id ?? 'unknown', id));
  }

  /**
   * The kept file of the package's approval, by its template code and, for a file of one
   * vehicle, by the vehicle's place in the query: the bytes as they were made, as an attachment
   * (the contract names the media types). Every answer of the API is no-store (app.ts), so a
   * file is never left in a cache. The roles are those of the list route; the service answers
   * 404 for a package, a file or a position that is not the caller's.
   */
  @Get(':id/files/:code')
  @Roles(...READ_ROLES)
  async file(
    @Param('id') id: string,
    @Param('code') code: string,
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<StreamableFile> {
    const { vehicle } = parseOrProblem(reportPackageFileQuery, query, 'query');
    const kept = await this.service.file(principal, req.id ?? 'unknown', id, code, vehicle ?? null);
    return attachment(kept);
  }

  /**
   * A review copy of a file the package will have at approval (decision 0031, D19): rendered on
   * request from the stored content and never kept, as an attachment. The roles, the query and
   * the 404 are the kept file's route's; outside QA passed and In review the service answers 422.
   */
  @Get(':id/files/:code/review')
  @Roles(...READ_ROLES)
  async reviewCopy(
    @Param('id') id: string,
    @Param('code') code: string,
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<StreamableFile> {
    const { vehicle } = parseOrProblem(reportPackageFileQuery, query, 'query');
    return attachment(
      await this.service.reviewCopy(principal, req.id ?? 'unknown', id, code, vehicle ?? null),
    );
  }

  @Post(':id/commands')
  @Roles('investor_relations', 'approver', 'operations')
  @HttpCode(200)
  async command(
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ReportPackageDetail> {
    const parsed = parseOrProblem(reportPackageCommandBody, body, 'command');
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

  /**
   * Sets the override of one element of a package (docs/18 section 19), named by the last part
   * of the path ("realization:INV-0001"), with a value and a reason; it shows in the files from
   * the next generation on. The service answers 404 for a package that is not the caller's to
   * prepare, 422 in words for an element or a value the package does not take.
   */
  @Put(':id/overrides/:elementId')
  @Roles('investor_relations')
  @HttpCode(200)
  async setOverride(
    @Param('id') id: string,
    @Param('elementId') elementId: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ReportPackageDetail> {
    const parsed = parseOrProblem(reportOverrideSetBody, body, 'body');
    const { elementId: element } = parseOrProblem(reportOverridePath, { elementId }, 'path');
    return withEtag(
      res,
      await this.service.override(
        principal,
        req.id ?? 'unknown',
        id,
        element,
        { command: 'set', ...parsed },
        ifMatchVersions(ifMatch),
      ),
    );
  }

  /** Withdraws the live override of an element of a package, with a reason; the override stays on record. */
  @Delete(':id/overrides/:elementId')
  @Roles('investor_relations')
  @HttpCode(200)
  async withdrawOverride(
    @Param('id') id: string,
    @Param('elementId') elementId: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | undefined,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ReportPackageDetail> {
    const parsed = parseOrProblem(reportOverrideWithdrawBody, body, 'body');
    const { elementId: element } = parseOrProblem(reportOverridePath, { elementId }, 'path');
    return withEtag(
      res,
      await this.service.override(
        principal,
        req.id ?? 'unknown',
        id,
        element,
        { command: 'withdraw', ...parsed },
        ifMatchVersions(ifMatch),
      ),
    );
  }
}
