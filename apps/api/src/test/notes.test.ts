import type { Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  auditPage,
  nextStep,
  noteVersionList,
  openNextStepList,
  problemDetails,
  sponsorContactList,
  sponsorInteraction,
  sponsorInteractionPage,
} from '@pb/contracts';
import type {
  AuditEventRow,
  NoteBody,
  OpenNextStep,
  OpportunityDetail,
  SponsorInteraction,
  SponsorInteractionPage,
} from '@pb/contracts';
import { addDays } from '@pb/calc';
import { CAST, dealKit } from './deal-kit.js';
import type { DealKit, NewDeal } from './deal-kit.js';
import { startHarness } from './harness.js';
import type { Harness } from './harness.js';

/*
 * A call, a meeting or a note a person writes down (docs/04 M6, docs/18 section 27, decision 0041
 * D24): with a sponsor, a deal or a position, behind the wall of each of them, corrected by its
 * writer alone with its earlier words kept, and with a next step that is a task of one person.
 */

const NO_SUCH_ID = '00000000-0000-4000-8000-00000000abcd';
type Method = 'get' | 'post' | 'patch' | 'delete';

describe('what a person writes down about a call or a meeting (decision 0041, D24)', () => {
  let h: Harness;
  let kit: DealKit;
  let inside: DealKit;
  let today: string;
  let sponsorId: string;
  let deal: OpportunityDetail;
  /** Behind the seeded wall: deal.three, head.one and, for its closing, ops.two. */
  let walled: OpportunityDetail;

  const aDeal = (label: string): NewDeal => {
    const fund = h.dataset.sponsorFunds.find((f) => f.sponsorId === sponsorId)!;
    return {
      name: `Project ${label}`,
      companyName: `${label} Holdings Co`,
      sponsorId,
      sponsorFundId: fund.id,
      dealType: 'deal_type.co_invest_equity',
      sector: 'sector.software',
    };
  };

  beforeAll(async () => {
    h = await startHarness();
    today = h.dataset.asOf;
    kit = dealKit(h);
    inside = dealKit(h, { ...CAST, team: 'deal.three', ops: 'ops.two' });
    // A sponsor with a fund and two contacts at least.
    sponsorId = h.dataset.sponsorFunds.find(
      (f) => f.strategy !== 'strategy.credit' && contactsOf(f.sponsorId).length > 1,
    )!.sponsorId;
    const wall = h.dataset.walls[0]!;
    await query(
      'insert into core.wall_member (wall_id, user_id) values ($1, $2) on conflict do nothing',
      [wall.id, idOf('ops.two')],
    );
    deal = await kit.create(aDeal('Causeway'));
    walled = await inside.create(aDeal('Floodgate'));
    await query(
      "insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'opportunity', $2)",
      [wall.id, walled.id],
    );
  });
  afterAll(async () => {
    await h.close();
  });

  const query = <T extends object>(sql: string, params: unknown[] = []): Promise<T[]> =>
    h.runtime.db.query<T>(sql, params);
  const contactsOf = (id: string) => (h.dataset.contacts ?? []).filter((c) => c.sponsorId === id);
  const personOf = (who: string) => h.dataset.users.find((u) => u.externalId === who)!;
  const idOf = (who: string): string => personOf(who).id;
  const ask = async (
    who: string,
    method: Method,
    path: string,
    body?: object,
    requestId = 'req-notes',
  ): Promise<Response> => {
    const asked = h
      .http()
      [method](`/api/v1/${path}`)
      .set('authorization', h.as(who))
      .set('x-request-id', requestId);
    return body === undefined ? asked : asked.send(body);
  };
  const read = async (asked: Promise<Response>, status = 200): Promise<unknown> => {
    const res = await asked;
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as unknown;
  };
  const refused = async (asked: Promise<Response>, status: number) =>
    problemDetails.parse(await read(asked, status));
  const words = (note: string, more: Partial<NoteBody> = {}): NoteBody => ({
    type: 'call',
    occurredOn: today,
    contactIds: [],
    note,
    ...more,
  });
  const write = async (
    who: string,
    where: string,
    body: NoteBody,
    requestId?: string,
  ): Promise<SponsorInteraction> =>
    sponsorInteraction.parse(
      await read(ask(who, 'post', `${where}/interactions`, body, requestId), 201),
    );
  const listed = async (who: string, where: string, limit = 200): Promise<SponsorInteractionPage> =>
    sponsorInteractionPage.parse(
      await read(ask(who, 'get', `${where}/interactions?limit=${limit}`)),
    );
  const notesOf = async (who: string, where: string): Promise<(string | null)[]> =>
    (await listed(who, where)).items.filter(({ note }) => note !== null).map(({ note }) => note);
  const steps = async (who: string, search = ''): Promise<OpenNextStep[]> =>
    openNextStepList.parse(await read(ask(who, 'get', `next-steps${search}`))).items;
  const move = (who: string, id: string, command: string): Promise<Response> =>
    ask(who, 'post', `next-steps/${id}/commands`, { command });
  const trail = async (who: string, entityId: string): Promise<AuditEventRow[]> =>
    auditPage.parse(await read(ask(who, 'get', `audit/events?limit=100&entityId=${entityId}`)))
      .items;

  it('is written on a sponsor with who was there, and is the last contact with them', async () => {
    const [ada, ben] = contactsOf(sponsorId);
    const said = 'They expect to close the next fund in the spring.';
    const note = await write('deal.one', `sponsors/${sponsorId}`, {
      ...words(`  ${said}  `),
      contactIds: [ada!.id, ada!.id],
    });
    expect(note).toMatchObject({
      type: 'call',
      note: said,
      aiSummary: null,
      about: null,
      isYours: true,
      correctedAt: null,
      nextStep: null,
      contacts: [{ id: ada!.id, fullName: ada!.fullName }],
      colleagues: [],
      capturedBy: personOf('deal.one').displayName,
    });
    expect(note.occurredAt.slice(0, 10)).toBe(today);
    // First in the list of whoever reads the sponsor; only its writer is told that it is theirs.
    for (const who of ['deal.two', 'head.one', 'ops.one', 'auditor']) {
      const { items } = await listed(who, `sponsors/${sponsorId}`);
      expect(items[0], who).toEqual({ ...note, isYours: false });
    }
    const contacts = sponsorContactList.parse(
      await read(ask('deal.two', 'get', `sponsors/${sponsorId}/contacts`)),
    ).items;
    const seen = (id: string) => contacts.find((c) => c.id === id)!;
    expect(seen(ada!.id).lastInteractionAt?.slice(0, 10)).toBe(today);
    const captured = (id: string): number =>
      (h.dataset.interactions ?? []).filter((i) => i.attendees.some((a) => a.contactId === id))
        .length;
    expect(seen(ada!.id).interactions).toBe(captured(ada!.id) + 1);
    expect(seen(ben!.id).interactions).toBe(captured(ben!.id));
    // It has a message id from no mailbox, and a captured one can never be given words.
    const [row] = await query<{ source_message_id: string | null; id: string }>(
      'select id, source_message_id from rel.interaction where note = $1',
      [said],
    );
    expect(row).toEqual({ id: note.id, source_message_id: null });
  });

  it('is found where it was written: with the deal, with its sponsor, and with nothing else', async () => {
    const at = `opportunities/${deal.id}`;
    const note = await write(
      'deal.one',
      at,
      words('The model needs a lower case.', { type: 'note' }),
    );
    expect(note.about).toEqual({ kind: 'deal', id: deal.id, name: 'Project Causeway' });
    expect(await notesOf('deal.two', at)).toEqual(['The model needs a lower case.']);
    const onSponsor = (await listed('deal.two', `sponsors/${sponsorId}`)).items;
    expect(onSponsor.find(({ id }) => id === note.id)?.about?.name).toBe('Project Causeway');
    // Captured mail is with its sponsor alone: a deal lists only what was written about it.
    expect((await listed('deal.two', at)).items).toHaveLength(1);
    const position = h.dataset.investments.find((i) => i.sponsorId === sponsorId);
    if (position !== undefined)
      expect(await notesOf('deal.two', `investments/${position.id}`)).toEqual([]);
  });

  it('belongs to the position as well once the deal has closed, and not before', async () => {
    const vehicle = h.dataset.vehicles.find((v) => v.vehicleType === 'vehicle_type.co_invest')!;
    const { id } = await kit.create(aDeal('Slipway'));
    await write('deal.one', `opportunities/${id}`, words('The committee liked the exit plan.'));
    await kit.toApproved(id, '4000000.00');
    await kit.allocate(id, [{ vehicleId: vehicle.id, received: '4000000.00' }]);
    const opened = (await kit.open(id, '4000000.00')).body as OpportunityDetail;
    await kit.confirm(opened.closing!.id);
    const closed = (await kit.close(id)).body as OpportunityDetail;
    const position = `investments/${closed.investmentId}`;
    await write('ops.one', position, words('First board pack is due in May.', { type: 'meeting' }));
    const { items } = await listed('deal.two', position);
    expect(items.map(({ note, about }) => [note, about?.kind])).toEqual([
      ['First board pack is due in May.', 'position'],
      ['The committee liked the exit plan.', 'deal'],
    ]);
    // The deal keeps its own: what is written about the position is not about the deal.
    expect(await notesOf('deal.two', `opportunities/${id}`)).toEqual([
      'The committee liked the exit plan.',
    ]);
  });

  it('says nothing to a person outside the wall of its deal, whichever way it is asked for', async () => {
    const secret = 'Exclusivity ends on Friday.';
    const at = `opportunities/${walled.id}`;
    const [ada] = contactsOf(sponsorId);
    const before = sponsorContactList.parse(
      await read(ask('deal.one', 'get', `sponsors/${sponsorId}/contacts`)),
    );
    const note = await write(
      'deal.three',
      at,
      words(secret, {
        contactIds: [ada!.id],
        nextStep: { title: 'Ask for more time', dueDate: today, ownerId: idOf('deal.three') },
      }),
    );
    expect(await notesOf('head.one', at)).toEqual([secret]);
    for (const who of ['deal.one', 'ops.one', 'auditor']) {
      await refused(ask(who, 'get', `${at}/interactions`), 404);
      const everything = await listed(who, `sponsors/${sponsorId}`);
      expect(JSON.stringify(everything), who).not.toContain(secret);
      expect(JSON.stringify(everything), who).not.toContain('Project Floodgate');
      await refused(ask(who, 'get', `interactions/${note.id}`), 404);
      await refused(ask(who, 'get', `interactions/${note.id}/versions`), 404);
      expect(
        (await steps(who)).map(({ title }) => title),
        who,
      ).not.toContain('Ask for more time');
      await refused(ask(who, 'get', `next-steps/${note.nextStep!.id}`), 404);
      await refused(ask(who, 'get', `next-steps?opportunityId=${walled.id}`), 404);
    }
    // Nor by a figure: the contact who was there counts as seen before.
    expect(
      sponsorContactList.parse(
        await read(ask('deal.one', 'get', `sponsors/${sponsorId}/contacts`)),
      ),
    ).toEqual(before);
    for (const who of ['deal.one', 'ops.one']) {
      const missing = await refused(ask(who, 'post', `${at}/interactions`, words('x')), 404);
      const nothing = `opportunities/${NO_SUCH_ID}/interactions`;
      expect(missing.detail).toBe(
        (await refused(ask(who, 'post', nothing, words('x')), 404)).detail,
      );
      await refused(ask(who, 'patch', `interactions/${note.id}`, words('x')), 404);
      await refused(ask(who, 'delete', `interactions/${note.id}`), 404);
      await refused(move(who, note.nextStep!.id, 'complete'), 404);
    }
    // The trail lists the event of every record to its roles, and none of its words outside.
    await read(
      ask('deal.three', 'patch', `interactions/${note.id}`, words('Exclusivity ends in June.')),
    );
    const [seen, unseen] = [await trail('head.one', note.id), await trail('auditor', note.id)];
    expect(seen.find(({ action }) => action === 'note.correct')?.changes).toContainEqual({
      field: 'note',
      before: secret,
      after: 'Exclusivity ends in June.',
    });
    expect(unseen.map(({ action }) => action)).toEqual(seen.map(({ action }) => action));
    for (const event of unseen) {
      expect(event.record).toBeNull();
      expect(event.changes).toEqual([]);
    }
  });

  it('offers a next step behind a wall to people inside it, and to a member only their own name', async () => {
    const at = `opportunities/${walled.id}`;
    const names = async (who: string, where: string): Promise<string[]> =>
      (await listed(who, where)).people.map(({ name }) => name);
    const of = (...who: string[]): string[] => who.map((one) => personOf(one).displayName);
    // Who else is inside a wall is told to approvers and to nobody else (migration 0006).
    expect(await names('deal.three', at)).toEqual(of('deal.three'));
    const all = await names('head.one', at);
    expect(all).toEqual(expect.arrayContaining(of('deal.three', 'head.one', 'ops.two')));
    expect(all).not.toContain(personOf('deal.one').displayName);
    const give = (who: string, to: string): Promise<Response> =>
      ask(who, 'post', `${at}/interactions`, {
        ...words('Who does what.'),
        nextStep: { title: 'Read the draft', dueDate: today, ownerId: idOf(to) },
      });
    const outside = await refused(give('head.one', 'deal.one'), 400);
    expect(outside.errors?.[0]?.path).toBe('nextStep.ownerId');
    await refused(give('deal.three', 'head.one'), 400);
    // Nothing was written with either.
    expect(await notesOf('head.one', at)).not.toContain('Who does what.');
    await read(give('head.one', 'ops.two'), 201);
    // Where there is no wall everybody on record can be given one, and an auditor gives none.
    const open = await names('deal.one', `opportunities/${deal.id}`);
    expect(open).toHaveLength(h.dataset.users.length);
    expect(await names('auditor', `opportunities/${deal.id}`)).toEqual([]);
  });

  it('is corrected by its writer alone, and what it said before stays', async () => {
    const at = `sponsors/${sponsorId}`;
    const [ada, ben] = contactsOf(sponsorId);
    const first = words('They raised 400 so far.', { contactIds: [ada!.id] });
    const note = await write('deal.one', at, first);
    const versions = async (who: string) =>
      noteVersionList.parse(await read(ask(who, 'get', `interactions/${note.id}/versions`))).items;
    expect(await versions('deal.two')).toEqual([]);
    const second = { ...first, note: 'They raised 450 so far.' };
    for (const who of ['deal.two', 'head.one'])
      await refused(ask(who, 'patch', `interactions/${note.id}`, second), 404);
    await refused(ask('auditor', 'patch', `interactions/${note.id}`, second), 403);
    const corrected = sponsorInteraction.parse(
      await read(ask('deal.one', 'patch', `interactions/${note.id}`, second, 'req-correct')),
    );
    expect(corrected).toMatchObject({ id: note.id, note: 'They raised 450 so far.' });
    expect(corrected.correctedAt).not.toBeNull();
    const third = {
      ...second,
      type: 'meeting' as const,
      occurredOn: addDays(today, -3),
      contactIds: [ben!.id],
    };
    await read(ask('deal.one', 'patch', `interactions/${note.id}`, third));
    expect(await versions('deal.two')).toEqual([
      expect.objectContaining({ type: 'call', occurredOn: today, note: 'They raised 450 so far.' }),
      expect.objectContaining({ type: 'call', occurredOn: today, note: 'They raised 400 so far.' }),
    ]);
    // On the trail with both, in the words of the note, for whoever reads it.
    const events = (await trail('auditor', note.id)).filter((e) => e.action === 'note.correct');
    expect(events.map(({ changes }) => changes)).toEqual([
      expect.arrayContaining([
        { field: 'type', before: 'call', after: 'meeting' },
        { field: 'occurredOn', before: today, after: addDays(today, -3) },
        { field: 'contacts', before: ada!.fullName, after: ben!.fullName },
      ]),
      [{ field: 'note', before: 'They raised 400 so far.', after: 'They raised 450 so far.' }],
    ]);
    expect(events[1]).toMatchObject({
      actorName: personOf('deal.one').displayName,
      requestId: 'req-correct',
      record: { name: expect.stringMatching(/^Meeting with /) as string },
    });
    // Sent again as it stands, it is not a correction.
    await read(ask('deal.one', 'patch', `interactions/${note.id}`, third));
    expect(
      (await trail('auditor', note.id)).filter((e) => e.action === 'note.correct'),
    ).toHaveLength(2);
  });

  it('has one person who was there put right by another of the same name', async () => {
    const [ada] = contactsOf(sponsorId);
    const [namesake] = await query<{ id: string }>(
      `insert into rel.contact (sponsor_id, full_name, email)
       values ($1, $2, 'namesake@example.com') returning id`,
      [sponsorId, ada!.fullName],
    );
    const body = words('Which of the two was it?', { contactIds: [ada!.id] });
    const note = await write('deal.one', `sponsors/${sponsorId}`, body);
    const corrected = sponsorInteraction.parse(
      await read(
        ask('deal.one', 'patch', `interactions/${note.id}`, {
          ...body,
          contactIds: [namesake!.id],
        }),
      ),
    );
    expect(corrected.contacts).toEqual([{ id: namesake!.id, fullName: ada!.fullName }]);
    expect((await trail('auditor', note.id)).map(({ action }) => action)).toEqual([
      'note.correct',
      'note.add',
    ]);
  });

  it('never gives words to a captured interaction, and takes one back only from its own mailbox', async () => {
    const captured = (h.dataset.interactions ?? []).find((i) => i.capturedBy === idOf('deal.one'));
    if (captured === undefined) throw new Error('the made-up book captured nothing for deal.one');
    const path = `interactions/${captured.id}`;
    await refused(ask('deal.one', 'patch', path, words('What the message said')), 404);
    await refused(ask('deal.one', 'get', `${path}/versions`), 404);
    await refused(ask('deal.two', 'delete', path), 404);
    expect(await read(ask('deal.one', 'delete', path))).toEqual({ id: captured.id });
    const { items } = await listed('deal.one', `sponsors/${captured.sponsorId}`);
    expect(items.map(({ id }) => id)).not.toContain(captured.id);
    const removal = (await trail('auditor', captured.id))[0];
    expect(removal?.action).toBe('relationships.remove_interaction');
  });

  it('asks somebody to do the next thing, who sees it among their own until it is done', async () => {
    const at = `opportunities/${deal.id}`;
    const due = addDays(today, 7);
    const note = await write(
      'deal.one',
      at,
      words('They sent the data room.', {
        nextStep: { title: 'Read the data room', dueDate: due, ownerId: idOf('deal.two') },
      }),
    );
    const step = note.nextStep!;
    expect(step).toEqual({
      id: step.id,
      title: 'Read the data room',
      dueDate: due,
      daysToDue: 7,
      owner: { id: idOf('deal.two'), name: personOf('deal.two').displayName },
      state: 'open',
      isYours: true,
    });
    const [mine] = await steps('deal.two', '?mine=true');
    expect(mine).toMatchObject({
      id: step.id,
      noteId: note.id,
      noteType: 'call',
      occurredOn: today,
      sponsor: { id: sponsorId },
      about: { kind: 'deal', id: deal.id },
      isYours: true,
    });
    expect((await steps('deal.one', '?mine=true')).map(({ id }) => id)).not.toContain(step.id);
    expect((await steps('auditor', `?opportunityId=${deal.id}`))[0]).toMatchObject({
      id: step.id,
      isYours: false,
    });
    // The step of two people: hers it was given to, and his who wrote the note.
    const third = await refused(move('head.one', step.id, 'complete'), 422);
    expect(third.detail).toContain('only the person the step is given to, or who wrote the note');
    await refused(move('auditor', step.id, 'complete'), 403);
    expect(nextStep.parse(await read(move('deal.two', step.id, 'complete'))).state).toBe('done');
    expect(await steps('deal.two', '?mine=true')).toEqual([]);
    expect((await listed('deal.one', at)).items[0]?.nextStep?.state).toBe('done');
    for (const command of ['complete', 'cancel'])
      expect((await refused(move('deal.two', step.id, command), 409)).type).toMatch(/transition$/);
    // Pressed by mistake: either of the two takes it up again.
    expect(nextStep.parse(await read(move('deal.one', step.id, 'reopen'))).state).toBe('open');
    await refused(move('deal.one', step.id, 'reopen'), 409);
    expect((await trail('auditor', note.id)).map(({ action }) => action)).toEqual([
      'next_step.reopen',
      'next_step.complete',
      'next_step.add',
      'note.add',
    ]);
    await refused(move('deal.two', NO_SUCH_ID, 'complete'), 404);
    await refused(move('deal.two', 'not-an-id', 'complete'), 404);
  });

  it('is read alone as its lists show it, and so is its next step in any state', async () => {
    const note = await write(
      'deal.one',
      `opportunities/${deal.id}`,
      words('They want an answer this month.', {
        nextStep: { title: 'Give an answer', dueDate: today, ownerId: idOf('deal.two') },
      }),
    );
    const alone = async (who: string, id: string): Promise<SponsorInteraction> =>
      sponsorInteraction.parse(await read(ask(who, 'get', `interactions/${id}`)));
    expect(await alone('deal.one', note.id)).toEqual(note);
    expect(await alone('auditor', note.id)).toEqual({
      ...note,
      isYours: false,
      nextStep: { ...note.nextStep, isYours: false },
    });
    // One that was captured is read the same way.
    const captured = (await listed('deal.two', `sponsors/${sponsorId}`)).items.find(
      (one) => one.note === null,
    );
    if (captured === undefined) throw new Error('nothing was captured with the busiest sponsor');
    expect(await alone('deal.two', captured.id)).toEqual(captured);
    const step = async (who: string) =>
      nextStep.parse(await read(ask(who, 'get', `next-steps/${note.nextStep!.id}`)));
    expect(await step('deal.two')).toEqual(note.nextStep);
    await read(move('deal.two', note.nextStep!.id, 'complete'));
    expect(await step('deal.two')).toEqual({ ...note.nextStep, state: 'done' });
    for (const path of ['interactions', 'next-steps']) {
      await refused(ask('deal.one', 'get', `${path}/${NO_SUCH_ID}`), 404);
      await refused(ask('deal.one', 'get', `${path}/not-an-id`), 404);
    }
    await refused(ask('viewer', 'get', `interactions/${note.id}`), 403);
    await refused(ask('viewer', 'get', `next-steps/${note.nextStep!.id}`), 403);
  });

  it('has its next step put right, dropped or followed by another when it is corrected', async () => {
    const at = `sponsors/${sponsorId}`;
    const give = (title: string, who: string, days: number) => ({
      title,
      dueDate: addDays(today, days),
      ownerId: idOf(who),
    });
    const body = words('Update on the fund.', { nextStep: give('Call again', 'deal.one', 7) });
    const note = await write('deal.one', at, body);
    const put = async (change: Partial<NoteBody>): Promise<SponsorInteraction> =>
      sponsorInteraction.parse(
        await read(ask('deal.one', 'patch', `interactions/${note.id}`, { ...body, ...change })),
      );
    // Left out, it stays as it is.
    const { nextStep: _, ...withoutStep } = body;
    const same = sponsorInteraction.parse(
      await read(ask('deal.one', 'patch', `interactions/${note.id}`, withoutStep)),
    );
    expect(same.nextStep).toEqual(note.nextStep);
    const changed = await put({ nextStep: give('Call in the morning', 'deal.two', 9) });
    expect(changed.nextStep).toMatchObject({
      id: note.nextStep!.id,
      title: 'Call in the morning',
      dueDate: addDays(today, 9),
      owner: { id: idOf('deal.two') },
      state: 'open',
    });
    const [event] = await trail('auditor', note.id);
    expect(event).toMatchObject({ action: 'next_step.change' });
    expect(event?.changes).toEqual(
      expect.arrayContaining([
        { field: 'nextStep', before: 'Call again', after: 'Call in the morning' },
        { field: 'dueDate', before: addDays(today, 7), after: addDays(today, 9) },
      ]),
    );
    // Taken from somebody who can be given none any more, the trail still says who had it.
    const active = (is: boolean) =>
      query('update core.app_user set is_active = $1 where id = $2', [is, idOf('deal.two')]);
    await active(false);
    await put({ nextStep: give('Call in the morning', 'deal.one', 9) });
    await active(true);
    expect((await trail('auditor', note.id))[0]?.changes).toEqual([
      {
        field: 'owner',
        before: personOf('deal.two').displayName,
        after: personOf('deal.one').displayName,
      },
    ]);
    expect((await put({ nextStep: null })).nextStep?.state).toBe('cancelled');
    // One that was dropped is over: the next is another one.
    const another = (await put({ nextStep: give('Ask for the deck', 'deal.one', 3) })).nextStep;
    expect(another).toMatchObject({ title: 'Ask for the deck', state: 'open' });
    expect(another?.id).not.toBe(note.nextStep!.id);
  });

  it('is taken back by its writer: gone from every list, with its open step', async () => {
    const at = `opportunities/${deal.id}`;
    const [ada] = contactsOf(sponsorId);
    const note = await write(
      'deal.one',
      at,
      words('Written on the wrong deal.', {
        contactIds: [ada!.id],
        nextStep: { title: 'A step of no use', dueDate: today, ownerId: idOf('deal.two') },
      }),
    );
    await refused(ask('deal.two', 'delete', `interactions/${note.id}`), 404);
    await read(ask('deal.one', 'delete', `interactions/${note.id}`, undefined, 'req-take-back'));
    for (const who of ['deal.one', 'deal.two']) {
      expect(await notesOf(who, at)).not.toContain('Written on the wrong deal.');
      expect((await steps(who)).map(({ title }) => title)).not.toContain('A step of no use');
      await refused(ask(who, 'get', `interactions/${note.id}`), 404);
      await refused(ask(who, 'get', `interactions/${note.id}/versions`), 404);
      await refused(ask(who, 'get', `next-steps/${note.nextStep!.id}`), 404);
      await refused(move(who, note.nextStep!.id, 'reopen'), 404);
    }
    const [row] = await query<{ note: string | null; people: number; state: string }>(
      `select i.note, (select count(*)::int from rel.interaction_attendee a where a.interaction_id = i.id) as people,
         (select state from ops.task t where t.regarding_id = i.id) as state
       from rel.interaction i where i.id = $1`,
      [note.id],
    );
    expect(row).toEqual({ note: null, people: 0, state: 'cancelled' });
    await refused(ask('deal.one', 'delete', `interactions/${note.id}`), 404);
    expect((await trail('auditor', note.id)).map(({ action }) => action)).toEqual([
      'next_step.cancel',
      'note.remove',
      'next_step.add',
      'note.add',
    ]);
  });

  it('refuses what cannot be so, on the field it is about', async () => {
    const at = `sponsors/${sponsorId}/interactions`;
    const stranger = (h.dataset.contacts ?? []).find((c) => c.sponsorId !== sponsorId)!;
    const step = { title: 'Call back', dueDate: today, ownerId: idOf('deal.one') };
    const wrong: [string, object][] = [
      // A day ahead of the clock's it can be already, east of UTC; two it can be nowhere.
      ['occurredOn', { occurredOn: addDays(today, 2) }],
      ['contactIds', { contactIds: [stranger.id] }],
      ['nextStep.dueDate', { nextStep: { ...step, dueDate: addDays(today, -1) } }],
      ['nextStep.ownerId', { nextStep: { ...step, ownerId: NO_SUCH_ID } }],
      ['nextStep.title', { nextStep: { ...step, title: '   ' } }],
      ['note', { note: '   ' }],
      ['note', { note: 'x'.repeat(4001) }],
      // What pasted words can carry and nobody sees; the database takes no NUL at all.
      ['note', { note: 'Fine.\u0000' }],
      ['nextStep.title', { nextStep: { ...step, title: 'Call\u0007 back' } }],
      // Mail and calendar are captured, never typed: a body of a message has no way in here.
      ['type', { type: 'email' }],
      ['type', { type: 'event' }],
    ];
    const count = async (): Promise<number> =>
      (await query<{ n: number }>('select count(*)::int as n from rel.interaction'))[0]!.n;
    const before = await count();
    for (const [path, change] of wrong) {
      const problem = await refused(
        ask('deal.one', 'post', at, { ...words('Fine.'), ...change }),
        400,
      );
      expect(
        problem.errors?.map((e) => e.path),
        JSON.stringify(change),
      ).toEqual([path]);
    }
    expect(await count()).toBe(before);
  });

  it('is written and read by the roles that work with sponsors, and an auditor only reads (SEC-5.4)', async () => {
    const places = [`sponsors/${sponsorId}`, `opportunities/${deal.id}`];
    for (const who of ['viewer', 'investor_relations', 'platform_admin']) {
      for (const at of places) {
        await refused(ask(who, 'get', `${at}/interactions`), 403);
        await refused(ask(who, 'post', `${at}/interactions`, words('x')), 403);
      }
      await refused(ask(who, 'get', 'next-steps?mine=true'), 403);
    }
    for (const at of places)
      await refused(ask('auditor', 'post', `${at}/interactions`, words('x')), 403);
  });

  it('is not written about a deal whose sponsor the writer may not open', async () => {
    const hidden = await kit.create(aDeal('Undertow'));
    const other = h.dataset.sponsors.find((s) => s.id !== sponsorId)!;
    await query(
      'update deal.opportunity set sponsor_id = $1, sponsor_fund_id = null where id = $2',
      [other.id, hidden.id],
    );
    await query(
      "insert into core.walled_record (wall_id, entity, entity_id) values ($1, 'sponsor', $2)",
      [h.dataset.walls[0]!.id, other.id],
    );
    const at = `opportunities/${hidden.id}`;
    await write('head.one', at, words('Known to the people of this sponsor.'));
    expect(await listed('deal.one', at)).toEqual({
      asOf: today,
      items: [],
      nextCursor: null,
      people: [],
    });
    const problem = await refused(ask('deal.one', 'post', `${at}/interactions`, words('x')), 403);
    expect(problem.detail).toBe(
      'A note is kept with the sponsor of the deal, which you may not open.',
    );
  });

  it('lists what was written about one day the latest first, across the pages', async () => {
    const at = `opportunities/${(await kit.create(aDeal('Ferry'))).id}`;
    const said = ['one', 'two', 'three', 'four', 'five'];
    for (const note of said) await write('deal.one', at, words(note));
    const found: (string | null)[] = [];
    let cursor: string | null = null;
    do {
      const more: string = cursor === null ? '' : `&cursor=${cursor}`;
      const page = sponsorInteractionPage.parse(
        await read(ask('deal.two', 'get', `${at}/interactions?limit=2${more}`)),
      );
      found.push(...page.items.map(({ note }) => note));
      cursor = page.nextCursor;
    } while (cursor !== null);
    expect(found).toEqual([...said].reverse());
  });
});
