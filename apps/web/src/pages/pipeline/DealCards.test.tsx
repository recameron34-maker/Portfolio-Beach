import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import type { DealDossier, OpportunityDetail, PaperVersion } from '@pb/contracts';
import type { ActionLog } from '../../lib/workflow.js';
import { clearTaxonomyLabels, registerTaxonomyLabels } from '../../lib/format.js';
import { mockApi, ok, problemFixture } from '../../test/api-mock.js';
import type { MockRoutes } from '../../test/api-mock.js';
import {
  checkFixture,
  committeeFixture,
  DEAL_PATHS,
  DOSSIER_ID,
  dossierFixture,
  earlierDealFixture,
  matchFixture,
  PEOPLE,
  paperPartFixture,
  splitVersionFixture,
  tallyFixture,
  voteFixture,
} from '../../test/fixtures-dossier.js';
import {
  OPP_ID,
  opportunityDetailFixture,
  PIPE_ID,
  PIPE_PATHS,
  taxonomyFixture,
} from '../../test/fixtures-pipeline.js';
import {
  sentPosts,
  sentRequests,
  USER_ID,
  vehicleListFixture,
} from '../../test/fixtures-valuations.js';
import { ID, investmentFixture, pooledFixture } from '../../test/fixtures.js';
import { renderWithQuery } from '../../test/render.js';
import { BackgroundCard } from './DealBackground.js';
import { ConflictCard } from './DealConflict.js';
import { EarlierFundsCard, MemoryCard } from './DealMemory.js';
import { EndedCard, NextCard, OfferCard } from './DealNext.js';
import { PapersCard } from './DealPapers.js';
import { SplitCard } from './DealSplit.js';
import { VotesCard } from './DealVotes.js';

vi.mock('../../app/env.js', () => ({ previewMode: true, privateMode: false }));
vi.mock('@tanstack/react-router', async () =>
  (await import('../../test/router-mock.js')).routerMock(),
);

/* What stands beside a deal, card by card (docs/04 M5): what each says, and what it sends. */

const ID_OF_DEAL = OPP_ID.diligence;
const TIMEOUT = { timeout: 15_000 };
const deal = (overrides: Partial<OpportunityDetail> = {}): OpportunityDetail =>
  opportunityDetailFixture(overrides);
const said = vi.fn<ActionLog['record']>();
const log: ActionLog = { latest: null, entries: [], record: said, list: vi.fn() };

const show = (card: ReactElement, routes: MockRoutes = {}): ReturnType<typeof renderWithQuery> => {
  mockApi({ [PIPE_PATHS.vehicles]: ok(vehicleListFixture()), ...routes });
  return renderWithQuery(card);
};
/** The route answers with the dossier as it stands after the command. */
const answers = (path: string, after: Partial<DealDossier> = {}): MockRoutes => ({
  [path]: ok(dossierFixture(after)),
});
const type = (label: string | RegExp, value: string): void => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
async function choose(label: string | RegExp, option: string): Promise<void> {
  await userEvent.click(screen.getByRole('combobox', { name: label }));
  await userEvent.click(await screen.findByRole('option', { name: option }, TIMEOUT));
}
const press = (name: string | RegExp): Promise<void> =>
  userEvent.click(screen.getByRole('button', { name }));
const saidLast = async (tone: 'good' | 'bad', words: string | RegExp): Promise<void> =>
  waitFor(() => {
    const [lastTone, text] = said.mock.lastCall ?? [];
    expect(text).toMatch(words);
    expect(lastTone).toBe(tone);
  });

beforeEach(() => {
  registerTaxonomyLabels(taxonomyFixture().domains.flatMap((d) => d.terms));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  said.mockClear();
  clearTaxonomyLabels();
});

describe('what comes next, and what we are offered', () => {
  it('says what a deal is due first, the next step in words and who leads it', () => {
    show(
      <NextCard
        detail={deal({
          answerBy: '2025-07-04',
          expectedClose: '2025-09-30',
          nextStep: 'Call the lender about the terms',
          due: { what: 'answer', on: '2025-07-04', state: 'due_soon', isParked: false },
        })}
      />,
    );
    const card = screen.getByTestId('deal-next');
    expect(within(card).getByText('Answer by Jul 4, 2025').closest('.pb-badge')).toHaveClass(
      'pb-badge-watch',
    );
    const table = within(card).getByRole('table', { name: 'What comes next' });
    expect(table).toHaveTextContent('Next stepCall the lender about the terms');
    expect(table).toHaveTextContent('Expected closeSep 30, 2025');
    expect(table).toHaveTextContent('Deal leadBlake Mbeki');
    expect(table).not.toHaveTextContent('Parked until');
  });

  it('gives the day of its closing once it closes by one, in place of the day that was expected', () => {
    const closing: OpportunityDetail['closing'] = {
      id: PIPE_ID.closing,
      closeDate: '2025-10-15',
      commitmentAmount: '5000000.00',
      currency: 'USD',
      state: 'Open',
      opsConfirmedBy: null,
      opsConfirmedAt: null,
      itemsOpen: 0,
      itemsRequiredOpen: 0,
      allocationTieOut: {
        commitment: '5000000.00',
        allocated: '5000000.00',
        difference: '0.00',
        tiedOut: true,
        hiddenLines: 0,
      },
    };
    const dates = { expectedClose: '2025-09-30', closing };
    const table = (): HTMLElement => screen.getByRole('table', { name: 'What comes next' });
    show(<NextCard detail={deal({ ...dates, stage: 'Closing' })} />);
    expect(table()).toHaveTextContent('Close dateOct 15, 2025');
    expect(table()).not.toHaveTextContent('Expected close');
    cleanup();
    // The closing of a round before says nothing of this one.
    show(<NextCard detail={deal({ ...dates, stage: 'Diligence' })} />);
    expect(table()).toHaveTextContent('Expected closeSep 30, 2025');
  });

  it('says so when nobody has said what comes next', () => {
    show(<NextCard detail={deal()} />);
    expect(screen.getByTestId('deal-next-empty')).toHaveTextContent(
      'No next step and no date is on record',
    );
  });

  it('gives each term of the offer with where it was read, and a gap where one is not on record', () => {
    show(
      <OfferCard
        detail={deal()}
        dossier={dossierFixture({
          offer: {
            strategy: 'strategy.buyout',
            roundSize: '400000000.00',
            offeredAmount: '12500000.00',
            offeredFee: '0.0125',
            offeredCarry: null,
            offeredCostShare: null,
            termsFrom: 'Term sheet of 2 June',
            sources: [
              {
                term: 'offeredFee',
                from: 'Term sheet of 2 June',
                fileName: null,
                sheet: null,
                row: null,
                on: '2025-06-03',
              },
              {
                term: 'roundSize',
                from: null,
                fileName: 'old-deals.xlsx',
                sheet: 'Deals',
                row: 14,
                on: '2025-05-01',
              },
            ],
          },
        })}
      />,
    );
    const rows = within(screen.getByRole('table', { name: 'What we are offered' })).getAllByRole(
      'row',
    );
    const line = (name: RegExp): string =>
      rows.find((row) => name.test(row.textContent ?? ''))?.textContent ?? '';
    // A fee keeps every digit it was given.
    expect(line(/^Fee/)).toContain('1.25%Term sheet of 2 June (typed in on Jun 3, 2025)');
    expect(line(/^Size of the round/)).toContain(
      '$400.0Mold-deals.xlsx, sheet Deals, row 14, taken in on May 1, 2025',
    );
    expect(line(/^Carry/)).toMatch(/-$/);
  });
});

describe('what became of a deal we passed on', () => {
  const passed = deal({ stage: 'Passed', passReasonCode: 'pass_reason.valuation' });

  it('asks for the line, the source and the day before it sends anything, then sends them', async () => {
    show(
      <EndedCard detail={passed} dossier={dossierFixture()} roles={['deal_team']} log={log} />,
      answers(DEAL_PATHS.followUps(ID_OF_DEAL)),
    );
    expect(screen.getByTestId('deal-follow-ups-empty')).toHaveTextContent(
      'Nobody has said what became of this deal yet',
    );
    await press('Record it');
    expect(await screen.findByText('Say what became of it.')).toBeInTheDocument();
    expect(screen.getByText('Name the source.')).toBeInTheDocument();
    expect(screen.getByText('Give the day.')).toBeInTheDocument();
    expect(sentPosts()).toEqual([]);

    type(/What became of it/, 'Sold two years later at three times the cost');
    type(/Where you read it/, 'Trade press');
    type(/Known on/, '2025-06-01');
    await press('Record it');
    await saidLast('good', 'What became of the deal is on record');
    expect(sentPosts()).toEqual([
      [
        DEAL_PATHS.followUps(ID_OF_DEAL),
        {
          knownOn: '2025-06-01',
          what: 'Sold two years later at three times the cost',
          source: 'Trade press',
        },
      ],
    ]);
  });

  it('shows how a deal brought in finished ended, and asks nothing more of one that was taken', () => {
    show(
      <EndedCard
        detail={deal({ stage: 'Closed', outcome: 'deal_outcome.taken', decidedOn: null })}
        dossier={dossierFixture({ askedAmount: '20000000.00', receivedAmount: '18000000.00' })}
        roles={['deal_team']}
        log={log}
      />,
    );
    const card = screen.getByTestId('deal-ended');
    // A day nobody gave is said to be one.
    expect(card).toHaveTextContent('AnswerTaken, decision date not given');
    expect(card).toHaveTextContent('We asked for$20.0M');
    expect(card).toHaveTextContent('We received$18.0M');
    expect(within(card).queryByTestId('deal-follow-up-form')).toBeNull();
  });
});

describe('is there a conflict', () => {
  const conflicts = (over: Partial<DealDossier['conflicts']> = {}): DealDossier =>
    dossierFixture({
      conflicts: {
        isRequired: true,
        matches: [],
        readsRestrictedNames: false,
        checks: [],
        ...over,
      },
    });
  const card = (
    dossier: DealDossier,
    roles: string[],
    userId: string,
    over: Partial<OpportunityDetail> = {},
  ): ReactElement => (
    <ConflictCard detail={deal(over)} dossier={dossier} roles={roles} userId={userId} log={log} />
  );

  it('shows an approver the same names with where they stand, and sends what was found of them', async () => {
    show(
      card(
        conflicts({
          readsRestrictedNames: true,
          matches: [
            matchFixture(),
            matchFixture({
              entity: 'restricted_name',
              entityId: DOSSIER_ID.restricted,
              name: 'Dune Logistics',
              where: 'We sit on its board',
              by: 'other_name',
              recordId: null,
            }),
          ],
        }),
        ['approver'],
        USER_ID.approver,
      ),
      answers(DEAL_PATHS.conflictChecks(ID_OF_DEAL)),
    );
    const table = screen.getByRole('table', { name: 'Names on record that are the same' });
    const [ours, restricted] = within(table).getAllByRole('row').slice(1);
    expect(ours).toHaveTextContent('Our positionHeld by Beach Co-Invest Fund IHeld now');
    expect(within(ours!).getByRole('link')).toHaveAttribute('href', `/portfolio/${ID.inv1}`);
    expect(restricted).toHaveTextContent('Restricted nameWe sit on its board');
    expect(within(restricted!).queryByRole('link')).toBeNull();

    await press('Record it');
    expect(await screen.findByText('Say whether there is a conflict.')).toBeInTheDocument();
    await choose(/Is there a conflict/, 'Cleared with conditions');
    await press('Record it');
    expect(await screen.findByText('Say under which conditions it is cleared.')).toBeVisible();
    expect(sentPosts()).toEqual([]);
    type(/^Conditions/, 'Our board member takes no part');
    await press('Record it');
    await saidLast('good', 'Conflict check recorded: Cleared with conditions');
    expect(sentPosts()).toEqual([
      [
        DEAL_PATHS.conflictChecks(ID_OF_DEAL),
        {
          result: 'cleared_with_conditions',
          conditions: 'Our board member takes no part',
          // The answer says which names were on the page, so none that came since counts as seen.
          seen: [
            { entity: 'investment', entityId: ID.inv1 },
            { entity: 'restricted_name', entityId: DOSSIER_ID.restricted },
          ],
        },
      ],
    ]);
  });

  it('marks a name that was not before whoever answered last, and says how to find one written otherwise', () => {
    const seen = matchFixture();
    const late = matchFixture({
      entity: 'restricted_name',
      entityId: DOSSIER_ID.restricted,
      name: 'Dune Logistics',
      where: 'We sit on its board',
      by: 'other_name',
      recordId: null,
    });
    const checks = [checkFixture({ matches: [{ entity: seen.entity, entityId: seen.entityId }] })];
    const gates = {
      ...deal().gates,
      conflict: { required: true, ok: true, result: 'none' as const },
    };
    const dossier = conflicts({ readsRestrictedNames: true, matches: [seen, late], checks });
    const view = show(card(dossier, ['approver'], USER_ID.approver, { gates }));
    const table = screen.getByRole('table', { name: 'Names on record that are the same' });
    const [old, added] = within(table).getAllByRole('row').slice(1);
    expect(old).not.toHaveTextContent('New since');
    expect(added).toHaveTextContent('New since the last answer');
    expect(screen.getByTestId('conflict-new-names')).toHaveTextContent(
      '1 name was not before Harper Lindqvist, who answered last. Somebody other than the deal lead looks at it and answers again.',
    );
    expect(screen.getByTestId('deal-conflict')).toHaveTextContent(
      'A name that is written otherwise, as a short name or with another legal form, is found only once the company or the fund on record is also known by it.',
    );
    view.unmount();

    // While the look is asked anew every name is to be looked at, so none is marked.
    const asked = { ...deal().gates, conflict: { required: true, ok: false, result: null } };
    show(card(dossier, ['approver'], USER_ID.approver, { gates: asked }));
    expect(screen.queryByTestId('conflict-new-names')).toBeNull();
    expect(screen.getByTestId('deal-conflict')).not.toHaveTextContent('New since');
  });

  it('tells a reader who does not read the restricted names the same, whether one matches or not', () => {
    show(card(conflicts(), ['deal_team'], USER_ID.deal));
    expect(screen.getByTestId('conflict-none')).toHaveTextContent(
      'No name of this deal is on record elsewhere',
    );
    expect(screen.getByTestId('conflict-restricted')).toHaveTextContent(
      'There is also a list of restricted names. An approver compares it before saying whether there is a conflict.',
    );
    // The form is an approver's; a person it is not for sees one line and why.
    const form = screen.getByTestId('conflict-form');
    expect(within(form).queryByRole('combobox')).toBeNull();
    expect(within(form).getByRole('button', { name: 'Record it' })).toBeDisabled();
    expect(form).toHaveTextContent('Needs approver');
  });

  it('keeps the form from the deal lead, and says when an answer is from before a reopen', () => {
    show(
      card(
        conflicts({ checks: [checkFixture({ note: 'Nothing found' })] }),
        ['approver', 'deal_team'],
        USER_ID.deal,
        {
          gates: {
            ...deal().gates,
            conflict: { required: true, ok: false, result: null },
          },
        },
      ),
    );
    expect(screen.getByRole('button', { name: 'Record it' })).toBeDisabled();
    expect(screen.getByTestId('conflict-form')).toHaveTextContent(
      'You lead this deal: somebody else says whether there is a conflict',
    );
    expect(screen.getByTestId('conflict-asked-again')).toHaveTextContent('it is asked again');
    expect(screen.getByRole('table', { name: 'What was said of it' })).toHaveTextContent(
      'No conflictNothing foundHarper Lindqvist',
    );
  });
});

describe('that a background check was made', () => {
  const background = (
    over: Partial<NonNullable<DealDossier['background']>> = {},
  ): NonNullable<DealDossier['background']> => ({
    isRequired: true,
    subjects: [
      { kind: 'sponsor', contactId: null, name: 'Kelpwood Capital Partners' },
      { kind: 'contact', contactId: ID.user, name: 'Robin Example' },
    ],
    checks: [],
    ...over,
  });
  const open = {
    id: DOSSIER_ID.background,
    subject: 'sponsor' as const,
    name: 'Kelpwood Capital Partners',
    state: 'Open' as const,
    madeBy: null,
    madeOn: null,
    outcome: null,
    requestedBy: PEOPLE.LEAD,
    reviewedBy: null,
  };
  const card = (over: Parameters<typeof background>[0], userId: string): ReactElement => (
    <BackgroundCard
      detail={deal()}
      background={background(over)}
      roles={['deal_team', 'approver']}
      userId={userId}
      log={log}
    />
  );

  it('asks for a check on a person of the sponsor, and has no field for a finding', async () => {
    show(card({}, USER_ID.deal), answers(DEAL_PATHS.backgroundChecks(ID_OF_DEAL)));
    const shown = screen.getByTestId('deal-background');
    expect(shown).toHaveTextContent('Only that a check was made is kept');
    expect(shown).toHaveTextContent('Asked for before the committee');
    await choose(/On whom/, 'Robin Example (person)');
    await press('Ask for a check');
    await saidLast('good', 'Background check on Robin Example asked for');
    expect(sentPosts()).toEqual([
      [DEAL_PATHS.backgroundChecks(ID_OF_DEAL), { subject: 'contact', contactId: ID.user }],
    ]);
    expect(within(shown).queryByRole('textbox')).toBeNull();
  });

  it('is recorded by somebody other than who asked: by whom, on which day and the outcome word', async () => {
    show(
      card({ checks: [open] }, USER_ID.approver),
      answers(DEAL_PATHS.backgroundCommands(ID_OF_DEAL, open.id)),
    );
    await press('Record, Kelpwood Capital Partners');
    const form = screen.getByTestId('background-record-form');
    // Three things and no more: nowhere to write what it found.
    expect(
      within(form)
        .getAllByRole('textbox')
        .map((f) => f.getAttribute('type')),
    ).toEqual(['text']);
    type(/Made by/, 'Example Checks Ltd');
    type(/Made on/, '2025-06-12');
    await choose(/Outcome/, 'Clear');
    await press('Record it');
    await saidLast('good', 'Background check on Kelpwood Capital Partners recorded: Clear');
    expect(sentPosts()).toEqual([
      [
        DEAL_PATHS.backgroundCommands(ID_OF_DEAL, open.id),
        {
          command: 'record',
          madeBy: 'Example Checks Ltd',
          madeOn: '2025-06-12',
          outcome: 'clear',
        },
      ],
    ]);
    cleanup();

    show(card({ checks: [open] }, USER_ID.deal));
    await press('Record, Kelpwood Capital Partners');
    expect(screen.getByTestId('background-record-form')).toHaveTextContent(
      'You asked for this check: somebody else records what came of it',
    );
    expect(screen.getByRole('button', { name: 'Record it' })).toBeDisabled();
  });
});

describe('the votes of the committee', () => {
  const votes = (over: Partial<DealDossier['votes']> = {}): DealDossier =>
    dossierFixture({
      committee: committeeFixture(),
      votes: { mayVote: true, votes: [voteFixture()], tally: tallyFixture(), ...over },
    });
  const card = (dossier: DealDossier, userId: string): ReactElement => (
    <VotesCard detail={deal({ stage: 'IC' })} dossier={dossier} userId={userId} log={log} />
  );

  it('is not there for a team without a committee', () => {
    show(card(dossierFixture(), USER_ID.approver));
    expect(screen.queryByTestId('deal-votes')).toBeNull();
  });

  it('waits for no vote of a member who cannot open the deal', () => {
    const [lead, ops] = tallyFixture().waiting;
    const waiting = [{ ...lead!, gone: true }, ops!];
    show(card(votes({ tally: tallyFixture({ waiting }) }), USER_ID.deal));
    expect(screen.getByTestId('vote-tally')).toHaveTextContent(
      'No vote yet from Rowan Castellanos. Blake Mbeki cannot open this deal, so that vote is not waited for.',
    );
  });

  it('tells a member whose seat only reads why no vote is asked of them', () => {
    show(card(votes({ mayVote: false }), USER_ID.deal));
    expect(screen.queryByTestId('vote-form')).toBeNull();
    expect(screen.getByTestId('deal-votes')).toHaveTextContent(
      'You are named as a member, and your seat can only read. Ask an approver to name somebody else.',
    );
    cleanup();
    // Whoever is no member is told nothing of the kind, nor is a member once the round is decided.
    show(card(votes({ mayVote: false }), 'nobody-of-the-committee'));
    expect(screen.getByTestId('deal-votes')).not.toHaveTextContent('your seat can only read');
    cleanup();
    show(card(votes({ mayVote: false, tally: null }), USER_ID.deal));
    expect(screen.getByTestId('deal-votes')).not.toHaveTextContent('your seat can only read');
  });

  it('says where the votes stand and who has not voted, and asks a member for a vote and why', async () => {
    show(card(votes(), USER_ID.deal), answers(DEAL_PATHS.votes(ID_OF_DEAL)));
    expect(screen.getByTestId('deal-votes')).toHaveTextContent('3 members, 2 needed to decide');
    expect(screen.getByTestId('vote-tally')).toHaveTextContent(
      '1 for 1 of 3 members voted and 2 are needed No vote yet from Blake Mbeki and Rowan Castellanos.',
    );
    await press('Vote');
    expect(await screen.findByText('Choose your vote.')).toBeInTheDocument();
    expect(screen.getByText('Say why in a line or more.')).toBeInTheDocument();
    expect(sentPosts()).toEqual([]);
    await choose(/Your vote/, 'I stand aside from this deal');
    type(/^Why/, 'I know the founder');
    await press('Vote');
    await saidLast('good', 'Your vote is on record');
    expect(sentPosts()).toEqual([
      [DEAL_PATHS.votes(ID_OF_DEAL), { vote: 'aside', comment: 'I know the founder' }],
    ]);
  });

  it('keeps an earlier vote on the page once it no longer counts, and offers to vote again', () => {
    show(
      card(
        votes({
          votes: [
            voteFixture({ vote: 'against', comment: 'The price rose' }),
            voteFixture({ id: DOSSIER_ID.check, counts: false }),
          ],
        }),
        USER_ID.approver,
      ),
    );
    const rows = within(screen.getByRole('table', { name: 'Votes of the committee' }))
      .getAllByRole('row')
      .slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toHaveTextContent('Earlier, no longer counted');
    expect(screen.getByRole('button', { name: 'Vote again' })).toBeEnabled();
  });

  it('gives somebody who is no member, or came too late, no form', () => {
    show(card(votes({ mayVote: false, tally: null }), USER_ID.ops));
    expect(screen.queryByTestId('vote-form')).toBeNull();
    expect(screen.getByTestId('deal-votes')).toHaveTextContent('This round is decided.');
  });
});

describe('the shares between our vehicles', () => {
  const [first, second] = vehicleListFixture().items;
  const A = { id: first!.id, name: first!.name };
  const B = { id: second!.id, name: second!.name };
  const split = (over: Partial<DealDossier['split']> = {}): DealDossier =>
    dossierFixture({
      split: {
        policy: { order: ['capital_left', 'asked'], roundTo: '1000.00' },
        amount: '10000000.00',
        amountFrom: 'offered',
        vehicles: [
          { ...A, asked: '15000000.00', capitalLeft: null },
          { ...B, asked: '5000000.00', capitalLeft: null },
        ],
        versions: [],
        ...over,
      },
    });
  const card = (dossier: DealDossier, roles: string[], userId: string): ReactElement => (
    <SplitCard
      detail={deal({ stage: 'Approved' })}
      dossier={dossier}
      roles={roles}
      userId={userId}
      log={log}
    />
  );
  const share = (name: string): HTMLElement =>
    screen.getByRole('textbox', { name: `Share, ${name}` });

  it('starts from what the policy gives, to the cent, and one press puts it in force', async () => {
    show(card(split(), ['deal_team'], USER_ID.deal), answers(DEAL_PATHS.splits(ID_OF_DEAL)));
    expect(share(A.name)).toHaveValue('7500000.00');
    expect(share(B.name)).toHaveValue('2500000.00');
    expect(screen.getByTestId('split-policy')).toHaveTextContent(
      'The policy shares by what each vehicle asked for. Each share is rounded down to 1,000.',
    );
    expect(screen.queryByLabelText(/Why it is not what the policy gives/)).toBeNull();
    await press('Use these shares');
    await saidLast('good', 'The shares of the policy are in force');
    expect(sentPosts()).toEqual([
      [
        DEAL_PATHS.splits(ID_OF_DEAL),
        {
          amount: '10000000.00',
          lines: [
            { vehicleId: A.id, amount: '7500000.00' },
            { vehicleId: B.id, amount: '2500000.00' },
          ],
        },
      ],
    ]);
  });

  it('shares by what each vehicle has left once that is on record, and shows it only then', () => {
    const left = (): HTMLElement | null =>
      screen.queryByRole('columnheader', { name: 'Left to invest' });
    show(card(split(), ['deal_team'], USER_ID.deal));
    expect(left()).toBeNull();
    cleanup();
    const vehicles = [
      { ...A, asked: '15000000.00', capitalLeft: '10000000.00' },
      { ...B, asked: '5000000.00', capitalLeft: '30000000.00' },
    ];
    show(card(split({ vehicles }), ['deal_team'], USER_ID.deal));
    expect(left()).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '30,000,000.00' })).toBeInTheDocument();
    expect(share(A.name)).toHaveValue('2500000.00');
    expect(share(B.name)).toHaveValue('7500000.00');
    expect(screen.getByTestId('split-policy')).toHaveTextContent(
      'The policy shares by what each vehicle has left to invest.',
    );
  });

  it('asks a deal with no vehicle for one, and for the rest once it is there', async () => {
    show(
      card(split({ vehicles: [], amount: null, amountFrom: null }), ['deal_team'], USER_ID.deal),
    );
    expect(screen.getByTestId('split-policy')).toHaveTextContent(
      'No vehicle is on the deal yet: say which ones take part.',
    );
    expect(screen.queryByRole('table', { name: 'Shares by vehicle' })).toBeNull();
    expect(screen.queryByTestId('split-form')).toBeNull();
    await choose('Add a vehicle', A.name);
    const asked = screen.getByRole('textbox', { name: `Asked for, ${A.name}` });
    const why = (): HTMLElement | null =>
      screen.queryByLabelText(/Why it is not what the policy gives/);
    expect(screen.getByTestId('split-form')).toHaveTextContent('Say how much there is to share');
    type(/^Amount to share/, '4000000.00');
    expect(screen.getByTestId('split-form')).toHaveTextContent('Every vehicle needs what it asked');
    // Nothing is on the deal to differ from yet, so nobody is asked why it does.
    expect(why()).toBeNull();
    fireEvent.change(asked, { target: { value: '4000000.00' } });
    // Shared as the policy has it, and still an amount that nothing on record gives.
    expect(share(A.name)).toHaveValue('4000000.00');
    expect(why()).toBeNull();
    expect(screen.getByLabelText(/Where this amount comes from/)).toBeInTheDocument();
    fireEvent.change(share(A.name), { target: { value: '3000000.00' } });
    expect(why()).toBeInTheDocument();
  });

  it('says who shares it out to whoever may not', () => {
    show(card(split(), ['approver'], USER_ID.approver));
    expect(screen.getByTestId('split-empty')).toHaveTextContent(
      'Not shared out yet. The deal team or operations do that, from what the policy gives each vehicle.',
    );
    expect(screen.queryByTestId('split-form')).toBeNull();
    cleanup();
    vi.restoreAllMocks();

    // Its lines say what each vehicle received, though no split was ever sent.
    const byHand = deal({
      stage: 'Closing',
      allocationTotals: {
        lines: 2,
        hiddenLines: 0,
        requested: '20000000.00',
        received: '20000000.00',
        missingReceived: 0,
      },
    });
    show(
      <SplitCard
        detail={byHand}
        dossier={dossierFixture()}
        roles={['viewer']}
        userId={USER_ID.approver}
        log={log}
      />,
    );
    expect(screen.getByTestId('split-empty')).toHaveTextContent(
      'Not shared out by the policy. What each vehicle asked for and received stands under Allocations.',
    );
    cleanup();
    vi.restoreAllMocks();

    show(
      card(
        split({ versions: [splitVersionFixture({ state: 'Approved' })] }),
        ['approver'],
        USER_ID.approver,
      ),
    );
    expect(screen.getByTestId('split-1')).toHaveTextContent('Together20,000,000.00');
    expect(screen.queryByText('Share it out again')).toBeNull();
  });

  it('says when what there is to share is not what the shares come to, in force or waiting for an approver', () => {
    const versions = [splitVersionFixture({ state: 'Approved' })];
    const note = (): HTMLElement | null => screen.queryByTestId('split-moved');
    show(card(split({ versions, amountFrom: 'approved' }), ['viewer'], USER_ID.approver));
    expect(note()).toHaveTextContent(
      'These shares come to 20,000,000.00. On record now is 10,000,000.00, what the committee approved.',
    );
    cleanup();
    show(card(split({ versions, amount: '20000000' }), ['deal_team'], USER_ID.deal));
    expect(note()).toBeNull();
    cleanup();
    show(card(split({ versions: [splitVersionFixture()] }), ['approver'], USER_ID.approver));
    expect(note()).toHaveTextContent('These shares come to 20,000,000.00. On record now is');
    cleanup();
    // A deal that is over is shared as it was closed.
    show(
      <SplitCard
        detail={deal({ stage: 'Closed' })}
        dossier={split({ versions })}
        roles={['deal_team']}
        userId={USER_ID.deal}
        log={log}
      />,
    );
    expect(note()).toBeNull();
  });

  it('holds shares that do not add up to the amount, and asks why for others than the policy gives', async () => {
    show(card(split(), ['deal_team'], USER_ID.deal), answers(DEAL_PATHS.splits(ID_OF_DEAL)));
    fireEvent.change(share(A.name), { target: { value: '7500000.01' } });
    const send = screen.getByRole('button', { name: 'Send for approval' });
    expect(send).toBeDisabled();
    expect(screen.getByTestId('split-form')).toHaveTextContent(
      'The shares come to 0.01 more than the amount',
    );
    fireEvent.change(share(B.name), { target: { value: '2499999.99' } });
    expect(send).toBeEnabled();
    await userEvent.click(send);
    expect(await screen.findByText('Give the reason.')).toBeInTheDocument();
    expect(sentPosts()).toEqual([]);
    type(/Why it is not what the policy gives/, 'The second vehicle is nearly invested');
    await userEvent.click(send);
    await saidLast('good', 'The split waits for an approver');
    expect(sentPosts()[0]?.[1]).toEqual({
      amount: '10000000.00',
      lines: [
        { vehicleId: A.id, amount: '7500000.01' },
        { vehicleId: B.id, amount: '2499999.99' },
      ],
      reason: 'The second vehicle is nearly invested',
    });
  });

  it('keeps the shares a person typed when the deal changes under them, and starts anew once they are sent', async () => {
    const C = { id: DOSSIER_ID.fund, name: 'Sample Beach Co-Invest IX' };
    const later = split({
      amount: '9000000.00',
      amountFrom: 'approved',
      vehicles: [...split().split.vehicles, { ...C, asked: '1000000.00', capitalLeft: null }],
    });
    function Changing(): ReactElement {
      const [dossier, setDossier] = useState(split());
      return (
        <>
          <button onClick={() => setDossier(later)}>The deal changes</button>
          {card(dossier, ['deal_team'], USER_ID.deal)}
        </>
      );
    }
    show(<Changing />, answers(DEAL_PATHS.splits(ID_OF_DEAL)));
    fireEvent.change(share(A.name), { target: { value: '7000000.00' } });
    fireEvent.change(share(B.name), { target: { value: '3000000.00' } });
    type(/Why it is not what the policy gives/, 'The second vehicle has more to invest');

    // The committee approves less, and somebody puts a third vehicle on the deal.
    await press('The deal changes');
    expect(share(A.name)).toHaveValue('7000000.00');
    expect(share(B.name)).toHaveValue('3000000.00');
    expect(screen.getByLabelText(/Why it is not what the policy gives/)).toHaveValue(
      'The second vehicle has more to invest',
    );
    // What nobody typed follows the record: the amount, and the third vehicle by the policy.
    expect(screen.getByLabelText(/^Amount to share/)).toHaveValue('9000000.00');
    expect(share(C.name)).toHaveValue('428000.00');
    expect(screen.getByTestId('split-form')).toHaveTextContent(
      'The shares come to 1,428,000.00 more than the amount',
    );
    fireEvent.change(share(A.name), { target: { value: '5572000.00' } });
    await press('Send for approval');
    await saidLast('good', 'The split waits for an approver');
    expect(sentPosts()[0]?.[1]).toEqual({
      amount: '9000000.00',
      lines: [
        { vehicleId: A.id, amount: '5572000.00' },
        { vehicleId: B.id, amount: '3000000.00' },
        { vehicleId: C.id, amount: '428000.00' },
      ],
      reason: 'The second vehicle has more to invest',
    });
    expect(share(A.name)).toHaveValue('6429000.00');
    expect(screen.queryByLabelText(/Why it is not what the policy gives/)).toBeNull();
  });

  it('is answered by an approver who did not prepare it; its preparer can only take it back', async () => {
    const waiting = splitVersionFixture();
    const answer = DEAL_PATHS.splitCommands(ID_OF_DEAL, waiting.id);
    show(card(split({ versions: [waiting] }), ['approver'], USER_ID.approver), answers(answer));
    // While one waits, no other can be sent.
    expect(screen.queryByTestId('split-form')).toBeNull();
    expect(screen.getByTestId('split-1')).toHaveTextContent('Waiting for an approver');
    expect(screen.getByRole('table', { name: 'Split 1' })).toHaveTextContent(
      'Together20,000,000.00',
    );
    await press('Send back');
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Reason/), 'Keep to the policy');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send back' }));
    await saidLast('good', 'Sent back: split 1');
    expect(sentPosts()).toEqual([[answer, { command: 'return', note: 'Keep to the policy' }]]);
    cleanup();
    vi.restoreAllMocks();

    show(card(split({ versions: [waiting] }), ['approver'], USER_ID.deal), answers(answer));
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    await press('Withdraw');
    await saidLast('good', 'Withdrawn: split 1');
    expect(sentPosts()).toEqual([[answer, { command: 'withdraw' }]]);
  });
});

describe('the papers of a deal', () => {
  const card = (dossier: DealDossier, roles = ['deal_team']): ReactElement => (
    <PapersCard detail={deal()} dossier={dossier} roles={roles} log={log} />
  );
  const PART = DEAL_PATHS.paperPart(ID_OF_DEAL, 'recommendation');

  it('saves a part with the version it was begun on, and names the parts nobody wrote yet', async () => {
    show(card(dossierFixture()), answers(PART));
    expect(screen.getByTestId('paper-committee')).toHaveTextContent(
      '1 part is not written yet, and the paper says so in its place: What we recommend.',
    );
    await press('Write, What we recommend');
    fireEvent.change(screen.getByRole('textbox', { name: 'What we recommend' }), {
      target: { value: 'Invest up to the amount offered.' },
    });
    await press('Save');
    await saidLast('good', 'Saved: What we recommend');
    expect(sentRequests().filter(([, method]) => method === 'PUT')).toEqual([
      [PART, 'PUT', { words: 'Invest up to the amount offered.', basedOn: null }],
    ]);
  });

  it('sends no paper while a part of it is open, so nothing that is typed is left out unseen', async () => {
    show(card(dossierFixture()), answers(PART));
    const send = (): HTMLElement => screen.getByRole('button', { name: 'Send to the committee' });
    const said = '1 part is still open, and a paper takes only what is saved: What we recommend.';
    expect(send()).toBeEnabled();
    await press('Write, What we recommend');
    expect(send()).toBeDisabled();
    expect(screen.getByTestId('paper-committee')).toHaveTextContent(said);
    await press('Close without saving');
    expect(send()).toBeEnabled();
    expect(screen.getByTestId('paper-committee')).not.toHaveTextContent(said);
  });

  it('keeps what was typed when the save of a part is refused', async () => {
    show(card(dossierFixture()), {
      [PART]: {
        status: 409,
        body: {
          ...problemFixture(404, PART),
          status: 409,
          detail: 'paper part: another command changed the record first; open it again',
        },
      },
    });
    await press('Write, What we recommend');
    fireEvent.change(screen.getByRole('textbox', { name: 'What we recommend' }), {
      target: { value: 'My words' },
    });
    await press('Save');
    await saidLast('bad', /another command changed the record first/);
    // What was typed is still in the field.
    expect(screen.getByRole('textbox', { name: 'What we recommend' })).toHaveValue('My words');
  });

  const SENT: PaperVersion = {
    id: DOSSIER_ID.paper,
    kind: 'committee',
    version: 2,
    fileName: 'project-dune-committee-paper-v2.docx',
    byteSize: 18_000,
    sha256: 'ab12'.repeat(16),
    sentBy: PEOPLE.LEAD,
    sentAt: '2025-06-09T09:00:00Z',
    mayOpen: true,
  };

  it('keeps every version that was sent with its hash, and lets a reader read and not write', () => {
    show(
      card(dossierFixture({ papers: { parts: [paperPartFixture()], versions: [SENT] } }), [
        'viewer',
      ]),
    );
    const sent = screen.getByRole('table', { name: 'Papers sent' });
    expect(sent).toHaveTextContent('Committee paper, version 2');
    expect(within(sent).getByTitle('ab12'.repeat(16))).toBeInTheDocument();
    expect(within(sent).getByRole('button', { name: /^Download/ })).toBeEnabled();
    expect(screen.queryByTestId('papers-closed')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Write/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Send to the committee' })).toBeDisabled();
  });

  it('says that a paper was sent and does not offer it to whoever may not read what it names', () => {
    show(
      card(
        dossierFixture({
          papers: { parts: [paperPartFixture()], versions: [{ ...SENT, mayOpen: false }] },
        }),
        ['viewer'],
      ),
    );
    const sent = screen.getByRole('table', { name: 'Papers sent' });
    expect(sent).toHaveTextContent('Committee paper, version 2');
    expect(sent).toHaveTextContent('Not open to you');
    expect(within(sent).queryByRole('button')).toBeNull();
    expect(screen.getByTestId('papers-closed')).toHaveTextContent(
      /names something you may not read/,
    );
  });
});

describe('what we know from before', () => {
  it('lists the earlier deals with the answer, its reason and what became of them, and our positions', () => {
    show(
      <MemoryCard
        detail={deal()}
        dossier={dossierFixture({
          memory: {
            deals: [
              earlierDealFixture({
                sharedBy: ['sponsor', 'company_other_name'],
                followUp: {
                  id: DOSSIER_ID.followUp,
                  knownOn: '2025-04-01',
                  what: 'Sold at a loss',
                  source: 'Trade press',
                  recordedBy: PEOPLE.LEAD,
                },
              }),
              earlierDealFixture({
                id: OPP_ID.closed,
                name: 'Project Reef',
                sharedBy: ['company'],
                stage: 'Closed',
                answer: 'taken',
                answeredOn: null,
                passReasonCode: null,
                passNote: null,
                conditions: ['A seat on the board'],
              }),
            ],
            positions: [investmentFixture()],
            metrics: pooledFixture({ count: 1 }),
          },
        })}
      />,
    );
    const [dusk, reef] = within(screen.getByRole('table', { name: 'Earlier deals' }))
      .getAllByRole('row')
      .slice(1);
    expect(dusk).toHaveTextContent('Same sponsor and another name of the company');
    expect(dusk).toHaveTextContent('Valuation. Asked for more than we would pay');
    expect(dusk).toHaveTextContent('Since then: Sold at a loss (Trade press, Apr 1, 2025)');
    expect(reef).toHaveTextContent('Decision date not given');
    expect(reef).toHaveTextContent('On conditions: A seat on the board');
    expect(screen.getByRole('table', { name: 'Our positions with the sponsor' })).toHaveTextContent(
      'Meridian Data Partners',
    );
  });

  it('says so when nothing is on record, and shows the funds before a fund', () => {
    show(
      <>
        <MemoryCard detail={deal()} dossier={dossierFixture()} />
        <EarlierFundsCard detail={deal()} dossier={dossierFixture()} />
      </>,
    );
    expect(screen.getByTestId('earlier-deals-empty')).toHaveTextContent(
      'No other deal of Kelpwood Capital Partners',
    );
    expect(screen.getByTestId('earlier-positions-empty')).toBeInTheDocument();
    // A deal that is not a fund has no fund before it.
    expect(screen.queryByTestId('earlier-funds')).toBeNull();
    cleanup();

    show(
      <EarlierFundsCard
        detail={deal()}
        dossier={dossierFixture({
          earlierFunds: {
            previousBy: 'vintage',
            funds: [
              {
                id: DOSSIER_ID.fund,
                name: 'Example Growth Partners III',
                vintage: 2021,
                strategy: 'strategy.growth',
                size: '900000000.00',
                currency: 'USD',
                isPrevious: true,
                nextRaiseOn: '2025-10-01',
                investedShare: '0.725',
                investedAsOf: '2025-03-31',
                decidedBy: 'Harper Lindqvist',
                wantedToSee: 'A second exit',
                lastDecision: null,
                commitments: [],
              },
            ],
          },
        })}
      />,
    );
    const table = screen.getByRole('table', { name: 'Earlier funds' });
    expect(table).toHaveTextContent('The fund before this one');
    expect(table).toHaveTextContent('72.5%');
    expect(table).toHaveTextContent('Decided by Harper LindqvistA second exit');
    expect(screen.getByTestId('earlier-funds')).toHaveTextContent(
      'The fund before this one is taken from the vintages.',
    );
  });
});
