/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- shared by the area's tests */
// The Worker's handler over the real store, for the tests of this folder: empty, or with a store
// that was written before put back into it.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
// The page's own half, as the browser runs it.
import { PrivateServer } from '../../../apps/web/src/private/server.ts';
import { quickStore } from '../quick.mjs';
import { createHandler } from '../routes.mjs';
import { timeCode } from '../team/auth.mjs';
import { TeamBook } from '../team/store.mjs';

export const site = 'https://cameroncastle.com';
export const digest = (value) => createHash('sha256').update(value).digest('hex');
export const files = {
  book: '<style>:root{--a:1}</style>',
  onboarding: '',
  palette: { brand: {}, ui: {}, status: {} },
  styles: '',
  stamp: '',
  lake: '',
  series: '',
  comparison: '',
  verifier: '',
};

const stored = (value) =>
  typeof value === 'object' && value !== null ? Buffer.from(value.base64, 'base64') : value;
/** Makes the tables of a store as they were made then, and puts its rows and values back. */
function putBack({ tables, values }, sqlite, kept) {
  for (const [name, { sql, rows }] of Object.entries(tables)) {
    sqlite.exec(sql);
    for (const row of rows)
      sqlite
        .prepare(`INSERT INTO ${name} VALUES(${row.map(() => '?').join(',')})`)
        .run(...row.map(stored));
  }
  for (const [key, value] of Object.entries(values)) kept.set(key, value);
}

/**
 * The Worker's handler over the real store, with the site's files as a list of names. `held` is a
 * store written before (fixtures/earlier-portal.json), with the key of its owner. `lab` is the
 * short password the owner has given the Lab, which is kept in a store of its own.
 */
export function office({ held, lab, look } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  const kept = new Map();
  if (held) putBack(held, sqlite, kept);
  const store = new TeamBook({
    blockConcurrencyWhile: (work) => work(),
    storage: {
      kv: {
        get: (key) => kept.get(key),
        put: (key, value) => kept.set(key, value),
        delete: (key) => kept.delete(key),
      },
      transactionSync(work) {
        sqlite.exec('BEGIN');
        try {
          const result = work();
          sqlite.exec('COMMIT');
          return result;
        } catch (error) {
          sqlite.exec('ROLLBACK');
          throw error;
        }
      },
      sql: {
        exec(query, ...values) {
          if (!values.length && query.includes(';')) return sqlite.exec(query);
          const bound = values.map((v) => (v instanceof ArrayBuffer ? new Uint8Array(v) : v));
          const rows = sqlite
            .prepare(query)
            .all(...bound)
            .map((row) => ({ ...row }));
          return { toArray: () => rows };
        },
      },
    },
  });
  const owner = held?.signIn.ownerCode ?? randomBytes(32).toString('base64url');
  const labKept = new Map();
  const labStore = {
    get: (key) => structuredClone(labKept.get(key)),
    put: (key, value) => labKept.set(key, structuredClone(value)),
    delete: (key) => labKept.delete(key),
  };
  /** Gives the Lab a short password, as its owner does there. */
  const setLab = (code) =>
    quickStore(labStore, { operation: 'prepare', verifier: files.verifier, code });
  const outside = [];
  /** Whether the store answers at all. */
  const line = { down: false };
  const env = {
    PE_ADMIN_DIGEST: digest(owner),
    PE_TEAM: {
      getByName(name) {
        assert.ok(['pe-office-v1', 'owner-quick-v1'].includes(name), name);
        return {
          async fetch(url, init) {
            if (line.down) throw new Error('The store is being moved.');
            if (name === 'pe-office-v1') return store.fetch(new Request(url, init));
            if (lab !== undefined && !labKept.size && !line.lab) await setLab(lab);
            line.lab = true;
            return Response.json(await quickStore(labStore, JSON.parse(init.body)));
          },
        };
      },
    },
    ASSETS: {
      async fetch(request) {
        const { pathname } = new URL(request.url);
        const known = {
          '/pb-private/': ['text/html', '<title>The app</title>'],
          '/pb-private/assets/index-abcdefgh.js': ['text/javascript', 'app()'],
        }[pathname];
        return known
          ? new Response(known[1], { headers: { 'content-type': known[0] } })
          : new Response('no such file', { status: 404 });
      },
    },
  };
  const handle = createHandler(
    (request) => {
      outside.push(new URL(request.url).pathname);
      return new Response('the public site');
    },
    { ...files, ...look },
  );
  const ask = (method, path, { cookie, headers = {}, body } = {}) =>
    handle(
      new Request(site + path, {
        method,
        redirect: 'manual',
        headers: {
          ...(method === 'GET' || method === 'HEAD' ? {} : { origin: site }),
          ...(cookie ? { cookie } : {}),
          ...headers,
        },
        ...(body === undefined ? {} : { body, duplex: 'half' }),
      }),
      env,
    );
  const form = (path, values, cookie) =>
    ask('POST', path, {
      cookie,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(values).toString(),
    });
  const cookieOf = (answer) => answer.headers.get('set-cookie').split(';')[0];
  /** Signs a person in through the pages, pairing the authenticator the first time. */
  async function signIn(
    code,
    { door = '/app', steps = 0, seed, organization = 'Example Capital' } = {},
  ) {
    const first = await form('/secret/team' + door + '/unlock', { code });
    assert.equal(first.status, 303);
    assert.equal(first.headers.get('location'), '/secret/team/verify');
    const step = cookieOf(first);
    const page = await (await ask('GET', '/secret/team/verify', { cookie: step })).text();
    const key = seed ?? page.match(/id="setup-key"[^>]*>([A-Z2-7]+)</)[1];
    const otp = await timeCode(key, Math.floor(Date.now() / 30000) + steps);
    const done = await form('/secret/team/verify', { otp, organization }, step);
    // Why it was refused, without the page around it: that shows the setup key.
    assert.equal(done.status, 303, /role="alert">([^<]+)/.exec(await done.text())?.[1]);
    assert.equal(
      done.headers.get('location'),
      '/secret/team' + door + (door === '/app' ? '/' : ''),
    );
    assert.match(done.headers.get('set-cookie'), /Secure; HttpOnly; SameSite=Strict/);
    return { cookie: cookieOf(done), key };
  }
  const post = (operation, input, cookie) =>
    ask('POST', '/secret/team/' + operation, {
      cookie,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
  const close = () => sqlite.close();
  return { ask, form, post, signIn, setLab, owner, env, outside, line, sqlite, close };
}

/** The full portal's calls as a browser sends them: with the sign-in it holds at that moment. */
export const pageOf = (at, browser) =>
  new PrivateServer(site + '/secret/team/', (url, { method = 'GET', headers, body } = {}) =>
    at.ask(method, new URL(url).pathname + new URL(url).search, {
      cookie: browser.cookie,
      headers,
      body,
    }),
  );
