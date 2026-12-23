import { Body, Controller, Get, HttpCode, Post, Query, Req } from '@nestjs/common';
import type { Principal } from '@pb/adapters';
import { auditEvidenceCommand, auditQuery } from '@pb/contracts';
import type { AuditChoices, AuditEvidence, AuditPage } from '@pb/contracts';
import { CurrentPrincipal, Roles } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { parseOrProblem } from '../common/validate.js';
import { AuditService } from './audit.service.js';

const READERS = ['operations', 'approver', 'auditor', 'platform_admin'] as const;

@Controller('api/v1')
export class AuditController {
  constructor(private readonly service: AuditService) {}

  @Get('audit/events')
  @Roles(...READERS)
  events(
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<AuditPage> {
    const q = parseOrProblem(auditQuery, query, 'query');
    return this.service.events(principal, req.id ?? 'unknown', q);
  }

  @Get('audit/choices')
  @Roles(...READERS)
  choices(
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<AuditChoices> {
    return this.service.choices(principal, req.id ?? 'unknown');
  }

  @Post('audit/evidence')
  @HttpCode(201)
  @Roles(...READERS)
  evidence(
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<AuditEvidence> {
    const command = parseOrProblem(auditEvidenceCommand, body, 'body');
    return this.service.evidence(principal, req.id ?? 'unknown', command);
  }
}
