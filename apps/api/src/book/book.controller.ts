import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import type { Principal } from '@pb/adapters';
import {
  bookCommandBody,
  bookEntryBody,
  bookKind,
  bookRecordQuery,
  bookUploadBody,
} from '@pb/contracts';
import type { BookFile, BookReading, BookRecordList } from '@pb/contracts';
import { CurrentPrincipal, Roles } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { ProblemError } from '../common/problem.js';
import { parseOrProblem } from '../common/validate.js';
import { BookService } from './book.service.js';

/**
 * The book (docs/04 M2, decision 0041): the team's own files and forms, read, staged, approved and
 * listed. The role guard mirrors the contract's route table; row-level security enforces it again.
 */
@Controller('api/v1/book')
export class BookController {
  constructor(private readonly service: BookService) {}

  @Post('readings')
  @Roles('operations', 'deal_team')
  @HttpCode(200)
  reading(
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<BookReading> {
    // The upload limit is config, so the body schema is built with it here (decision 0010).
    const upload = parseOrProblem(bookUploadBody(this.service.maxFileBase64Chars()), body, 'file');
    return this.service.reading(principal, req.id ?? 'unknown', upload);
  }

  @Post('files')
  @Roles('operations')
  @HttpCode(201)
  take(
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<BookFile> {
    const upload = parseOrProblem(bookUploadBody(this.service.maxFileBase64Chars()), body, 'file');
    return this.service.take(principal, req.id ?? 'unknown', upload);
  }

  @Get('files/:id')
  @Roles('operations', 'deal_team', 'approver', 'auditor')
  file(
    @Param('id') id: string,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<BookFile> {
    return this.service.file(principal, req.id ?? 'unknown', id);
  }

  @Post('files/:id/commands')
  @Roles('operations', 'deal_team', 'approver')
  @HttpCode(200)
  command(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<BookFile> {
    const command = parseOrProblem(bookCommandBody, body, 'command');
    return this.service.command(principal, req.id ?? 'unknown', id, command);
  }

  @Post('entries')
  @Roles('operations', 'deal_team', 'approver')
  @HttpCode(201)
  entry(
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<BookFile> {
    const entry = parseOrProblem(bookEntryBody, body, 'body');
    return this.service.entry(principal, req.id ?? 'unknown', entry);
  }

  @Get('records/:kind')
  @Roles('operations', 'deal_team', 'approver', 'auditor')
  records(
    @Param('kind') kind: string,
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<BookRecordList> {
    const known = bookKind.safeParse(kind);
    if (!known.success)
      throw new ProblemError(404, 'not-found', 'There are no records of this kind');
    const page = parseOrProblem(bookRecordQuery, query, 'query');
    return this.service.records(principal, req.id ?? 'unknown', known.data, page);
  }
}
