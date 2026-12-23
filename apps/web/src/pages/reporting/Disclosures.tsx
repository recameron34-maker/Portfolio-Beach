import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Field as FluentField,
  Input,
} from '@fluentui/react-components';
import { Add16Regular } from '@fluentui/react-icons';
import type { DisclosureVersion } from '@pb/contracts';
import { REPORTING_TABS } from '../../app/nav.js';
import { meQuery } from '../../app/queries.js';
import { dialogSurfaceMotion, useReducedMotion } from '../../components/motion.js';
import { useTitleFocus } from '../../components/title-focus.js';
import {
  Badge,
  Card,
  PageHeader,
  PageSkeleton,
  SectionHeader,
  TabNav,
} from '../../components/ui.js';
import { UnavailableState } from '../../components/UnavailableState.js';
import { ActionStatus } from '../../components/WorkflowActions.js';
import { formatDate } from '../../lib/format.js';
import { useActionLog } from '../../lib/workflow.js';
import {
  describeDisclosureError,
  disclosureLibraryQuery,
  useDisclosureCommand,
} from './disclosures-api.js';
import {
  approvalHeld,
  codeTitle,
  coverageNotices,
  DISCLOSURE_TONES,
  disclosureRights,
  endForDraft,
  retireProblem,
  scopeWords,
  versionApproval,
  versionDays,
  versionOrigin,
} from './disclosures.js';
import type { DisclosureRights } from './disclosures.js';
import { StatisticsSection } from './Statistics.js';
import { WriteVersionForm } from './WriteVersion.js';
import './disclosures.css';
import './reporting.css';

const STATUS_ID = 'disclosure-action-status';

/** The status region takes focus when a command leaves the person no button to land on. */
const focusStatus = (): void => document.getElementById(STATUS_ID)?.focus();

/**
 * The Disclosures tab (docs/04 M19, docs/18 sections 20 and 21, decision 0031): the disclosure
 * library, each code with its versions newest first and each wording in full, then the approved
 * statistics to their readers (Statistics.tsx). Investor relations write a new version as a
 * Draft; an approver who did not write it approves it, and an approver retires an Approved
 * version with its last day. A reader is offered only what they may do, and every refusal is
 * shown in words in the page's one status region. An approval the library on the page already
 * decides against (another version of the code is in effect on one of the Draft's days) is not
 * offered: Approve is disabled and the sentence the approval would be refused with sits under
 * it. The distribution log is a card of a Released package, and consents are held out of the
 * prototype (decision 0013), so neither is here.
 */
export function DisclosuresPage(): ReactNode {
  const me = useQuery(meQuery);
  const library = useQuery(disclosureLibraryQuery());
  const command = useDisclosureCommand();
  const log = useActionLog();
  const rights = disclosureRights(me.data);
  const [writing, setWriting] = useState(false);
  const [retiring, setRetiring] = useState<DisclosureVersion | null>(null);
  const approve = (v: DisclosureVersion): void =>
    command.mutate(
      { id: v.id, rowVersion: v.rowVersion, body: { command: 'approve' } },
      {
        onSuccess: (done) => {
          log.record(
            'good',
            `Version ${done.version} of ${codeTitle(done.code)} was approved: it is in effect from ${formatDate(done.effectiveFrom)}.`,
          );
          focusStatus();
        },
        onError: (err) => log.record('bad', `Approve: ${describeDisclosureError(err)}`),
      },
    );
  const retire = (v: DisclosureVersion, day: string): void =>
    command.mutate(
      { id: v.id, rowVersion: v.rowVersion, body: { command: 'retire', effectiveTo: day } },
      {
        onSuccess: (done) => {
          log.record(
            'good',
            `Version ${done.version} of ${codeTitle(done.code)} was retired: its last day in effect is ${formatDate(done.effectiveTo)}.`,
          );
          focusStatus();
        },
        onError: (err) => log.record('bad', `Retire: ${describeDisclosureError(err)}`),
      },
    );
  const versionsOf = (code: string): DisclosureVersion[] =>
    library.data?.codes.find((c) => c.code === code)?.versions ?? [];
  return (
    <>
      <PageHeader
        title="Disclosures and statistics"
        meta="The wording reports print by code, with its versions"
        actions={
          rights.write && !writing ? (
            <Button appearance="primary" icon={<Add16Regular />} onClick={() => setWriting(true)}>
              Write a new version
            </Button>
          ) : undefined
        }
      />
      <TabNav label="Reporting" items={REPORTING_TABS} />
      <ActionStatus latest={log.latest} testId={STATUS_ID} id={STATUS_ID} />
      {writing && library.data !== undefined ? (
        <WriteVersionForm library={library.data} onLog={log} onDone={() => setWriting(false)} />
      ) : null}
      {library.isPending ? (
        <PageSkeleton rows={4} />
      ) : library.isError ? (
        <UnavailableState
          card
          error={library.error}
          subject="The disclosure library"
          testId="disclosures-unavailable"
        />
      ) : (
        library.data.codes.map(({ code, versions }) => (
          <CodeCard
            key={code}
            code={code}
            versions={versions}
            rights={rights}
            busy={command.isPending}
            onApprove={approve}
            onRetire={setRetiring}
          />
        ))
      )}
      <StatisticsSection me={me.data} log={log} focusStatus={focusStatus} />
      {retiring === null ? null : (
        <RetireDialog
          version={retiring}
          versions={versionsOf(retiring.code)}
          onCancel={() => setRetiring(null)}
          onSubmit={(day) => {
            setRetiring(null);
            retire(retiring, day);
          }}
        />
      )}
    </>
  );
}

/** One code: its versions newest first, and what a report citing it meets on a day none covers. */
function CodeCard({
  code,
  versions,
  rights,
  busy,
  onApprove,
  onRetire,
}: {
  code: string;
  versions: readonly DisclosureVersion[];
  rights: DisclosureRights;
  busy: boolean;
  onApprove: (v: DisclosureVersion) => void;
  onRetire: (v: DisclosureVersion) => void;
}): ReactNode {
  const title = codeTitle(code);
  const heldId = useId();
  return (
    <Card testId={`disclosure-${code}`}>
      <SectionHeader aside={<span className="pb-key">{code}</span>}>{title}</SectionHeader>
      {coverageNotices(versions).map((notice) => (
        <p key={notice} className="pb-notice pb-disclosure-none">
          {notice}
        </p>
      ))}
      <ol className="pb-disclosure-versions" aria-label={`Versions of ${title}`}>
        {versions.map((v) => {
          const approval = versionApproval(v);
          // Why the approval would be refused as the library stands: said here, never after a click.
          const held = rights.approve(v) ? approvalHeld(v, versions) : null;
          const actions = [
            rights.approve(v) ? (
              <Button
                key="approve"
                size="small"
                appearance="primary"
                aria-label={`Approve version ${v.version} of ${title}`}
                disabled={busy || held !== null}
                {...(held === null
                  ? {}
                  : { title: held, 'aria-describedby': `${heldId}-${v.version}` })}
                onClick={() => onApprove(v)}
              >
                Approve
              </Button>
            ) : null,
            rights.retire(v) ? (
              <Button
                key="retire"
                size="small"
                appearance="secondary"
                aria-label={`Retire version ${v.version} of ${title}`}
                disabled={busy}
                onClick={() => onRetire(v)}
              >
                Retire
              </Button>
            ) : null,
          ].filter((button) => button !== null);
          return (
            <li
              key={v.id}
              className={`pb-disclosure-version is-${v.state.toLowerCase()}`}
              data-testid={`disclosure-${code}-v${v.version}`}
            >
              <div className="pb-disclosure-version-head">
                <span className="pb-disclosure-version-name">Version {v.version}</span>
                <Badge tone={DISCLOSURE_TONES[v.state]}>{v.state}</Badge>
                {actions.length === 0 ? null : (
                  <span className="pb-disclosure-actions">{actions}</span>
                )}
              </div>
              {held === null ? null : (
                <p
                  className="pb-meta pb-disclosure-held"
                  id={`${heldId}-${v.version}`}
                  data-testid={`disclosure-${code}-v${v.version}-held`}
                >
                  {held}
                </p>
              )}
              <blockquote className="pb-disclosure-text">{v.text}</blockquote>
              <p className="pb-meta-list pb-disclosure-facts">
                <span>{versionDays(v)}</span>
                <span>{versionOrigin(v)}</span>
                {approval === null ? null : <span>{approval}</span>}
              </p>
              <p className="pb-meta pb-disclosure-scope-line">{scopeWords(v.appliesTo)}</p>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

/**
 * Retires an Approved version with its last day in effect (an approver). With one Draft of its
 * code waiting, the day before that Draft starts is offered, since that end is what lets it be
 * approved. The dialog says a retirement is final: nothing moves a version out of Retired.
 */
function RetireDialog({
  version,
  versions,
  onCancel,
  onSubmit,
}: {
  version: DisclosureVersion;
  versions: readonly DisclosureVersion[];
  onCancel: () => void;
  onSubmit: (day: string) => void;
}): ReactNode {
  const next = endForDraft(versions, version);
  const [day, setDay] = useState(next?.day ?? '');
  const [touched, setTouched] = useState(false);
  const problem = retireProblem(version, day);
  const motion = dialogSurfaceMotion(useReducedMotion());
  const title = useTitleFocus();
  return (
    <Dialog
      open
      surfaceMotion={motion}
      onOpenChange={(_e, d) => {
        if (!d.open) onCancel();
      }}
    >
      <DialogSurface className="pb-dialog" backdrop={{ className: 'pb-dialog-backdrop' }}>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            setTouched(true);
            if (problem === null) onSubmit(day);
          }}
        >
          <DialogBody>
            <DialogTitle ref={title} tabIndex={-1}>
              Retire version {version.version} of {codeTitle(version.code)}
            </DialogTitle>
            <DialogContent className="pb-dialog-content">
              <p className="pb-meta">
                It stays in effect to its last day, and in every report already made from it. A
                report for a later day prints the version approved for that day, or is refused. A
                retirement cannot be undone, and its last day never changes.
              </p>
              <FluentField
                label="Last day in effect"
                required
                hint={
                  next === null
                    ? `On or after ${formatDate(version.effectiveFrom)}, its first day.`
                    : `Version ${next.draft.version} is written to start on ${formatDate(next.draft.effectiveFrom)}: this end lets it be approved.`
                }
                {...(touched && problem !== null
                  ? { validationState: 'error' as const, validationMessage: problem }
                  : {})}
              >
                <Input type="date" value={day} onChange={(_e, d) => setDay(d.value)} />
              </FluentField>
            </DialogContent>
            <DialogActions>
              <Button appearance="secondary" onClick={onCancel}>
                Cancel
              </Button>
              <Button appearance="primary" type="submit">
                Retire version
              </Button>
            </DialogActions>
          </DialogBody>
        </form>
      </DialogSurface>
    </Dialog>
  );
}
