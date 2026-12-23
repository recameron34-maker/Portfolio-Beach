import { and, eq, inArray } from 'drizzle-orm';
import { dayIn } from '@pb/calc';
import { icVoteChoice } from '@pb/contracts';
import { schema } from '@pb/db';
import type { Tx } from '@pb/db';
import { DOCX_MEDIA_TYPE, paperDocument, VOTE_WORDS } from '@pb/report-engine';
import type { DealPaper, PaperBlock, PaperLook } from '@pb/report-engine';
import type { IcConditionTaskConfig } from '@pb/workflows';
import type { KeptFile } from '../common/attachment.js';
import { fmtDate } from '../common/dates.js';
import { joinList, plural } from '../common/format.js';
import { ProblemError } from '../common/problem.js';
import { requireUuid } from '../common/validate.js';
import { loadPeople, outcomeOf } from '../pipeline/committee.js';
import { NOT_VISIBLE, conditionsOf } from '../pipeline/rows.js';
import type { LoadedOpportunity } from '../pipeline/rows.js';
import { loadSentPapers } from '../pipeline/sent-papers.js';
import type { SentPaper } from '../pipeline/sent-papers.js';
import { amountOf, conditionBlocks, quiet } from './paper-sections.js';
import { fileStem, loadConditions } from './papers.js';

/*
 * The minute of a committee decision (docs/04 M7, decision 0041 D33): what was decided and on which
 * paper, who voted how and why, and the conditions with who sees to each. It is made from the
 * record each time it is asked for, and nothing of a decision changes once it is recorded: only
 * how its conditions stand does.
 */

const NOT_FOUND = 'Decision not found';
const DECIDED = { approved: 'Approved', declined: 'Declined', deferred: 'Deferred' } as const;

/** Who voted how, and what each said; one line where the decision stands on no vote. */
async function voteBlocks(
  tx: Tx,
  tally: schema.IcTally | null,
  nameOf: (id: string) => string,
  papers: ReadonlyMap<string, SentPaper>,
): Promise<PaperBlock[]> {
  if (tally === null)
    return [quiet('One decision was recorded and no votes: no committee was set to vote then.')];
  const ids = tally.votes.map((v) => v.id);
  const v = schema.icVote;
  const rows =
    ids.length === 0
      ? []
      : await tx
          .select({ id: v.id, comment: v.comment, paperId: v.paperId })
          .from(v)
          .where(inArray(v.id, ids));
  const said = new Map(rows.map((row) => [row.id, row]));
  const voted = new Set(tally.votes.map((one) => one.memberId));
  const silent = tally.members.filter((id) => !voted.has(id)).map(nameOf);
  return [
    ...(tally.votes.length === 0
      ? []
      : [
          {
            kind: 'table' as const,
            columns: [
              { label: 'Member', width: 3 },
              { label: 'Vote', width: 2 },
              { label: 'What they said', width: 6 },
              { label: 'Paper', width: 2 },
            ],
            rows: tally.votes.map(({ id, memberId, vote }) => {
              const words = said.get(id);
              const paper = papers.get(words?.paperId ?? '');
              return [
                nameOf(memberId),
                VOTE_WORDS[icVoteChoice.parse(vote)],
                words?.comment ?? '',
                paper === undefined ? 'None sent' : `Version ${paper.version}`,
              ];
            }),
          },
        ]),
    quiet(
      `${plural(tally.members.length, 'member')} on the committee, ${tally.quorum} needed to decide.${silent.length === 0 ? '' : ` No vote from ${joinList(silent)}.`}`,
    ),
  ];
}

export async function minuteFile(
  tx: Tx,
  deal: LoadedOpportunity,
  decisionId: string,
  look: PaperLook,
  config: IcConditionTaskConfig,
  zone: string,
): Promise<KeptFile> {
  requireUuid(decisionId, NOT_FOUND);
  const d = schema.icDecision;
  const row = (
    await tx
      .select({
        decision: d.decision,
        decisionDate: d.decisionDate,
        amount: d.amount,
        currency: d.currency,
        conditions: d.conditions,
        tally: d.tally,
        recordedBy: d.recordedBy,
        recordedAt: d.createdAt,
        paperId: d.paperId,
      })
      .from(d)
      .where(and(eq(d.id, decisionId), eq(d.opportunityId, deal.id)))
  )[0];
  if (row === undefined) throw new ProblemError(404, 'not-found', NOT_FOUND);
  const papers = new Map((await loadSentPapers(tx, deal.id)).map((p) => [p.id, p]));
  const paper = papers.get(row.paperId ?? '');
  const names = await loadPeople(tx);
  const nameOf = (id: string): string => names.get(id) ?? NOT_VISIBLE;
  const dayOf = (at: Date): string => fmtDate(dayIn(at, zone));
  const conditions = await loadConditions(tx, deal.id, conditionsOf(row.conditions), config);
  const minute: DealPaper = {
    title: `Minute of the investment committee: ${deal.name}`,
    lead: [
      `Decided on ${fmtDate(row.decisionDate)}. Recorded by ${nameOf(row.recordedBy)} on ${dayOf(row.recordedAt)}.`,
    ],
    sections: [
      {
        heading: 'The decision',
        blocks: [
          {
            kind: 'fields',
            rows: [
              { label: 'Company or fund', value: deal.companyName },
              { label: 'Sponsor', value: deal.sponsorName ?? NOT_VISIBLE },
              { label: 'Decision', value: DECIDED[outcomeOf(row.decision)] },
              // Only an approval is of an amount: a deal put off or declined lacks none.
              ...(row.amount === null && row.decision !== 'approved'
                ? []
                : [{ label: 'Amount', value: amountOf(row.amount, row.currency) }]),
              {
                label: 'Paper decided on',
                value:
                  paper === undefined
                    ? 'None was sent before the decision'
                    : `Version ${paper.version}, sent on ${dayOf(paper.sentAt)}`,
              },
              ...(paper === undefined ? [] : [{ label: 'Its SHA-256', value: paper.sha256 }]),
            ],
          },
        ],
      },
      { heading: 'The votes', blocks: await voteBlocks(tx, row.tally, nameOf, papers) },
      { heading: 'Conditions', blocks: conditionBlocks(conditions) },
    ],
  };
  return {
    fileName: `${fileStem(deal.name)}-minute-${row.decisionDate}.docx`,
    mediaType: DOCX_MEDIA_TYPE,
    bytes: paperDocument(minute, look.document),
  };
}
