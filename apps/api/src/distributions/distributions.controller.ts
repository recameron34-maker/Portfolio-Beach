import { Body, Controller, HttpCode, Param, Post, Req } from '@nestjs/common';
import type { Principal } from '@pb/adapters';
import { reportDistributionBody } from '@pb/contracts';
import type { ReportPackageDistribution } from '@pb/contracts';
import { CurrentPrincipal, Roles } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { parseOrProblem } from '../common/validate.js';
import { DistributionsService } from './distributions.service.js';

/**
 * The distribution log of a package (docs/18 section 18, decision 0031 D27). The roles mirror
 * the contract's DISTRIBUTION_ROUTES (routes-distributions.ts); the service answers 404 for a
 * package the caller may not record for, and row-level security decides what a caller reads and
 * writes. The package's detail lists the records (PackagesService).
 */
@Controller('api/v1/report-packages')
export class DistributionsController {
  constructor(private readonly service: DistributionsService) {}

  @Post(':id/distributions')
  @Roles('investor_relations', 'operations')
  @HttpCode(201)
  record(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<ReportPackageDistribution> {
    const parsed = parseOrProblem(reportDistributionBody, body, 'body');
    return this.service.record(principal, req.id ?? 'unknown', id, parsed);
  }
}
