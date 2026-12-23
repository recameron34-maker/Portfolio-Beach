import { describe, expect, it } from 'vitest';
import {
  EVIDENCE_COLUMNS,
  auditAskedFor,
  auditChoices,
  auditEvidenceCommand,
  evidenceLines,
  evidenceText,
} from './evidence.js';
import { listAddress } from './lists.js';
import { auditQuery } from './schemas.js';
import type { AuditEventRow } from './schemas.js';

const ID = '00000000-0000-4000-8000-000000000001';
const EVENT: AuditEventRow = {
  id: '7',
  at: '2025-06-30T12:00:00.123Z',
  actorName: 'Avery Example',
  actorType: 'user',
  action: 'cash_flow.update',
  entity: 'mon.cash_flow',
  entityId: ID,
  record: { name: 'Trial Cedar Holdings in Example Vehicle', date: '2024-03-15' },
  changes: [
    { field: 'amount', before: '-1.00', after: '-2.00' },
    { field: 'note', before: null, after: 'Agreed\twith\r\nthe bank' },
  ],
  taken: null,
  reason: 'Corrected',
  requestId: 'req-1',
};

describe('what the address of the trail asks for', () => {
  it('is what was changed, unless what was only opened is asked for or named', () => {
    expect(auditAskedFor({})).toEqual({ show: 'changes' });
    expect(auditAskedFor({ opened: 'yes' })).toEqual({});
    expect(auditAskedFor({ action: 'investment.read' })).toEqual({ action: 'investment.read' });
    expect(
      auditAskedFor({ person: ID, record: ID, q: 'cedar', from: '2025-01-01', to: '2025-06-30' }),
    ).toEqual({
      actorId: ID,
      entityId: ID,
      q: 'cedar',
      from: '2025-01-01',
      to: '2025-06-30',
      show: 'changes',
    });
  });

  it('may be what the portal did by itself, under an id that is no generated one', () => {
    const portal = '00000000-0000-0000-0000-000000000001';
    const asked = auditAskedFor(listAddress('audit', { person: portal }));
    expect(auditQuery.parse(asked)).toMatchObject({ actorId: portal });
    const people = [{ id: portal, name: 'Portfolio Beach system' }];
    expect(auditChoices.parse({ people, actions: [] }).people).toEqual(people);
    expect(listAddress('audit', { person: 'portal' })).toEqual({});
  });
});

describe('the lines of the evidence', () => {
  it('are one for each fact an event keeps, with every cell in its column', () => {
    const lines = evidenceLines(EVENT);
    const about = [
      '7',
      '2025-06-30T12:00:00.123Z',
      'Avery Example',
      'cash_flow.update',
      'mon.cash_flow',
      'Trial Cedar Holdings in Example Vehicle',
      '2024-03-15',
      ID,
    ];
    expect(lines).toEqual([
      [...about, 'amount', '-1.00', '-2.00', 'Corrected', 'req-1'],
      [...about, 'note', '', 'Agreed with the bank', 'Corrected', 'req-1'],
    ]);
    for (const line of lines) expect(line).toHaveLength(EVIDENCE_COLUMNS.length);
  });

  it('say which date a figure is for where one record has the same figure for several', () => {
    const plan = (on: string, after: string) => ({
      field: 'plan.revenue',
      on,
      before: '150000000.00',
      after,
    });
    const changes = [plan('2026-12-31', '160000000.00'), plan('2027-12-31', '175000000.00')];
    expect(evidenceLines({ ...EVENT, changes }).map((line) => line.slice(8, 11))).toEqual([
      ['plan.revenue on 2026-12-31', '150000000.00', '160000000.00'],
      ['plan.revenue on 2027-12-31', '150000000.00', '175000000.00'],
    ]);
  });

  it('are one for an event that keeps none, and name no record the reader may not open', () => {
    const [line, ...more] = evidenceLines({
      ...EVENT,
      actorName: null,
      actorType: 'system',
      record: null,
      changes: [],
      reason: null,
      requestId: null,
    });
    expect(more).toEqual([]);
    expect(line).toEqual([
      '7',
      '2025-06-30T12:00:00.123Z',
      'system',
      'cash_flow.update',
      'mon.cash_flow',
      '',
      '',
      ID,
      '',
      '',
      '',
      '',
      '',
    ]);
  });

  it('say which list was taken away, how much of it and the hash of the file', () => {
    const taken = { ...EVENT, changes: [], taken: { list: 'audit', rows: 3, sha256: 'ab' } };
    expect(evidenceLines(taken).map((line) => line.slice(8, 11))).toEqual([
      ['list', '', 'audit'],
      ['rows', '', '3'],
      ['sha256', '', 'ab'],
    ]);
  });

  it('are hashed with a tab between cells and a line feed after each line', () => {
    expect(
      evidenceText([
        ['a', '', 'b'],
        ['c', 'd', ''],
      ]),
    ).toBe('a\t\tb\nc\td\t\n');
    expect(evidenceText([])).toBe('');
  });
});

it('is taken under the filters of its page, by the names the address has for them', () => {
  const issues = (body: unknown): string[] =>
    (auditEvidenceCommand.safeParse(body).error?.issues ?? []).map(({ path }) => path.join('.'));
  expect(issues({ filters: { person: ID, opened: 'yes' }, reason: 'Year end' })).toEqual([]);
  expect(issues({})).toEqual([]);
  expect(issues({ filters: { actorId: ID } })).toEqual(['filters.actorId']);
  expect(issues({ filters: { to: '2025-02-30' } })).toEqual(['filters.to']);
  expect(issues({ filters: {}, rows: 3 })).toEqual(['']);
});
