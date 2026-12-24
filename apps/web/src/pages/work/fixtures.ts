import type { RecordRef, WorkLine, WorkPage } from '@pb/contracts';
import { isNobodys, WORK_KINDS } from '@pb/workflows';
import { DEAL_ID, DEAL_IDS } from '../../test/fixtures-deal.js';

/** The day the made-up list is read on. */
export const TODAY = '2025-06-30';

export const POSITION: RecordRef = {
  entity: 'core.investment',
  id: DEAL_ID,
  name: 'Trial Cedar Holdings, Sample Beach Co-Invest I',
  under: null,
};
export const DEAL: RecordRef = {
  entity: 'deal.opportunity',
  id: '0197a000-0000-7000-8000-0000000000d1',
  name: 'Trial Maple Services',
  under: null,
};
export const CLIENT: RecordRef = {
  entity: 'core.client',
  id: '0197a000-0000-7000-8000-0000000000c1',
  name: 'Example Pension Trust',
  under: null,
};
export const MANAGER: RecordRef = {
  entity: 'core.sponsor',
  id: '0197a000-0000-7000-8000-0000000000e1',
  name: 'Example Growth Partners',
  under: null,
};

/** A value a second person approves, unless it is told to be something else. */
export function workLine({
  facts,
  ...line
}: Partial<Omit<WorkLine, 'facts'>> & { facts?: Partial<WorkLine['facts']> } = {}): WorkLine {
  const id = line.id ?? DEAL_IDS.valuation4;
  const kind = line.kind ?? 'valuation';
  return {
    key: `${kind}:${id}`,
    kind,
    step: 'approve_value',
    id,
    about: POSITION,
    with: { person: null, roles: ['deal_team'] },
    since: '2025-06-20',
    due: null,
    when: 'no_date',
    mine: 'role',
    barred: false,
    rowVersion: 3,
    ...line,
    facts: {
      text: null,
      code: null,
      periodEnd: null,
      version: null,
      amount: null,
      currency: null,
      count: null,
      on: null,
      by: null,
      payment: null,
      pair: null,
      ...(facts ??
        (kind === 'valuation'
          ? { periodEnd: TODAY, version: 1, amount: '31500000.00', currency: 'USD' }
          : {})),
    },
  };
}

/** The page the API answers with for these lines, counted as it counts them. */
export function workPage(lines: readonly WorkLine[], page: Partial<WorkPage> = {}): WorkPage {
  const count = (counts: (line: WorkLine) => boolean): number => lines.filter(counts).length;
  return {
    asOf: TODAY,
    lines: [...lines],
    more: 0,
    counts: {
      mine: count(({ mine }) => mine !== null),
      everyone: lines.length,
      secondPerson: count(({ barred }) => barred),
      nobody: count(isNobodys),
    },
    kinds: WORK_KINDS.map((kind) => ({
      kind,
      mine: count((line) => line.kind === kind && line.mine !== null),
      everyone: count((line) => line.kind === kind),
      nobody: count((line) => line.kind === kind && isNobodys(line)),
    })).filter(({ everyone }) => everyone > 0),
    hidden: [],
    ...page,
  };
}
