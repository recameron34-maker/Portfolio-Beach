import { describe, expect, it } from 'vitest';
import { addDays } from '@pb/calc';
import { generateDataset } from './generate.js';
import { withTeamWork } from './team-work.js';

describe('what the team has to do and what is on its schedule (docs/14 section 16)', () => {
  const plain = generateDataset({ profile: 'small', seed: 42 });
  const dataset = withTeamWork(plain);
  const { tasks = [], scheduleEntries = [] } = dataset;
  const { asOf } = plain;

  it('is laid over the dataset and changes nothing else of it', () => {
    const { tasks: _tasks, scheduleEntries: _entries, ...rest } = dataset;
    expect(rest).toEqual(plain);
    expect(plain.tasks).toBeUndefined();
    expect(withTeamWork(plain)).toEqual(dataset);
  });

  it('is alive around the day of the dataset: late, soon, later and done, this week and the next', () => {
    const open = tasks.filter(({ done }) => done === null);
    expect(open.some(({ dueDate }) => dueDate !== null && dueDate < asOf)).toBe(true);
    expect(open.some(({ dueDate }) => dueDate !== null && dueDate > addDays(asOf, 7))).toBe(true);
    expect(open.some(({ ownerId }) => ownerId === null)).toBe(true);
    expect(tasks.some(({ done }) => done !== null)).toBe(true);
    const inWeek = scheduleEntries.filter(
      ({ firstDay, lastDay, repeats }) =>
        firstDay <= addDays(asOf, 6) && (repeats !== 'never' || lastDay >= asOf),
    );
    expect(new Set(inWeek.map(({ kind }) => kind))).toEqual(
      new Set(['meeting', 'travel', 'away', 'other']),
    );
  });

  it('holds every kind of entry, and gives no reason why somebody is away', () => {
    expect(new Set(scheduleEntries.map(({ kind }) => kind)).size).toBe(5);
    for (const { kind, title } of scheduleEntries) expect(title === null).toBe(kind === 'away');
  });

  it('names people and records of the dataset, and nothing behind a wall', () => {
    const people = new Set(plain.users.map(({ id }) => id));
    const walled = new Set(plain.walls.flatMap(({ records }) => records.map((r) => r.entityId)));
    const known = new Set(
      [plain.investments, plain.sponsors, plain.clients].flat().map(({ id }) => id),
    );
    for (const { ownerId, createdBy, about } of tasks) {
      expect(people.has(createdBy) && (ownerId === null || people.has(ownerId))).toBe(true);
      if (about !== null) expect(known.has(about.id) && !walled.has(about.id)).toBe(true);
    }
    for (const entry of scheduleEntries) {
      expect(entry.people.every((id) => people.has(id))).toBe(true);
      if (entry.about !== null)
        expect(known.has(entry.about.id) && !walled.has(entry.about.id)).toBe(true);
    }
    const ids = [...tasks, ...scheduleEntries].map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
