import type {
  BookKind,
  BookRecord,
  DoubleCommandBody,
  DoubleField,
  DoubleItem,
  DoubleKind,
  DoublePair,
  DoubleRecord,
  DoubleRequest,
  Doubles,
  DoubleSide,
  TakeBackGroup,
} from '@pb/contracts';
import { BOOK_KIND_SPECS, bookFieldsOf } from '@pb/validation';
import type { StandInAnswer } from './test-api.js';

/*
 * Two records that are one, as the API answers for them (decision 0041 D39), for the tests of its
 * pages. In the stand-in's book a record is named by its name, so to join two is to write the name
 * of the one that stays wherever the other one stood. Nothing here stands in the way of a join: a
 * test says so itself where it is about that. A person is told by the roles they sign in with.
 */

type Held = Map<BookKind, BookRecord[]>;

/** The field a record of the kind is called by. */
const CALLED: Readonly<Record<DoubleKind, string>> = {
  sponsor: 'sponsor',
  fund: 'fund',
  company: 'company',
  client: 'client',
  contact: 'fullName',
};
/** What is not chosen between two records: what they are called, and whose they are. */
const NOT_CHOSEN: ReadonlySet<string> = new Set([...Object.values(CALLED), 'alsoKnownAs']);

const IN_LAW: ReadonlySet<string> = new Set(['llc', 'lp', 'inc', 'ltd']);
/** A name without its case, its punctuation and the legal form at its end. */
function plainName(name: string): string {
  const words = name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== '');
  return (IN_LAW.has(words.at(-1) ?? '') ? words.slice(0, -1) : words).join(' ');
}

interface Kept {
  kind: DoubleKind;
  stays: BookRecord;
  leaves: BookRecord;
  requests: (DoubleRequest & { by: string })[];
  /** Once they are joined: when, by whom, and how each value stood that the join wrote over. */
  joined: { at: string; by: string | null; undo: (() => void)[] } | null;
}

export interface DoublesOf {
  held: Held;
  roles: () => readonly string[];
  problem: (status: number, detail: string) => StandInAnswer;
  now: string;
}

export function standInDoubles({ held, roles, problem, now }: DoublesOf): {
  answer: (method: string, path: string, body: unknown) => StandInAnswer | null;
} {
  const pairs: Kept[] = [];
  const me = (): string => roles().join(' ');
  const myName = (): string => (me() === 'operations' ? 'Operations One' : 'Head One');
  const nameOf = (kind: DoubleKind, { values }: BookRecord): string => values[CALLED[kind]] ?? '';
  const recordOf = (kind: DoubleKind, record: BookRecord): DoubleRecord => ({
    id: record.id,
    name: nameOf(kind, record),
    sponsor: kind === 'fund' || kind === 'contact' ? (record.values.sponsor ?? null) : null,
  });
  const itemOf = ({
    kind,
    stays,
    leaves,
  }: Pick<Kept, 'kind' | 'stays' | 'leaves'>): DoubleItem => ({
    kind,
    stays: recordOf(kind, stays),
    leaves: recordOf(kind, leaves),
  });

  /** The records that name one of the kind, with the field that does. */
  const naming = (kind: DoubleKind, name: string): { of: BookKind; record: BookRecord }[] =>
    kind === 'contact'
      ? []
      : [...held].flatMap(([of, records]) =>
          of === kind
            ? []
            : records
                .filter(({ values }) => values[CALLED[kind]] === name)
                .map((record) => ({ of, record })),
        );
  const holds = (kind: DoubleKind, name: string): TakeBackGroup[] => {
    const byKind = new Map<BookKind, string[]>();
    for (const { of, record } of naming(kind, name))
      byKind.set(of, [...(byKind.get(of) ?? []), record.title]);
    return [...byKind].map(([of, titles]) => {
      const { label, plural } = BOOK_KIND_SPECS[of];
      return {
        called: (titles.length === 1 ? label : plural).toLowerCase(),
        count: titles.length,
        titles: titles.sort().slice(0, 6),
      };
    });
  };
  const sideOf = (kind: DoubleKind, record: BookRecord): DoubleSide => ({
    ...recordOf(kind, record),
    otherNames: record.otherNames ?? [],
    holds: holds(kind, nameOf(kind, record)),
    holdsUnseen: false,
  });

  const isOpen = ({ state }: DoubleRequest): boolean => state === 'Asked';
  const said = ({ by, ...request }: Kept['requests'][number]): DoubleRequest => ({
    ...request,
    isOwn: by === me(),
  });
  /** The two of a pair, whichever is named first; the way they were asked for or joined goes before. */
  const pairOf = (kind: DoubleKind, [stays, leaves]: readonly [string, string]): Kept | null => {
    const known = pairs.find(
      (one) =>
        one.kind === kind &&
        [one.stays.id, one.leaves.id].includes(stays) &&
        [one.stays.id, one.leaves.id].includes(leaves),
    );
    if (known !== undefined) {
      if (known.joined === null && !known.requests.some(isOpen) && known.stays.id !== stays)
        [known.stays, known.leaves] = [known.leaves, known.stays];
      return known;
    }
    const [here, there] = [stays, leaves].map((id) =>
      (held.get(kind) ?? []).find((record) => record.id === id),
    );
    if (here === undefined || there === undefined || here === there) return null;
    const made: Kept = { kind, stays: here, leaves: there, requests: [], joined: null };
    pairs.push(made);
    return made;
  };

  const fieldsOf = ({ kind, stays, leaves, joined }: Kept): DoubleField[] =>
    bookFieldsOf(kind).flatMap(({ key }): DoubleField[] => {
      const [here, there] = [stays, leaves].map(({ values }) => values[key] ?? null);
      if (NOT_CHOSEN.has(key) || (here ?? there ?? null) === null) return [];
      const differ = here !== null && there !== null && here !== there;
      return [
        {
          field: key,
          stays: here ?? null,
          leaves: there ?? null,
          takes: joined === null && here === null && key !== 'email',
          before: null,
          choice: joined === null && differ && key !== 'email' ? key : null,
        },
      ];
    });
  const show = (pair: Kept): DoublePair => {
    const { kind, stays, leaves, requests, joined } = pair;
    const [open] = requests.filter(isOpen);
    const sides = [sideOf(kind, stays), sideOf(kind, leaves)] as const;
    return {
      kind,
      stays: sides[0],
      leaves: sides[1],
      isJoined: joined !== null,
      fields: fieldsOf(pair),
      doubled: [],
      names: kind === 'contact' ? [] : [nameOf(kind, leaves)],
      notes: [],
      stops: [],
      digest: `pair-${stays.id}-${JSON.stringify(sides).length}-${String(joined !== null)}`,
      open: open === undefined ? null : { ...said(open), changed: false },
      earlier: requests
        .filter((one) => !isOpen(one))
        .map(said)
        .reverse(),
    };
  };

  const join = (pair: Kept, takes: readonly string[]): void => {
    const { kind, stays, leaves } = pair;
    const undo: (() => void)[] = [];
    const write = (record: BookRecord, key: string, value: string | null): void => {
      const was = record.values[key] ?? null;
      record.values[key] = value;
      undo.push(() => {
        record.values[key] = was;
      });
    };
    for (const { field, takes: isLacking, choice } of fieldsOf(pair))
      if (isLacking || (choice !== null && takes.includes(choice)))
        write(stays, field, leaves.values[field] ?? null);
    const [name, other] = [nameOf(kind, stays), nameOf(kind, leaves)];
    for (const { record } of naming(kind, other)) write(record, CALLED[kind], name);
    const { otherNames } = stays;
    const added = kind === 'contact' ? leaves.values.email : other;
    if (typeof added === 'string') stays.otherNames = [...(otherNames ?? []), added];
    const list = held.get(kind) ?? [];
    list.splice(list.indexOf(leaves), 1);
    undo.push(() => {
      if (otherNames === undefined) delete stays.otherNames;
      else stays.otherNames = otherNames;
      list.push(leaves);
    });
    pair.joined = { at: now, by: myName(), undo };
  };

  const command = (pair: Kept, body: DoubleCommandBody): StandInAnswer => {
    const { command: what, reason, digest, takes = [] } = body;
    const open = pair.requests.find(isOpen);
    const done = (): StandInAnswer => ({ status: 200, body: show(pair) });
    const ask = (more: Partial<DoubleRequest>): void => {
      pair.requests.push({
        id: `00000000-0000-4000-8000-${String(800_000_000_000 + pairs.indexOf(pair) * 100 + pair.requests.length)}`,
        what: pair.joined === null ? 'join' : 'part',
        state: 'Asked',
        reason: reason ?? 'They are two.',
        stays: pair.stays.id,
        takes: [...takes],
        apart: false,
        askedBy: myName(),
        isOwn: true,
        askedAt: now,
        decidedBy: null,
        decidedAt: null,
        decisionReason: null,
        ...more,
        by: me(),
      });
    };
    const decide = (more: Partial<DoubleRequest>): void => {
      if (open !== undefined)
        Object.assign(open, {
          decidedBy: myName(),
          decidedAt: now,
          decisionReason: reason ?? null,
          ...more,
        });
    };
    switch (what) {
      case 'ask':
        if (reason === undefined || digest === undefined)
          return problem(400, 'Say why, and what was shown.');
        if (open !== undefined) return problem(409, 'This was asked for already.');
        ask({});
        return done();
      case 'apart':
        if (pair.joined !== null) return problem(422, 'These two were joined.');
        if (open === undefined) ask({ state: 'Withdrawn', apart: true, decidedAt: now });
        else decide({ state: open.by === me() ? 'Withdrawn' : 'Refused', apart: true });
        return done();
      case 'approve': {
        if (open === undefined) return problem(409, 'Nothing waits for a decision here any more.');
        if (open.by === me() || !roles().includes('approver'))
          return problem(403, 'Another person approves it.');
        decide({ state: 'Done' });
        if (pair.joined === null) join(pair, open.takes);
        else {
          for (const step of [...pair.joined.undo].reverse()) step();
          pair.joined = null;
        }
        return done();
      }
      case 'refuse':
      case 'withdraw':
        if (open === undefined) return problem(409, 'Nothing waits for a decision here any more.');
        decide({ state: what === 'refuse' ? 'Refused' : 'Withdrawn' });
        return done();
    }
  };

  const list = (): Doubles => {
    const settled = (a: BookRecord, b: BookRecord): boolean =>
      pairs.some(
        ({ stays, leaves, requests }) =>
          [stays, leaves].includes(a) &&
          [stays, leaves].includes(b) &&
          requests.some((one) => isOpen(one) || one.apart),
      );
    const likely = (Object.keys(CALLED) as DoubleKind[]).flatMap((kind) => {
      const all = held.get(kind) ?? [];
      return all.flatMap((stays, at) =>
        all
          .slice(at + 1)
          .filter(
            (leaves) =>
              plainName(nameOf(kind, stays)) === plainName(nameOf(kind, leaves)) &&
              !settled(stays, leaves),
          )
          .map((leaves) => itemOf({ kind, stays, leaves })),
      );
    });
    const joined = pairs.flatMap((pair) =>
      pair.joined === null ? [] : [{ ...itemOf(pair), at: pair.joined.at, by: pair.joined.by }],
    );
    return {
      likely,
      likelyInAll: likely.length,
      waiting: pairs.flatMap((pair) =>
        pair.requests.filter(isOpen).map((request) => {
          const { what, reason, askedBy, isOwn, askedAt } = said(request);
          return { ...itemOf(pair), what, reason, askedBy, isOwn, askedAt };
        }),
      ),
      joined,
      joinedInAll: joined.length,
    };
  };

  return {
    answer: (method, path, body) => {
      if (path === '/book/doubles') return { status: 200, body: list() };
      const about = /^\/book\/doubles\/([a-z]+)\/([0-9a-f-]+)\/([0-9a-f-]+)(\/commands)?$/.exec(
        path,
      );
      if (about === null) return null;
      const [, kind = '', stays = '', leaves = '', isCommand] = about;
      const pair = kind in CALLED ? pairOf(kind as DoubleKind, [stays, leaves]) : null;
      if (pair === null) return problem(404, 'Record not found');
      return isCommand === undefined
        ? { status: 200, body: show(pair) }
        : command(pair, body as DoubleCommandBody);
    },
  };
}
