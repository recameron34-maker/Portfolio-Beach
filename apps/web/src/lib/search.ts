import { DOCUMENT_TEXT_SEARCHED, mayCall } from '@pb/contracts';
import type { RecordKind, SearchGroup, SearchHit, SearchKind } from '@pb/contracts';
import { previewMode } from '../app/env.js';
import { formatDate, labelOf, plural } from './format.js';
import { noticeState } from './notices.js';
import { recordPath } from './record-path.js';
import { humanizeState } from './states.js';

/*
 * What the search of the shell says of a record it found and where it leads (decision 0041, D31).
 * A record with a page of its own opens it; one without opens the page that shows it.
 */

/** A page to open, as the router takes one. */
export interface Place {
  to: string;
  params?: Readonly<Record<string, string>>;
  search?: Readonly<Record<string, string>>;
}

export interface Hit {
  id: string;
  /** The record's name. */
  name: string;
  /** What tells it from another of the same name. */
  detail: string;
  /** Null where this person has no page that shows it. */
  place: Place | null;
}

export interface HitGroup {
  kind: SearchKind;
  heading: string;
  hits: Hit[];
  total: number;
  /** The list of all of them, when it holds more than is shown and there is such a page. */
  all: { words: string; place: Place } | null;
}

/** What each kind is called over its results, and in "All 23 documents". */
export const KIND_WORDS: Readonly<Record<SearchKind, { one: string; many: string }>> = {
  vehicle: { one: 'vehicle', many: 'vehicles' },
  client: { one: 'client', many: 'clients' },
  investment: { one: 'investment', many: 'investments' },
  sponsor: { one: 'sponsor', many: 'sponsors' },
  fund: { one: 'fund', many: 'funds' },
  company: { one: 'company', many: 'companies' },
  contact: { one: 'contact', many: 'contacts' },
  deal: { one: 'deal', many: 'deals' },
  notice: { one: 'capital notice', many: 'capital notices' },
  document: { one: 'document', many: 'documents' },
  note: { one: 'call, meeting or note', many: 'calls, meetings and notes' },
  step: { one: 'next step', many: 'next steps' },
  task: { one: 'task', many: 'tasks' },
  diligence: { one: 'diligence task', many: 'diligence tasks' },
};

/** What a document is found by: only the beginning of its text is searched. */
export const DOCUMENT_FOUND_BY = `by its title, its file name and the first ${DOCUMENT_TEXT_SEARCHED.toLocaleString('en-US')} characters of its text`;

const page = (to: string, id: string): Place => ({ to: `${to}/$id`, params: { id } });
/** The page of a kind of record, for those who may read it, in the builds that have it. */
const recordList = (kind: string, q: string, roles: readonly string[]): Place | null =>
  !previewMode && mayCall(roles, 'GET', '/book/records/{kind}')
    ? { to: '/data/records/$kind', params: { kind }, search: { q } }
    : null;

const foundOn = (foundIn: 'name' | 'text', at: number | null): string =>
  foundIn === 'name' ? '' : at === null ? 'In its text' : `In its text, page ${at}`;
const together = (...parts: (string | null)[]): string =>
  parts.filter((part) => part !== null && part !== '').join(', ');

/** What a note is about and the page that shows it: a deal, a position, or the sponsor it is with. */
function aboutOf({
  about,
  sponsorId,
  sponsorName,
}: Pick<SearchHit<'note'>, 'about' | 'sponsorId' | 'sponsorName'>): Pick<Hit, 'name' | 'place'> {
  if (about === null) return { name: sponsorName, place: page('/sponsors', sponsorId) };
  return {
    name: about.name,
    place:
      about.kind === 'deal'
        ? page('/pipeline', about.id)
        : { to: '/portfolio/$id/activity', params: { id: about.id } },
  };
}

/** The records whose page has the tasks about them, and the part of it they stand on. */
const TASKS_ON: Readonly<Partial<Record<RecordKind, string>>> = {
  'core.investment': '/tasks',
  'core.vehicle': '',
  'core.client': '',
  'core.sponsor': '',
  'deal.opportunity': '',
};
/** Where a task stands: on the page of what it is about, and otherwise among everyone's in My work. */
function taskPlace({ about }: Pick<SearchHit<'task'>, 'about'>): Place {
  const part = about === null ? undefined : TASKS_ON[about.entity];
  const recordPage = about === null || part === undefined ? null : recordPath(about);
  return recordPage === null
    ? { to: '/work', search: { who: 'everyone', kind: 'task' } }
    : { to: `${recordPage}${part}` };
}

function hitsOf(group: SearchGroup, roles: readonly string[]): Hit[] {
  switch (group.kind) {
    case 'vehicle':
      return group.items.map((v) => ({
        id: v.id,
        name: v.name,
        detail: together(labelOf(v.vehicleType), v.vintage === null ? null : String(v.vintage)),
        place: page('/portfolio/vehicles', v.id),
      }));
    case 'client':
      return group.items.map((c) => ({
        id: c.id,
        name: c.name,
        detail: '',
        place: page('/reporting/clients', c.id),
      }));
    case 'investment':
      return group.items.map((i) => ({
        id: i.id,
        name: i.companyName,
        detail: together(i.investmentNumber, i.vehicleName, i.isActive ? null : 'realized'),
        place: page('/portfolio', i.id),
      }));
    case 'sponsor':
      return group.items.map((s) => ({
        id: s.id,
        name: s.name,
        detail: '',
        place: page('/sponsors', s.id),
      }));
    case 'fund':
      return group.items.map((f) => ({
        id: f.id,
        name: f.name,
        detail: f.sponsorName,
        place: page('/sponsors', f.sponsorId),
      }));
    case 'company':
      return group.items.map((c) => ({
        id: c.id,
        name: c.name,
        detail: c.positions === 0 ? 'No position in it' : plural(c.positions, 'position'),
        place:
          c.investmentId !== null
            ? page('/portfolio', c.investmentId)
            : c.positions > 0
              ? { to: '/portfolio', search: { q: c.name, status: 'all' } }
              : recordList('company', c.name, roles),
      }));
    case 'contact':
      return group.items.map((c) => ({
        id: c.id,
        name: c.fullName,
        detail: together(c.title, c.sponsorName),
        place: page('/sponsors', c.sponsorId),
      }));
    case 'deal':
      return group.items.map((d) => ({
        id: d.id,
        name: d.name,
        detail: together(humanizeState(d.stage), d.sponsorName),
        place: page('/pipeline', d.id),
      }));
    case 'notice':
      return group.items.map((n) => ({
        id: n.id,
        name: n.about ?? n.vehicleName,
        detail: together(
          labelOf(n.noticeType),
          `due ${formatDate(n.dueDate)}`,
          n.about === null ? null : n.vehicleName,
          noticeState(n.state).word,
        ),
        place: page('/capital-activity', n.id),
      }));
    case 'document':
      return group.items.map((d) => ({
        id: d.id,
        name: d.title,
        detail: together(d.title === d.fileName ? null : d.fileName, foundOn(d.foundIn, d.page)),
        place: page('/documents', d.id),
      }));
    case 'note':
      return group.items.map((n) => ({
        id: n.id,
        ...aboutOf(n),
        detail: together(`${labelOf(n.type)} of ${formatDate(n.occurredOn)}`, n.writtenBy),
      }));
    case 'step':
      return group.items.map((s) => {
        const { name, place } = aboutOf(s);
        const due = `due ${formatDate(s.dueDate)}`;
        return {
          id: s.id,
          name: s.title,
          detail: together(name, s.owner, s.state === 'open' ? due : humanizeState(s.state)),
          place,
        };
      });
    case 'task':
      return group.items.map((t) => ({
        id: t.id,
        name: t.title,
        detail: together(
          t.about?.name ?? null,
          t.owner,
          t.state !== 'open'
            ? humanizeState(t.state)
            : t.dueDate === null
              ? null
              : `due ${formatDate(t.dueDate)}`,
        ),
        place: taskPlace(t),
      }));
    case 'diligence':
      return group.items.map((t) => ({
        id: t.id,
        name: t.title,
        detail: together(t.dealName, humanizeState(t.status)),
        place: page('/pipeline', t.opportunityId),
      }));
  }
}

/** The list that shows every record of a kind the words find, with the search filled in. */
function listOf(kind: SearchKind, q: string, roles: readonly string[]): Place | null {
  switch (kind) {
    case 'vehicle':
      return { to: '/portfolio/vehicles', search: { q } };
    case 'client':
      return { to: '/reporting/clients', search: { q } };
    case 'investment':
      // The list opens on what is held; the search counts what was sold too.
      return { to: '/portfolio', search: { q, status: 'all' } };
    case 'sponsor':
      return { to: '/sponsors', search: { q } };
    case 'fund':
    case 'company':
    case 'contact':
      return recordList(kind, q, roles);
    case 'deal':
      // The passed ones stand in their own list on the same page, with its own words.
      return { to: '/pipeline', search: { q, passed: q } };
    case 'notice':
      return { to: '/capital-activity', search: { q } };
    case 'document':
      return { to: '/documents', search: { q } };
    case 'note':
    case 'step':
    case 'task':
    case 'diligence':
      return null;
  }
}

/** The results of a search as the box shows them; a kind with nothing found is left out. */
export function hitGroups(
  groups: readonly SearchGroup[],
  q: string,
  roles: readonly string[],
): HitGroup[] {
  return groups
    .filter((group) => group.items.length > 0)
    .map((group) => {
      const { one, many } = KIND_WORDS[group.kind];
      const place = group.total > group.items.length ? listOf(group.kind, q, roles) : null;
      return {
        kind: group.kind,
        heading: group.total === 1 ? one : many,
        hits: hitsOf(group, roles),
        total: group.total,
        all: place === null ? null : { words: `All ${group.total} ${many}`, place },
      };
    });
}
