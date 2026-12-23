import { Controller, Get, Param, Query, Req } from '@nestjs/common';
import type { Principal } from '@pb/adapters';
import { pageQuery } from '@pb/contracts';
import type { SponsorContactList, SponsorInteractionPage } from '@pb/contracts';
import { CurrentPrincipal, Roles } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { parseOrProblem, requireUuid } from '../common/validate.js';
import { RelationshipsService } from './relationships.service.js';
import type { SubjectKind } from './subject.js';

/**
 * Contacts and interactions of a sponsor, and the interactions about one of its deals or
 * positions (docs/04 M6, decision 0041 D24). Personal data: the four roles that work
 * with sponsors or audit them read it, and nobody else (docs/05 section 2, SEC-5.4).
 */
@Controller('api/v1')
export class RelationshipsController {
  constructor(private readonly service: RelationshipsService) {}

  @Get('sponsors/:id/contacts')
  @Roles('deal_team', 'approver', 'operations', 'auditor')
  contacts(
    @Param('id') id: string,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<SponsorContactList> {
    requireUuid(id, 'Sponsor not found');
    return this.service.contacts(principal, req.id ?? 'unknown', id);
  }

  @Get('sponsors/:id/interactions')
  @Roles('deal_team', 'approver', 'operations', 'auditor')
  interactions(
    @Param('id') id: string,
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<SponsorInteractionPage> {
    return this.about(principal, req, 'sponsor', id, query);
  }

  @Get('opportunities/:id/interactions')
  @Roles('deal_team', 'approver', 'operations', 'auditor')
  ofDeal(
    @Param('id') id: string,
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<SponsorInteractionPage> {
    return this.about(principal, req, 'deal', id, query);
  }

  @Get('investments/:id/interactions')
  @Roles('deal_team', 'approver', 'operations', 'auditor')
  ofPosition(
    @Param('id') id: string,
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<SponsorInteractionPage> {
    return this.about(principal, req, 'position', id, query);
  }

  private about(
    principal: Principal,
    req: RequestWithPrincipal,
    kind: SubjectKind,
    id: string,
    query: unknown,
  ): Promise<SponsorInteractionPage> {
    const page = parseOrProblem(pageQuery, query, 'query');
    return this.service.interactions(principal, req.id ?? 'unknown', kind, id, page);
  }
}
