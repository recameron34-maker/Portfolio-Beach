import { vi } from 'vitest';
import type { BookEntryBody, BookKind, BookValues, Principal, Taxonomy } from '@pb/contracts';
import { BOOK_KIND_SPECS } from '@pb/validation';
import { dealStageMachine } from '@pb/workflows';
import { LISTS } from '../../../../packages/validation/src/book/fixtures.js';
import { standInBook } from '../pages/book/test-api.js';
import type { StandInAnswer, StandInBook } from '../pages/book/test-api.js';
import { exportRoute } from './downloads.js';
import { taxonomyFixture } from './fixtures-pipeline.js';
import { rolePrincipal } from './fixtures-valuations.js';

/** What some values mean, as the taxonomy says it of the lists of a class's terms (migration 0060). */
const MEANS: ReadonlyMap<string, string> = new Map([
  [
    'security_type.common',
    'Ordinary shares with no preference: paid after every other class in a sale, and usually the shares that vote.',
  ],
  [
    'security_type.warrant',
    'A right to buy shares of a class at a fixed price until an expiry date.',
  ],
  [
    'participation.capped',
    'After its preference the class shares what is left with common, up to a cap.',
  ],
]);

/** The lists of the taxonomy fixture, and those only the forms of the book choose from. */
export function bookTaxonomy(): Taxonomy {
  const list = (domain: string, labels: readonly string[]): Taxonomy['domains'][number] => ({
    domain,
    terms: labels.map((label, at) => ({
      code: `${domain}.${label.toLowerCase().replace(/[^a-z]+/g, '_')}`,
      label,
      parentCode: null,
      active: true,
      sortOrder: at + 1,
    })),
  });
  const own = [
    ...taxonomyFixture().domains,
    list('vehicle_type', ['Co-invest fund', 'CV fund', 'Primary program (fund of funds)']),
    list('sponsor_tier', ['Core relationship', 'Active', 'Watch', 'New']),
    list('strategy', ['Buyout', 'Growth', 'Secondaries']),
    list('flow_type', [
      'Contribution',
      'Distribution',
      'Fee',
      'Expense',
      'Recallable distribution',
    ]),
    list('notice_type', ['Capital call', 'Distribution', 'Fee notice']),
    list('valuation_method', ['Sponsor mark', 'Market multiple', 'Cost']),
    list('deal_stage', dealStageMachine.states),
    list('doc_type', [
      'Quarterly letter',
      'Quarterly financials',
      'Capital call',
      'Capital account statement',
      'Investment memo',
      'Management presentation',
      'Side letter',
      'Closing set',
      'Other',
    ]),
  ];
  const known = new Set(own.map(({ domain }) => domain));
  // The rest as the database is seeded with them: the terms of a class of shares and its rights.
  const seeded = [...LISTS]
    .filter(([domain]) => !known.has(domain))
    .map(([domain, terms]) => ({
      domain,
      terms: terms.map((term, at) => ({
        ...term,
        ...(MEANS.has(term.code) ? { plainWords: MEANS.get(term.code) } : {}),
        parentCode: null,
        active: true,
        sortOrder: at + 1,
      })),
    }));
  return { domains: [...own, ...seeded] };
}

export interface BookApi extends StandInBook {
  /** Who is signed in from now on. */
  signIn: (roles: Principal['roles']) => void;
  /** Answers the next request to an address in its own way, once: a refusal, a slow answer, a failure. */
  once: (path: RegExp, answer: () => StandInAnswer | Promise<StandInAnswer>) => void;
  /** Holds the next request to an address back, as a slow connection does, until it is let go within act. */
  hold: (path: RegExp) => () => Promise<void>;
  /** Does what is next asked of an address, and loses the answer on its way back. */
  lose: (path: RegExp) => void;
  /** Fails a read as a service does that is down, the second time it is asked for as well. */
  fail: (path: RegExp, why: string) => void;
  /** Puts a record in the book beside the page, as somebody else would. */
  add: (kind: BookKind, values: BookValues) => void;
  /** Cuts the connection, or brings it back: without one no request is answered. */
  connect: (is: boolean) => void;
}

/** Something kept for the next request to an address. */
interface Own<T> {
  path: RegExp;
  own: T;
}
function takeFor<T>(kept: Own<T>[], url: string): T | undefined {
  const at = kept.findIndex((one) => one.path.test(url));
  return at < 0 ? undefined : kept.splice(at, 1)[0]?.own;
}

/**
 * Puts the stand-in for the book's API behind fetch, with who is signed in and the lists beside
 * it. Any other address answers 404, or as `others` says. Restore with vi.restoreAllMocks().
 */
export function mockBookApi({
  roles = ['operations'],
  empty = false,
  others = {},
}: {
  roles?: Principal['roles'];
  empty?: boolean;
  others?: Record<string, unknown>;
} = {}): BookApi {
  let signedIn = roles;
  let connected = true;
  const book = standInBook({ empty, roles: () => signedIn });
  const special: Own<() => StandInAnswer | Promise<StandInAnswer>>[] = [];
  const held: Own<Promise<void>>[] = [];
  const lost: Own<true>[] = [];
  const answerTo = (method: string, url: string, body: unknown): StandInAnswer | null => {
    const asked = new URL(url, 'http://test.local');
    const { pathname, search } = asked;
    if (pathname === '/api/v1/auth/me') return { status: 200, body: rolePrincipal(signedIn) };
    if (pathname === '/api/v1/taxonomy') return { status: 200, body: bookTaxonomy() };
    if (method === 'POST' && pathname === '/api/v1/exports')
      return exportRoute(asked, method, body);
    // An address with its search first: the same route may be asked for one thing or for all.
    for (const address of [`${pathname}${search}`, pathname])
      if (address in others) return { status: 200, body: others[address] };
    return book.answer(method, url, body);
  };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (!connected) throw new TypeError('Failed to fetch');
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    await takeFor(held, url);
    const own = takeFor(special, url);
    const isLost = takeFor(lost, url) !== undefined;
    const sent: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    const answer = (await own?.()) ??
      answerTo((init?.method ?? 'GET').toUpperCase(), url, sent) ?? {
        status: 404,
        body: { type: 'about:blank', title: 'Not found', status: 404, request_id: 'test' },
      };
    if (isLost) throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify(answer.body), {
      status: answer.status,
      headers: {
        'content-type': answer.status >= 400 ? 'application/problem+json' : 'application/json',
      },
    });
  });
  const once: BookApi['once'] = (path, answer) => special.push({ path, own: answer });
  return {
    ...book,
    signIn: (next) => {
      signedIn = next;
    },
    once,
    hold: (path) => {
      let letGo: () => void = () => undefined;
      held.push({ path, own: new Promise((resolve) => (letGo = resolve)) });
      return async () => {
        letGo();
        await new Promise((resolve) => setTimeout(resolve, 20));
      };
    },
    lose: (path) => {
      lost.push({ path, own: true });
    },
    connect: (is) => {
      connected = is;
    },
    fail: (path, why) => {
      const answer = (): StandInAnswer => ({
        status: 500,
        body: { type: 'about:blank', title: why, status: 500, request_id: 'test' },
      });
      once(path, answer);
      once(path, answer);
    },
    add: (kind, values) => {
      // Names that differ in a number alone are close to each other: each is said to be its own.
      const names = BOOK_KIND_SPECS[kind].fields.flatMap(({ key, party }) => {
        const name = values[key];
        return party === undefined || typeof name !== 'string'
          ? []
          : [{ party, name, recordId: null }];
      });
      const body: BookEntryBody = { kind, values, names };
      const { status } = book.answer('POST', '/api/v1/book/entries', body) ?? { status: 404 };
      if (status !== 201) throw new Error(`the stand-in took no ${kind}: ${String(status)}`);
    },
  };
}

/** A file as the person's own computer holds it. The stand-in reads it by its name. */
export const fileNamed = (name: string, content = `the content of ${name}`): File =>
  new File([content], name);
