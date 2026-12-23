import { describe, expect, it } from 'vitest';
import { FUND_COMMITMENT_DEAL_TYPE } from './controls-suggestion.js';
import { DEAL_ENTRY_STAGES, dealStageMachine } from './machines.js';
import {
  DEAL_PASSED,
  DEAL_TAKEN,
  dealEntry,
  dealEntryRefusal,
  dealStageCode,
  dealStanding,
  fitFlagApplies,
  fundFitFlags,
  isDealEntryStage,
  isLiveStage,
  DILIGENCE_TASK_TITLE_MAX,
  icConditionTasks,
  opportunityMatches,
} from './controls-pipeline.js';

const CO_INVEST = 'deal_type.co_invest_equity';
const FLOORS = { fund_relationship: '0', size_fit: '0', sector_room: '10' } as const;

const measure = (key: string, score: string | null) => ({ key, score });

describe('the fund-fit flag (docs/08 section 8, decision 0033)', () => {
  it('flags a measure whose score is at or below its configured floor, in the order answered', () => {
    expect(
      fundFitFlags(
        [
          measure('fund_relationship', '0.0000000000'),
          measure('sector_room', '10'),
          measure('size_fit', '0'),
        ],
        FLOORS,
        CO_INVEST,
      ),
    ).toEqual(['fund_relationship', 'sector_room', 'size_fit']);
  });

  it('raises nothing for a score above its floor', () => {
    expect(
      fundFitFlags(
        [
          measure('fund_relationship', '60'),
          measure('sector_room', '10.0000000001'),
          measure('size_fit', '0.0000000001'),
        ],
        FLOORS,
        CO_INVEST,
      ),
    ).toEqual([]);
  });

  it('never flags a measure with no score: a missing input is not a finding', () => {
    expect(
      fundFitFlags([measure('size_fit', null), measure('sector_room', null)], FLOORS, CO_INVEST),
    ).toEqual([]);
  });

  it('never flags a measure configuration gives no floor', () => {
    expect(fundFitFlags([measure('sponsor_room', '0')], FLOORS, CO_INVEST)).toEqual([]);
    expect(fundFitFlags([measure('fund_relationship', '0')], {}, CO_INVEST)).toEqual([]);
  });

  it('does not read the fund relationship of a fund commitment deal: the deal is the commitment', () => {
    expect(
      fundFitFlags(
        [measure('fund_relationship', '0'), measure('size_fit', '0')],
        FLOORS,
        FUND_COMMITMENT_DEAL_TYPE,
      ),
    ).toEqual(['size_fit']);
  });

  it('applies to a deal in flight and to no settled one', () => {
    for (const stage of ['Sourced', 'Screening', 'Prescreen', 'Diligence', 'IC', 'Approved'])
      expect(fitFlagApplies(stage), stage).toBe(true);
    expect(fitFlagApplies('Closing')).toBe(true);
    expect(fitFlagApplies('Closed')).toBe(false);
    expect(fitFlagApplies('Passed')).toBe(false);
  });
});

describe('a live deal: the stages the weekly report counts and ages', () => {
  it('is every stage of the machine but the settled two, in pipeline order', () => {
    expect(dealStageMachine.states.filter(isLiveStage)).toEqual([
      'Sourced',
      'Screening',
      'Prescreen',
      'Diligence',
      'IC',
      'Approved',
      'Closing',
    ]);
  });
});

describe('where a deal may enter the pipeline (docs/18 section 4, decision 0041 D22)', () => {
  it('is any stage before the committee has approved it, or Passed', () => {
    expect(dealStageMachine.states.filter(isDealEntryStage)).toEqual([...DEAL_ENTRY_STAGES]);
    expect(dealStageMachine.entries).toBe(DEAL_ENTRY_STAGES);
    expect(DEAL_ENTRY_STAGES).toEqual([
      'Sourced',
      'Screening',
      'Prescreen',
      'Diligence',
      'IC',
      'Passed',
    ]);
  });

  it.each(['Approved', 'Closing', 'Closed'] as const)(
    'is never %s, and the refusal says what to do',
    (stage) => {
      expect(isDealEntryStage(stage)).toBe(false);
      expect(dealEntryRefusal(stage)).toBe(
        `A new deal cannot start at ${stage}, because its approval is recorded here. Bring it in at IC and approve it here, or, if it has been bought, record the holding itself.`,
      );
    },
  );

  it('goes by one code in the lists of terms', () => {
    expect(dealStageMachine.states.map(dealStageCode)).toEqual([
      'deal_stage.sourced',
      'deal_stage.screening',
      'deal_stage.prescreen',
      'deal_stage.diligence',
      'deal_stage.ic',
      'deal_stage.approved',
      'deal_stage.closing',
      'deal_stage.closed',
      'deal_stage.passed',
    ]);
  });

  it('keeps what is said of it with its first step', () => {
    const nothing = { reason: null, outcome: null, passReasonCode: null, passNote: null };
    expect(dealEntry('Sourced', null)).toEqual(nothing);
    expect(dealEntry('Diligence', ' Site visit in May ')).toEqual({
      ...nothing,
      reason: 'Site visit in May',
    });
  });

  it('is over with its answer when it was passed or closed before it was on record', () => {
    expect(dealEntry('Passed', 'Price too high')).toEqual({
      reason: 'Price too high',
      outcome: DEAL_PASSED,
      passReasonCode: 'pass_reason.other',
      passNote: 'Price too high',
    });
    expect(dealEntry('Passed', 'Price too high', 'pass_reason.valuation')).toMatchObject({
      passReasonCode: 'pass_reason.valuation',
      passNote: 'Price too high',
    });
    expect(dealEntry('Closed', 'Closed with two others')).toEqual({
      reason: 'Closed with two others',
      outcome: DEAL_TAKEN,
      passReasonCode: null,
      passNote: null,
    });
  });

  it('has no reason where nobody gave one: that is a gap, and no reason of its own', () => {
    for (const nothing of [null, '  '])
      expect(dealEntry('Passed', nothing)).toEqual({
        reason: null,
        outcome: DEAL_PASSED,
        passReasonCode: null,
        passNote: null,
      });
  });
});

describe('where a deal that is brought in stands, by its stage and its outcome (docs/18 section 4.5)', () => {
  it('is at its stage when no outcome is given, and at Sourced without either', () => {
    expect(dealStanding(null, null)).toEqual({ stage: 'Sourced', outcome: null });
    for (const stage of ['Sourced', 'Screening', 'Prescreen', 'Diligence', 'IC'] as const)
      expect(dealStanding(stage, null)).toEqual({ stage, outcome: null });
  });

  it('is over when its stage says so, as when its outcome does', () => {
    for (const stage of [null, 'Passed'] as const)
      expect(dealStanding(stage, DEAL_PASSED)).toEqual({ stage: 'Passed', outcome: DEAL_PASSED });
    expect(dealStanding('Passed', null)).toEqual({ stage: 'Passed', outcome: DEAL_PASSED });
    for (const stage of [null, 'Closed'] as const)
      expect(dealStanding(stage, DEAL_TAKEN)).toEqual({ stage: 'Closed', outcome: DEAL_TAKEN });
    expect(dealStanding('Closed', null)).toEqual({ stage: 'Closed', outcome: DEAL_TAKEN });
  });

  it('is passed at whatever stage it had come to', () => {
    for (const stage of ['Screening', 'IC', 'Approved', 'Closed'] as const)
      expect(dealStanding(stage, DEAL_PASSED)).toEqual({ stage: 'Passed', outcome: DEAL_PASSED });
  });

  it('is not over because we mean to take it: until it closes it stands at its stage', () => {
    for (const stage of ['Diligence', 'IC', 'Closing'] as const)
      expect(dealStanding(stage, DEAL_TAKEN)).toEqual({ stage, outcome: null });
  });

  it('cannot be passed and taken at once', () => {
    expect(dealStanding('Passed', DEAL_TAKEN)).toBeNull();
  });
});

describe('searching the pipeline list (decision 0033)', () => {
  const row = {
    name: 'Project Kittiwake',
    companyName: 'Saltmarsh Freight Group',
    sponsor: { id: 's-1' },
    passReasonCode: 'pass_reason.valuation',
    stageEnteredOn: '2025-04-12',
  };

  it('matches everything when nothing is asked', () => {
    expect(opportunityMatches(row, {})).toBe(true);
  });

  it('finds each word by how it begins, in the deal name or the company name, whatever the case', () => {
    expect(opportunityMatches(row, { q: 'kitti' })).toBe(true);
    expect(opportunityMatches(row, { q: 'FREIGHT' })).toBe(true);
    expect(opportunityMatches(row, { q: 'Project Kittiwake' })).toBe(true);
    expect(opportunityMatches(row, { q: 'freight kitti' })).toBe(true);
    expect(opportunityMatches(row, { q: 'wake' })).toBe(false);
    expect(opportunityMatches(row, { q: 'heron' })).toBe(false);
  });

  it('reads the text as text: a wildcard character finds nothing of its own', () => {
    expect(opportunityMatches(row, { q: '%' })).toBe(false);
    expect(opportunityMatches(row, { q: '_' })).toBe(false);
    expect(opportunityMatches({ ...row, name: '100% Kelp' }, { q: '100%' })).toBe(true);
  });

  it('matches the sponsor and the pass reason exactly', () => {
    expect(opportunityMatches(row, { sponsorId: 's-1' })).toBe(true);
    expect(opportunityMatches(row, { sponsorId: 's-2' })).toBe(false);
    expect(opportunityMatches(row, { passReasonCode: 'pass_reason.valuation' })).toBe(true);
    expect(opportunityMatches(row, { passReasonCode: 'pass_reason.sector' })).toBe(false);
    expect(
      opportunityMatches(
        { ...row, passReasonCode: null },
        { passReasonCode: 'pass_reason.sector' },
      ),
    ).toBe(false);
  });

  it('takes the day the stage was entered within the range, both ends included', () => {
    expect(opportunityMatches(row, { enteredFrom: '2025-04-12', enteredTo: '2025-04-12' })).toBe(
      true,
    );
    expect(opportunityMatches(row, { enteredFrom: '2025-04-13' })).toBe(false);
    expect(opportunityMatches(row, { enteredTo: '2025-04-11' })).toBe(false);
    expect(opportunityMatches(row, { enteredFrom: '2025-01-01' })).toBe(true);
    // A range that ends before it starts holds no day.
    expect(opportunityMatches(row, { enteredFrom: '2025-05-01', enteredTo: '2025-04-01' })).toBe(
      false,
    );
  });

  it('needs every filter asked for to hold', () => {
    expect(opportunityMatches(row, { q: 'kitti', sponsorId: 's-1', enteredTo: '2025-12-31' })).toBe(
      true,
    );
    expect(opportunityMatches(row, { q: 'kitti', sponsorId: 's-2' })).toBe(false);
  });
});

describe('IC conditions become diligence tasks (docs/04 M7, decision 0033)', () => {
  const config = { workstream: 'diligence_workstream.legal', titlePrefix: 'IC condition: ' };
  const approved = (conditions: string[]) => ({ decision: 'approved', conditions });

  it('makes one task of each condition of an approval, in the order given', () => {
    expect(
      icConditionTasks(approved(['Side letter agreed', 'Key person terms confirmed']), [], config),
    ).toEqual([
      { condition: 0, title: 'IC condition: Side letter agreed' },
      { condition: 1, title: 'IC condition: Key person terms confirmed' },
    ]);
  });

  it('keeps a task title within the bound the task contract sets, cutting a long condition there', () => {
    const room = DILIGENCE_TASK_TITLE_MAX - config.titlePrefix.length;
    const fits = 'a'.repeat(room);
    const long = 'b'.repeat(500);
    const made = icConditionTasks(approved([fits, long]), [], config);
    // At the edge the title is the whole condition; one character more and it is cut.
    expect(made[0]).toEqual({ condition: 0, title: `${config.titlePrefix}${fits}` });
    expect(made[0]!.title).toHaveLength(DILIGENCE_TASK_TITLE_MAX);
    expect(made[1]!.title).toHaveLength(DILIGENCE_TASK_TITLE_MAX);
    expect(made[1]!.title).toBe(`${config.titlePrefix}${'b'.repeat(room - 3)}...`);
    // The same long condition again is the same title, so it is still made once only.
    expect(icConditionTasks(approved([long]), [made[1]!.title], config)).toEqual([]);
  });

  it('makes none of a decision that is not an approval, whatever it lists', () => {
    for (const decision of ['declined', 'deferred'])
      expect(
        icConditionTasks({ decision, conditions: ['Side letter agreed'] }, [], config),
      ).toEqual([]);
    expect(icConditionTasks(approved([]), [], config)).toEqual([]);
  });

  it('makes a condition once only: not again when a task of the deal already carries it, and not twice from one list', () => {
    expect(
      icConditionTasks(
        approved(['Side letter agreed', 'Tax opinion received', ' Side letter agreed ']),
        ['Quality of earnings review', 'IC condition: Side letter agreed'],
        config,
      ),
    ).toEqual([{ condition: 1, title: 'IC condition: Tax opinion received' }]);
    expect(icConditionTasks(approved(['Same', 'Same']), [], config)).toEqual([
      { condition: 0, title: 'IC condition: Same' },
    ]);
  });

  it('drops a condition of spaces only', () => {
    expect(icConditionTasks(approved(['   ']), [], config)).toEqual([]);
  });
});
