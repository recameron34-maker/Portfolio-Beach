import { addDays, addMonths } from '@pb/calc';
import type { SyntheticDataset } from '@pb/db';
import { Rng } from './prng.js';

/*
 * What the team has to do and what stands on its schedule (docs/14 section 16): a few tasks, a
 * question of a client, the meetings that come again, a visit, an annual meeting and who is away,
 * around the day the dataset is built up to, so that My work and the team schedule are alive in the
 * demo and on a local start.
 *
 * It is laid over a generated dataset and not generated with it: the tests of the rules and of the
 * API count what a book holds, and an open task is in every such count. It takes no draw of the
 * generator, so nothing else of a dataset changes with it.
 */

type User = SyntheticDataset['users'][number];
export type MadeUpTask = NonNullable<SyntheticDataset['tasks']>[number];
export type MadeUpEntry = NonNullable<SyntheticDataset['scheduleEntries']>[number];
type About = MadeUpTask['about'];

/** Ids of its own, the same for a dataset every time: no other part of it draws from this. */
const SEED = 97;

/** The Monday of the week a day is in. */
const mondayOf = (iso: string): string =>
  addDays(iso, -((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7));

export function withTeamWork<T extends SyntheticDataset>(
  dataset: T,
): T & Required<Pick<SyntheticDataset, 'tasks' | 'scheduleEntries'>> {
  const rng = new Rng(dataset.seed * 1000 + SEED);
  const { asOf } = dataset;
  const monday = mondayOf(asOf);
  const at = (days: number): string => addDays(asOf, days);

  /** The people of a role, in the order of the dataset; one is there twice when it has no second. */
  const ofRole = (role: User['roles'][number], place = 0): string => {
    const people = dataset.users.filter(({ roles }) => roles.includes(role));
    const person = people[place % Math.max(1, people.length)];
    if (person === undefined) throw new Error(`the dataset has nobody who is ${role}`);
    return person.id;
  };
  const [ops, opsTwo] = [ofRole('operations'), ofRole('operations', 1)];
  const [deal, dealTwo, dealThree] = [0, 1, 2].map((place) => ofRole('deal_team', place)) as [
    string,
    string,
    string,
  ];
  const [approver, relations, viewer] = [
    ofRole('approver'),
    ofRole('investor_relations'),
    ofRole('viewer'),
  ];

  // Everybody reads what is made up here, so none of it is about a record behind a wall.
  const walled = new Set(
    dataset.walls.flatMap(({ records }) => records.map(({ entityId }) => entityId)),
  );
  const held = dataset.investments
    .filter(({ id, isActive, sponsorId }) => isActive && !walled.has(id) && !walled.has(sponsorId))
    .toSorted((a, b) => (a.investmentNumber < b.investmentNumber ? -1 : 1));
  const position = (place: number): (typeof held)[number] => {
    const one = held[place % Math.max(1, held.length)];
    if (one === undefined) throw new Error('the dataset holds no position everybody reads');
    return one;
  };
  const ofPosition = (place: number): About => ({
    entity: 'core.investment',
    id: position(place).id,
  });
  const client = dataset.clients[0];

  const task = (
    says: Pick<MadeUpTask, 'title' | 'ownerId' | 'dueDate'> & Partial<MadeUpTask>,
    given: number,
  ): MadeUpTask => ({
    id: rng.uuid(),
    about: null,
    askedBy: null,
    askedOn: null,
    done: null,
    createdBy: ops,
    createdAt: `${at(given)}T09:00:00Z`,
    ...says,
  });
  const entry = (
    says: Pick<MadeUpEntry, 'kind' | 'title' | 'firstDay'> & Partial<MadeUpEntry>,
  ): MadeUpEntry => ({
    id: rng.uuid(),
    lastDay: says.firstDay,
    startsAt: null,
    endsAt: null,
    place: null,
    note: null,
    about: null,
    people: [],
    repeats: 'never',
    repeatsUntil: null,
    leftOut: [],
    createdBy: ops,
    createdAt: `${addDays(asOf, -14)}T09:00:00Z`,
    ...says,
  });

  return {
    ...dataset,
    tasks: [
      task(
        {
          title: 'Ask for the new budget and the plan behind it',
          about: ofPosition(0),
          ownerId: deal,
          dueDate: at(3),
        },
        -10,
      ),
      task(
        {
          title: 'Read the draft of the new credit agreement',
          about: ofPosition(1),
          ownerId: dealTwo,
          dueDate: at(-2),
          createdBy: approver,
        },
        -9,
      ),
      task(
        {
          title: 'Check the share count against the last statement',
          about: ofPosition(3),
          ownerId: ops,
          dueDate: at(8),
          createdBy: deal,
        },
        -5,
      ),
      task(
        {
          title: 'Prepare the pages for the quarterly review',
          ownerId: null,
          dueDate: at(11),
          createdBy: approver,
        },
        -4,
      ),
      task(
        {
          title: 'Look over the glossary for new readers',
          ownerId: viewer,
          dueDate: at(15),
        },
        -3,
      ),
      ...(client === undefined
        ? []
        : [
            task(
              {
                title: 'What is left to be called this year?',
                about: { entity: 'core.client', id: client.id },
                ownerId: relations,
                dueDate: at(2),
                askedBy: 'Their controller',
                askedOn: at(-6),
                createdBy: relations,
              },
              -6,
            ),
          ]),
      task(
        {
          title: 'Send the signed consent to the manager',
          about: ofPosition(4),
          ownerId: ops,
          dueDate: at(-5),
          done: { by: ops, on: at(-6), note: 'Sent, and they said that it arrived.' },
        },
        -20,
      ),
    ],
    scheduleEntries: [
      entry({
        kind: 'meeting',
        title: 'Weekly meeting of the team',
        firstDay: mondayOf(addMonths(asOf, -6)),
        startsAt: '09:30',
        endsAt: '10:15',
        place: 'Harbor room',
        repeats: 'weekly',
        leftOut: [addDays(monday, 14)],
      }),
      entry({
        kind: 'meeting',
        title: 'Values of the quarter, step by step',
        firstDay: addDays(monday, 3),
        startsAt: '14:00',
        endsAt: '15:00',
        place: 'Harbor room',
        note: 'Bring what the managers sent since the last time.',
        people: [ops, opsTwo, approver],
        repeats: 'two_weekly',
        repeatsUntil: addDays(monday, 3 + 6 * 14),
        createdBy: approver,
      }),
      entry({
        kind: 'travel',
        title: 'Visit to the company',
        firstDay: addDays(monday, 1),
        lastDay: addDays(monday, 2),
        place: 'Their head office',
        about: ofPosition(1),
        people: [dealTwo],
        createdBy: dealTwo,
      }),
      entry({
        kind: 'annual_meeting',
        title: 'Annual meeting of the investors',
        firstDay: addDays(monday, 9),
        lastDay: addDays(monday, 10),
        place: 'Their conference center',
        about: { entity: 'core.sponsor', id: position(0).sponsorId },
        people: [deal, approver],
        createdBy: deal,
      }),
      entry({
        kind: 'away',
        title: null,
        firstDay: addDays(monday, 3),
        lastDay: addDays(monday, 8),
        people: [opsTwo],
        createdBy: opsTwo,
      }),
      entry({
        kind: 'away',
        title: null,
        firstDay: addDays(monday, 14),
        lastDay: addDays(monday, 25),
        people: [dealThree],
        createdBy: dealThree,
      }),
      entry({
        kind: 'other',
        title: 'Office closed',
        firstDay: addDays(monday, 4),
        createdBy: ops,
      }),
      entry({
        kind: 'other',
        title: 'Close of the month',
        firstDay: addDays(addMonths(`${asOf.slice(0, 7)}-01`, -5), -1),
        people: [ops],
        repeats: 'monthly',
      }),
    ],
  };
}
