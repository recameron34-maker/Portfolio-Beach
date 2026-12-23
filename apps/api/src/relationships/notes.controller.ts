import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Principal } from '@pb/adapters';
import { nextStepCommandBody, nextStepListQuery, noteBody } from '@pb/contracts';
import type { NextStep, NoteVersion, OpenNextStepList, SponsorInteraction } from '@pb/contracts';
import { CurrentPrincipal, Roles } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { parseOrProblem } from '../common/validate.js';
import { CaptureService } from './capture.service.js';
import { NextStepsService } from './next-steps.service.js';
import { NotesService } from './notes.service.js';
import type { SubjectKind } from './subject.js';

/**
 * What a person writes down about a call or a meeting, and the next steps out of it (docs/04 M6,
 * docs/18 section 27). Personal data: the roles that read interactions, and of those the auditor
 * only reads (docs/05 section 2, SEC-5.4).
 */
@Controller('api/v1')
export class NotesController {
  constructor(
    private readonly notes: NotesService,
    private readonly steps: NextStepsService,
    private readonly capture: CaptureService,
  ) {}

  @Post('sponsors/:id/interactions')
  @Roles('deal_team', 'approver', 'operations')
  addToSponsor(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<SponsorInteraction> {
    return this.add(principal, req, 'sponsor', id, body);
  }

  @Post('opportunities/:id/interactions')
  @Roles('deal_team', 'approver', 'operations')
  addToDeal(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<SponsorInteraction> {
    return this.add(principal, req, 'deal', id, body);
  }

  @Post('investments/:id/interactions')
  @Roles('deal_team', 'approver', 'operations')
  addToPosition(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<SponsorInteraction> {
    return this.add(principal, req, 'position', id, body);
  }

  @Get('interactions/:id')
  @Roles('deal_team', 'approver', 'operations', 'auditor')
  one(
    @Param('id') id: string,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<SponsorInteraction> {
    return this.notes.one(principal, req.id ?? 'unknown', id);
  }

  @Patch('interactions/:id')
  @Roles('deal_team', 'approver', 'operations')
  correct(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<SponsorInteraction> {
    const parsed = parseOrProblem(noteBody, body, 'body');
    return this.notes.correct(principal, req.id ?? 'unknown', id, parsed);
  }

  @Delete('interactions/:id')
  @Roles('deal_team', 'approver', 'operations')
  async remove(
    @Param('id') id: string,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<{ id: string }> {
    await this.capture.remove(principal, req.id ?? 'unknown', id);
    return { id };
  }

  @Get('interactions/:id/versions')
  @Roles('deal_team', 'approver', 'operations', 'auditor')
  async versions(
    @Param('id') id: string,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<{ items: NoteVersion[] }> {
    return { items: await this.notes.versions(principal, req.id ?? 'unknown', id) };
  }

  @Get('next-steps')
  @Roles('deal_team', 'approver', 'operations', 'auditor')
  async nextSteps(
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<OpenNextStepList> {
    const parsed = parseOrProblem(nextStepListQuery, query, 'query');
    return { items: await this.steps.open(principal, req.id ?? 'unknown', parsed) };
  }

  @Get('next-steps/:id')
  @Roles('deal_team', 'approver', 'operations', 'auditor')
  nextStep(
    @Param('id') id: string,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<NextStep> {
    return this.steps.one(principal, req.id ?? 'unknown', id);
  }

  @Post('next-steps/:id/commands')
  @Roles('deal_team', 'approver', 'operations')
  @HttpCode(200)
  command(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<NextStep> {
    const parsed = parseOrProblem(nextStepCommandBody, body, 'command');
    return this.steps.command(principal, req.id ?? 'unknown', id, parsed);
  }

  private add(
    principal: Principal,
    req: RequestWithPrincipal,
    kind: SubjectKind,
    id: string,
    body: unknown,
  ): Promise<SponsorInteraction> {
    const parsed = parseOrProblem(noteBody, body, 'body');
    return this.notes.add(principal, req.id ?? 'unknown', kind, id, parsed);
  }
}
