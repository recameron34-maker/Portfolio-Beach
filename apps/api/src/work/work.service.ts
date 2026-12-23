import { Inject, Injectable } from '@nestjs/common';
import type { AdapterSet, Principal } from '@pb/adapters';
import { WORK_LINES_MAX, hiddenWork, rolesOfStep } from '@pb/contracts';
import type { ClosingChecklist, WorkKind, WorkListQuery, WorkPage } from '@pb/contracts';
import type { Tx } from '@pb/db';
import { readersDay, workList, workShown } from '@pb/workflows';
import type { Desk } from '../composition.js';
import { zoneOf } from '../common/dates.js';
import { ADAPTERS, CLOSING_CHECKLIST, DEFINITIONS, DESK } from '../common/tokens.js';
import { DbService } from '../db/db.service.js';
import { loadRecordRefs, recordKeyText, requireRecord } from './records.js';
import { workDaysOf } from './settings.js';
import type { WorkSettings } from './settings.js';
import { WORK_SOURCES } from './sources.js';
import type { FoundWork, WorkRead } from './sources.js';

/*
 * My work (decision 0041 D32, docs/18 section 26): one list over the whole book of what waits for
 * somebody, worked out when it is read and stored nowhere. What each record asks for is the rule's
 * (controls-work.ts); which records there are is the caller's own to read, by role and by
 * row-level security. A kind whose own list their role does not open is named and nothing is said
 * of it, and a record behind a wall is not mentioned at all.
 */

@Injectable()
export class WorkService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
    @Inject(DEFINITIONS) private readonly definitions: WorkSettings,
    @Inject(DESK) private readonly desk: Desk,
    @Inject(CLOSING_CHECKLIST) private readonly checklist: ClosingChecklist,
  ) {}

  read(principal: Principal, requestId: string, asked: WorkListQuery): Promise<WorkPage> {
    const today = readersDay(asked.on, this.adapters.clock.today());
    // A desk that drafts no ticket keeps no payment instructions either: it has no such list, so
    // none is read and none is said to be hidden.
    const off: readonly WorkKind[] = this.desk.tradeTickets ? [] : ['wire'];
    const hidden = hiddenWork(principal.roles).filter((kind) => !off.includes(kind));
    const at: WorkRead = {
      reader: { id: principal.userId, name: principal.displayName },
      today,
      zone: zoneOf(this.adapters.clock),
      position: asked.investmentId ?? null,
      definitions: this.definitions,
      days: workDaysOf(this.definitions),
      desk: {
        tradeTickets: this.desk.tradeTickets,
        recordPayment: rolesOfStep('record_payment'),
      },
      checklist: this.checklist,
    };
    return this.db.run(principal, requestId, async (tx) => {
      if (at.position !== null)
        await requireRecord(tx, { entity: 'core.investment', id: at.position });
      const found: FoundWork[] = [];
      // One statement at a time on the transaction's connection, as every service does.
      for (const { kinds, ofPosition, read } of WORK_SOURCES) {
        if (kinds.some((kind) => hidden.includes(kind) || off.includes(kind))) continue;
        if (at.position !== null && !ofPosition) continue;
        for (const item of await read(tx, at)) if (item !== null) found.push(item);
      }
      const list = workList(
        await named(tx, at.zone, found),
        { is: [principal.userId], roles: principal.roles },
        today,
      );
      return {
        asOf: today,
        ...workShown(list, { who: asked.who, kind: asked.kind }, WORK_LINES_MAX),
        counts: list.counts,
        kinds: list.kinds,
        hidden,
      };
    });
  }
}

/** The lines with their records named; one about a record the caller does not read is left out. */
async function named(tx: Tx, zone: string, found: readonly FoundWork[]): Promise<FoundWork[]> {
  const names = await loadRecordRefs(
    tx,
    zone,
    found.flatMap(({ about }) => (about === null ? [] : [about])),
  );
  return found.flatMap((item) => {
    if (item.about === null) return [item];
    const about = names.get(recordKeyText(item.about));
    return about === undefined ? [] : [{ ...item, about }];
  });
}
