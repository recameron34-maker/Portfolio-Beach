import { Inject, Injectable } from '@nestjs/common';
import type { AdapterSet, Principal } from '@pb/adapters';
import { mayCall } from '@pb/contracts';
import type { SearchAnswer } from '@pb/contracts';
import { zoneOf } from '../common/dates.js';
import { wordsIn } from '../common/text-search.js';
import { ADAPTERS } from '../common/tokens.js';
import { DbService } from '../db/db.service.js';
import * as sources from './sources.js';

/** The lists of records, where every company and every fund on record has its row. */
const RECORDS = '/book/records/{kind}';

/** Every kind the search looks through, in the order it is shown, with the route whose roles read it. */
const KINDS: readonly { ask: typeof sources.vehicles; asOn: string }[] = [
  { ask: sources.vehicles, asOn: '/vehicles' },
  { ask: sources.clients, asOn: '/clients' },
  { ask: sources.investments, asOn: '/investments' },
  { ask: sources.sponsors, asOn: '/sponsors' },
  { ask: sources.funds, asOn: '/sponsors/{id}' },
  { ask: sources.companies, asOn: '/investments' },
  { ask: sources.contacts, asOn: '/sponsors/{id}/contacts' },
  { ask: sources.deals, asOn: '/opportunities' },
  { ask: sources.notices, asOn: '/capital-notices' },
  { ask: sources.documents, asOn: '/documents' },
  { ask: sources.notes, asOn: '/interactions/{id}' },
  { ask: sources.steps, asOn: '/next-steps' },
  { ask: sources.tasks, asOn: '/tasks' },
  { ask: sources.diligence, asOn: '/opportunities/{id}' },
];

@Injectable()
export class SearchService {
  constructor(
    private readonly db: DbService,
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
  ) {}

  /**
   * Every list asked for the words typed, in one transaction as the person who asks. Which kinds
   * are asked follows the roles alone, never what another kind found, so an answer costs the same
   * whatever stands behind a wall. Nothing is opened, so nothing is audited; the words are not
   * logged (SEC-11.4).
   */
  search(principal: Principal, requestId: string, words: string): Promise<SearchAnswer> {
    if (wordsIn(words).length === 0) return Promise.resolve({ q: words, groups: [] });
    const { clock } = this.adapters;
    const asked = {
      words,
      today: clock.today(),
      zone: zoneOf(clock),
      readsRecords: mayCall(principal.roles, 'GET', RECORDS),
    };
    return this.db.run(principal, requestId, async (tx) => {
      const groups: SearchAnswer['groups'] = [];
      for (const { ask, asOn } of KINDS)
        if (mayCall(principal.roles, 'GET', asOn)) groups.push(await ask(tx, asked));
      return { q: words, groups: groups.filter((group) => group.total > 0) };
    });
  }
}
