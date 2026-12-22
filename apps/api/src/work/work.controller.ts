import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import type { Principal } from '@pb/adapters';
import {
  calendarQuery,
  commentCreateBody,
  commentListQuery,
  commentsOpenedBody,
  taskCommandBody,
  taskCreateBody,
  taskListQuery,
  workListQuery,
} from '@pb/contracts';
import type {
  CalendarPage,
  CommentPage,
  CommentRow,
  CommentsOpened,
  PeopleList,
  TaskPage,
  TaskRow,
  WorkPage,
} from '@pb/contracts';
import { CurrentPrincipal, Roles } from '../auth/principal.js';
import type { RequestWithPrincipal } from '../auth/principal.js';
import { ifMatchVersions, withEtag } from '../common/row-version.js';
import { parseOrProblem } from '../common/validate.js';
import { CalendarService } from './calendar.js';
import { CommentsService } from './comments.service.js';
import { TasksService } from './tasks.service.js';
import { WorkService } from './work.service.js';

/** My work, the calendar, tasks, comments and the people they name (routes-work.ts of the contracts, whose roles these mirror). */
@Controller('api/v1')
export class WorkController {
  constructor(
    private readonly tasks: TasksService,
    private readonly comments: CommentsService,
    private readonly work: WorkService,
    private readonly calendar: CalendarService,
  ) {}

  @Get('work')
  readWork(
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<WorkPage> {
    const q = parseOrProblem(workListQuery, query, 'query');
    return this.work.read(principal, req.id ?? 'unknown', q);
  }

  @Get('calendar')
  readCalendar(
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<CalendarPage> {
    const q = parseOrProblem(calendarQuery, query, 'query');
    return this.calendar.read(principal, req.id ?? 'unknown', q);
  }

  @Get('people')
  people(
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<PeopleList> {
    return this.comments.people(principal, req.id ?? 'unknown');
  }

  @Get('tasks')
  listTasks(
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<TaskPage> {
    const q = parseOrProblem(taskListQuery, query, 'query');
    return this.tasks.list(principal, req.id ?? 'unknown', q);
  }

  @Post('tasks')
  @Roles('deal_team', 'operations', 'approver', 'investor_relations')
  @HttpCode(201)
  async addTask(
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<TaskRow> {
    const parsed = parseOrProblem(taskCreateBody, body, 'body');
    return withEtag(res, await this.tasks.create(principal, req.id ?? 'unknown', parsed));
  }

  @Post('tasks/:id/commands')
  @Roles('deal_team', 'operations', 'approver', 'investor_relations')
  @HttpCode(200)
  async commandTask(
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch: string | string[] | undefined,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
    @Res({ passthrough: true }) res: Response,
  ): Promise<TaskRow> {
    const versions = ifMatchVersions(ifMatch);
    const parsed = parseOrProblem(taskCommandBody, body, 'body');
    return withEtag(
      res,
      await this.tasks.command(principal, req.id ?? 'unknown', id, parsed, versions),
    );
  }

  @Get('comments')
  listComments(
    @Query() query: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<CommentPage> {
    const q = parseOrProblem(commentListQuery, query, 'query');
    return this.comments.list(principal, req.id ?? 'unknown', q);
  }

  @Post('comments')
  @Roles('deal_team', 'operations', 'approver', 'investor_relations')
  @HttpCode(201)
  addComment(
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<CommentRow> {
    const parsed = parseOrProblem(commentCreateBody, body, 'body');
    return this.comments.create(principal, req.id ?? 'unknown', parsed);
  }

  @Post('comments/opened')
  @HttpCode(200)
  commentsOpened(
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Req() req: RequestWithPrincipal,
  ): Promise<CommentsOpened> {
    const { about } = parseOrProblem(commentsOpenedBody, body, 'body');
    return this.comments.opened(principal, req.id ?? 'unknown', about);
  }
}
