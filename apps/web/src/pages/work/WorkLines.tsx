import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { Button } from '@fluentui/react-components';
import { daysBetween } from '@pb/calc';
import type { WorkLine } from '@pb/contracts';
import { Badge, Card, SectionHeader } from '../../components/ui.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { formatDate, lowerFirst } from '../../lib/format.js';
import { focusOf } from '../../lib/role-focus.js';
import { dueLabel, dueTone } from '../../lib/states.js';
import type { ActionLog } from '../../lib/workflow.js';
import { ALERT_DAYS_BEFORE_DUE } from '../deal/data.js';
import { GROUP_WORDS, groupsOf, isInOneLine, lookOf, offersStep, rowsOf } from './list.js';
import { Look } from './Looks.js';
import {
  allTogether,
  kindWord,
  kindWords,
  noteOf,
  placeOf,
  stepWords,
  titleOf,
  withWords,
} from './words.js';
import type { Place } from './words.js';
import './work.css';

/*
 * What waits, in groups by the day it is due: on My work over the whole book, and on the Tasks tab
 * of a position over that position (decision 0041 D32). One line, one step: it opens the page the
 * step is taken on, or, where a look is enough, the record's facts and the step in the line itself.
 */

const STATUS_ID = 'work-status';

const linkTo = ({ to, search, hash }: Place) => ({
  to,
  search: (search ?? {}) as never,
  ...(hash === undefined ? {} : { hash }),
});
/** The control of a line, by which the keyboard goes on from one line to the next. */
const controlId = (key: string): string => `work-do-${key}`;

/** Since when a line waits, where that adds something: before the day it is due, and not still to come. */
const sinceOf = ({ due, since }: WorkLine, today: string): string | null =>
  since === null || since > today || (due !== null && since >= due) ? null : formatDate(since);

function DueWords({ line, today }: { line: WorkLine; today: string }): ReactNode {
  const { due } = line;
  const since = sinceOf(line, today);
  if (due === null) return since === null ? null : <span className="pb-meta">Since {since}</span>;
  const days = daysBetween(today, due);
  return (
    <>
      <Badge tone={dueTone(days, ALERT_DAYS_BEFORE_DUE)}>{dueLabel(days)}</Badge>
      <span className="pb-meta">
        {formatDate(due)}
        {since === null ? null : `, since ${since}`}
      </span>
    </>
  );
}

function Line({
  line,
  roles,
  today,
  log,
  open,
  onOpen,
  onDone,
}: {
  line: WorkLine;
  roles: readonly string[];
  today: string;
  log: ActionLog;
  open: boolean;
  onOpen: (open: boolean) => void;
  onDone: () => void;
}): ReactNode {
  const place = placeOf(line);
  const look = lookOf(line, roles);
  const title = titleOf(line);
  const about = line.about?.name ?? null;
  const small = [about, noteOf(line)].filter((part) => part !== null).join('. ');
  const step = offersStep(line, roles) ? stepWords(line.step) : 'Open';
  const name = `${step}: ${title}${about === null ? '' : `, ${about}`}`;
  const lookId = `work-look-${line.key}`;
  // Whoever works every desk has every role a line of theirs could wait for: naming it says nothing.
  const isPlain = line.mine === 'role' && focusOf(roles)?.role === 'everyDesk';
  return (
    <li className={`pb-work-line${open ? ' is-open' : ''}`} data-testid="work-line">
      <div className="pb-work-what">
        <span className="pb-work-kind">{kindWord(line.kind)}</span>
        <span className="pb-work-title">
          {place === null ? title : <Link {...linkTo(place)}>{title}</Link>}
        </span>
        {small === '' ? null : <span className="pb-work-small">{small}</span>}
      </div>
      <div className="pb-work-due">
        <DueWords line={line} today={today} />
      </div>
      <span className="pb-work-with">{isPlain ? null : withWords(line)}</span>
      <div className="pb-work-do">
        {look !== null ? (
          <Button
            id={controlId(line.key)}
            size="small"
            appearance={line.mine === null || open ? 'subtle' : 'secondary'}
            aria-expanded={open}
            aria-controls={lookId}
            aria-label={open ? `Close: ${title}` : name}
            onClick={() => onOpen(!open)}
          >
            {open ? 'Close' : step}
          </Button>
        ) : place === null ? null : (
          <Link
            id={controlId(line.key)}
            className="pb-work-go"
            {...linkTo(place)}
            aria-label={name}
          >
            {step}
          </Link>
        )}
      </div>
      {open && look !== null ? (
        <div className="pb-work-look" id={lookId} data-testid="work-look">
          <Look kind={look} line={line} roles={roles} log={log} onDone={onDone} />
        </div>
      ) : null}
    </li>
  );
}

export function WorkLines({
  lines,
  roles,
  today,
  log,
  grouped = true,
}: {
  lines: readonly WorkLine[];
  roles: readonly string[];
  /** The day the list was read on. */
  today: string;
  log: ActionLog;
  /** Off for the few tasks of one record, which stand in its own section as one list. */
  grouped?: boolean;
}): ReactNode {
  /** The one line whose look is open. */
  const [open, setOpen] = useState<string | null>(null);
  /** The kinds shown in full, each in its group. */
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const groups = (grouped ? groupsOf(lines) : [{ when: null, lines }]).map((group) => {
    const kinds = group.lines.map(({ kind }) => kind);
    const inFull = new Set(kinds.filter((kind) => opened.has(`${String(group.when)} ${kind}`)));
    return { ...group, count: group.lines.length, rows: rowsOf(group.lines, inFull) };
  });
  const shown = groups.flatMap(({ rows }) =>
    rows.flatMap((r) => ('line' in r ? [r.line.key] : [])),
  );

  /** The line goes with its step, so the keyboard goes on to the next one and not back to the top. */
  const done = (key: string): void => {
    setOpen(null);
    const at = shown.indexOf(key);
    const next = shown[at + 1] ?? shown[at - 1];
    const target = document.getElementById(next === undefined ? STATUS_ID : controlId(next));
    target?.focus({ preventScroll: true });
  };
  const toggle = (name: string): void =>
    setOpened((was) => {
      const now = new Set(was);
      if (!now.delete(name)) now.add(name);
      return now;
    });

  const listOf = ({ when, rows, lines: all }: (typeof groups)[number]): ReactNode => (
    <ul className="pb-work-lines" aria-label={when === null ? 'Open tasks' : GROUP_WORDS[when]}>
      {rows.map((row) =>
        'line' in row ? (
          <Line
            key={row.line.key}
            line={row.line}
            roles={roles}
            today={today}
            log={log}
            open={open === row.line.key}
            onOpen={(now) => setOpen(now ? row.line.key : null)}
            onDone={() => done(row.line.key)}
          />
        ) : (
          <li key={`more ${row.fold}`} className="pb-work-more">
            {isInOneLine(row.fold) && !row.open ? (
              <span className="pb-work-title">
                {allTogether(all.filter(({ kind }) => kind === row.fold))}
              </span>
            ) : null}
            <Button
              size="small"
              appearance="subtle"
              aria-expanded={row.open}
              onClick={() => toggle(`${String(when)} ${row.fold}`)}
            >
              {row.open
                ? `Show fewer ${lowerFirst(kindWords(row.fold))}`
                : `Show ${isInOneLine(row.fold) ? '' : `${String(row.more)} more `}${lowerFirst(kindWords(row.fold))}`}
            </Button>
          </li>
        ),
      )}
    </ul>
  );

  return (
    <>
      {groups.map((group) =>
        group.when === null ? (
          <div key="all">{listOf(group)}</div>
        ) : (
          <Card key={group.when} testId={`work-${group.when.replace('_', '-')}`}>
            <SectionHeader aside={String(group.count)}>{GROUP_WORDS[group.when]}</SectionHeader>
            {listOf(group)}
          </Card>
        ),
      )}
      <div className={grouped ? 'pb-work-status' : undefined}>
        <ActionStatus latest={log.latest} testId="work-status" id={STATUS_ID} />
      </div>
    </>
  );
}
