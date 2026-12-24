import type {
  GivenByHand,
  LabelTrial,
  PapersByManager,
  PapersOfManager,
  RememberedLabel,
} from '@pb/contracts';
import { USER_ID } from './fixtures-valuations.js';

/*
 * What the papers of two made-up managers call their figures, as the API answers it (docs/18
 * section 29): one label that waits, one that is in use and one that is off. Synthetic data only
 * (docs/12 section 4).
 */

const idOf = (n: number): string => `00000000-0000-4000-8000-${String(800 + n).padStart(12, '0')}`;

export const LABELLED = {
  growth: { id: idOf(1), name: 'Example Growth Partners' },
  harvest: { id: idOf(2), name: 'Sample Harvest Capital' },
  ...{ waiting: idOf(11), inUse: idOf(12), off: idOf(13) },
  ...{ march: idOf(21), june: idOf(22), older: idOf(23) },
  /** The rows of a paper with two of our accounts, and one whose manager is not on record. */
  ...{ row: idOf(31), second: idOf(32), nobodys: idOf(33) },
  /** Whoever is signed in on a test page (rolePrincipal), and a colleague. */
  me: { id: USER_ID.ops, name: 'Avery Example' },
  other: { id: idOf(42), name: 'Robin Sample' },
} as const;

export const CLOSING = { key: 'value', label: 'Closing balance' };
export const UNFUNDED = { key: 'unfunded', label: 'Unfunded' };

export const trialOf = (over: Partial<LabelTrial> = {}): LabelTrial => ({
  at: '2026-07-14T14:00:00.000Z',
  ...{ tried: 5, silent: 2, right: 2, same: 1, more: [], moreHidden: 0, unread: 0, beyond: 0 },
  ...over,
});

export const labelOf = (over: Partial<RememberedLabel> = {}): RememberedLabel => ({
  id: LABELLED.waiting,
  manager: LABELLED.growth,
  paperKind: 'capital_account',
  paper: 'Capital account statement',
  label: 'Your interest stands at',
  readsAs: 'Capital balance',
  field: CLOSING,
  seenOn: { documentId: LABELLED.june, title: 'Growth IV June', page: 2 },
  state: 'proposed',
  trial: trialOf(),
  proposedBy: LABELLED.other,
  proposedAt: '2026-07-14T14:00:00.000Z',
  ...{ decidedBy: null, decidedAt: null, decisionReason: null },
  rowVersion: 1,
  ...over,
});

export const inUseLabel = (over: Partial<RememberedLabel> = {}): RememberedLabel =>
  labelOf({
    ...{ id: LABELLED.inUse, manager: LABELLED.harvest, label: 'Still to be drawn' },
    ...{ readsAs: 'Unfunded commitment', field: UNFUNDED, state: 'in_use', rowVersion: 2 },
    ...{ decidedBy: LABELLED.me, decidedAt: '2026-07-20T15:30:00.000Z' },
    ...over,
  });

export const offLabel = (over: Partial<RememberedLabel> = {}): RememberedLabel =>
  labelOf({
    ...{ id: LABELLED.off, label: 'Money sent in', field: { key: 'paidIn', label: 'Paid in' } },
    ...{ readsAs: 'Contributions', state: 'off', rowVersion: 3 },
    ...{ decidedBy: LABELLED.me, decidedAt: '2026-08-03T09:00:00.000Z' },
    decisionReason: 'It stands over what was sent in the year since July',
    ...over,
  });

export const papersOf = (over: Partial<PapersOfManager> = {}): PapersOfManager => ({
  manager: LABELLED.growth,
  paperKind: 'capital_account',
  paper: 'Capital account statement',
  ...{ papers: 5, figures: 48, byHand: 4 },
  fields: [
    { ...CLOSING, times: 3 },
    { ...UNFUNDED, times: 1 },
  ],
  ...over,
});

export const papersByManagerFixture = (over: Partial<PapersByManager> = {}): PapersByManager => ({
  papers: [
    papersOf(),
    papersOf({
      manager: LABELLED.harvest,
      ...{ paperKind: 'capital_call', paper: 'Capital call notice' },
      ...{ papers: 1200, figures: 6000, byHand: 0, fields: [] },
    }),
  ],
  labels: [labelOf(), inUseLabel(), offLabel()],
  ...over,
});

export const givenOf = (over: Partial<GivenByHand> = {}): GivenByHand => ({
  rowId: LABELLED.row,
  field: CLOSING,
  manager: LABELLED.growth,
  remembered: null,
  ...over,
});
