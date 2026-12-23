import type { Principal } from '@pb/adapters';
import type { DocumentCompareCommand, DocumentDetail, OtherPaper } from '@pb/contracts';
import { asSystemActor } from '@pb/db';
import type { Tx } from '@pb/db';
import { lockBook } from '../book/lock.js';
import { plural } from '../common/format.js';
import { ProblemError } from '../common/problem.js';
import { systemStep } from '../common/system-step.js';
import type { AuditWriter } from '../db/db.service.js';
import { isReplacedByAnother, keepPair, replacedBy, saidOf } from './other-papers.js';
import type { PairToKeep } from './other-papers.js';
import type { Compared } from './compare-papers.js';
import { NOT_FOUND, loadDetail } from './rows.js';

/*
 * What is kept of two papers about the same (decision 0041 D39, migration 0099): that the later
 * one replaces the earlier one, or that both count. An approval keeps it where the figures say it;
 * a person says it where they do not. Both papers stay as they are, and so does every figure: this
 * is about the papers alone.
 */

const ENTITY = 'doc.document';

const refused = (detail: string): ProblemError =>
  new ProblemError(422, 'workflow-precondition', detail);

/** Why nobody is asked about two papers, or null when somebody is. */
function whyNotAsked({ stands, saidAt }: OtherPaper): string | null {
  if (stands === 'waits')
    return 'The figures of the later paper still wait. Once they are approved or turned down, it is known how the two stand.';
  if (stands === 'same')
    return 'The two papers give the same figures, so neither replaces the other.';
  if (stands === 'replaced' && saidAt === null)
    return 'The figures say it: the later paper gives every figure of the earlier one, and not all of them the same.';
  return null;
}

/** What a person says of the paper they look at and another one about the same. */
export async function sayOfPapers(
  tx: Tx,
  audit: AuditWriter,
  id: string,
  { otherId, answer }: DocumentCompareCommand,
): Promise<DocumentDetail> {
  // Approvals say it too: one at a time, so each finds what the one before it kept.
  await lockBook(tx);
  const paper = await loadDetail(tx, id);
  if (paper === null) throw new ProblemError(404, 'not-found', NOT_FOUND);
  const other = paper.otherPapers?.find((one) => one.id === otherId);
  if (other === undefined)
    throw refused(
      'These two are not compared: two papers are when both are of the same type, for the same investment or fund and the same period, and no other paper has replaced one of them.',
    );
  const notAsked = whyNotAsked(other);
  if (notAsked !== null) throw refused(notAsked);
  const isLater = answer === 'beside' ? other.isLater : answer === 'replaced';
  const pair: PairToKeep = {
    laterId: isLater ? otherId : id,
    earlierId: isLater ? id : otherId,
    answer: answer === 'beside' ? 'beside' : 'replaces',
    byRule: false,
  };
  // A paper that was replaced is out of force: it replaces nothing, and is not replaced again.
  if (pair.answer === 'replaces') {
    const [first, last] = isLater ? [paper, other] : [other, paper];
    if (await isReplacedByAnother(tx, pair))
      throw refused(`Another paper replaces ${first.title} already. Say it of that one.`);
    if (await isReplacedByAnother(tx, { laterId: pair.earlierId, earlierId: pair.laterId }))
      throw refused(`Another paper replaces ${last.title} itself. Say it of that one.`);
  }
  const before = (await saidOf(tx, id)).get(otherId);
  if ((await keepPair(tx, pair)) !== null)
    await audit({
      action: pair.answer === 'replaces' ? 'document.replace' : 'document.keep_both',
      entity: ENTITY,
      entityId: pair.earlierId,
      details: {
        replacedBy: {
          before: before?.replaces === true ? before.laterId : null,
          after: pair.answer === 'replaces' ? pair.laterId : null,
        },
        otherId: pair.laterId,
      },
    });
  const said = await loadDetail(tx, id);
  if (said === null) throw new ProblemError(404, 'not-found', NOT_FOUND);
  return said;
}

/** Why an approval marks a paper as replaced, for the trail. */
const byFigures = ({ changes }: Compared): string =>
  `Every figure of this one is in the later paper, which changes or adds ${plural(changes.length, 'figure')}`;

/**
 * Marks the papers that a paper replaces now that its figures are in the book. It is the system
 * that finds it, for the earlier one may stand behind a wall that the person who approves is
 * outside of; the person's approval is what did it.
 */
export async function markReplaced(
  tx: Tx,
  audit: AuditWriter,
  principal: Principal,
  contentHash: string,
  from: Record<string, unknown>,
): Promise<void> {
  const found = await asSystemActor(tx, (stx) => replacedBy(stx, contentHash));
  if (found === null) return;
  const laterId = found.paperId;
  for (const { id: earlierId, compared } of found.replaced)
    await systemStep(tx, principal, async () => {
      const before = (await saidOf(tx, laterId)).get(earlierId);
      // One that a third paper replaced stays that one's: the way leads on from there.
      if (before === undefined && (await isReplacedByAnother(tx, { laterId, earlierId }))) return;
      const pair: PairToKeep = { laterId, earlierId, answer: 'replaces', byRule: true };
      if ((await keepPair(tx, pair)) === null) return;
      await audit({
        action: 'document.replace',
        entity: ENTITY,
        entityId: earlierId,
        reason: byFigures(compared),
        details: {
          replacedBy: {
            before: before?.replaces === true ? before.laterId : null,
            after: laterId,
          },
          ...from,
        },
      });
    });
}
