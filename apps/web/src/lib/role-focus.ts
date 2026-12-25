import { z } from 'zod';
import focusJson from '../../../../config/role_focus.json';
import { previewMode, privateMode } from '../app/env.js';
import {
  ADMIN_TABS,
  ANALYTICS_TABS,
  BOOK_LINKS,
  CAPITAL_TABS,
  DATA_LINKS,
  DOCUMENTS_TABS,
  NAV_GROUPS,
  NOT_IN_PRIVATE,
  PIPELINE_TABS,
  PORTFOLIO_TABS,
  REPORTING_TABS,
  VALUATION_TABS,
} from '../app/nav.js';
import type { Role } from './roles.js';

/**
 * What each role sees first (config/role_focus.json): the order of the main navigation, the order
 * of the tabs inside an area and the work the home page lists. It orders; it never grants or
 * hides access, which stays with the API. A link the configuration leaves out keeps its usual
 * place after the listed ones, so a new page appears for every role without a change here.
 */
export const HOME_SECTIONS = [
  'work',
  'tiles',
  'attention',
  'capital',
  'charts',
  'dataHealth',
] as const;
export type HomeSection = (typeof HOME_SECTIONS)[number];

const workLink = z.object({ to: z.string(), label: z.string(), what: z.string() }).strict();
const roleFocus = z
  .object({
    area: z.string().min(1),
    does: z.string().min(1),
    nav: z.array(z.string()),
    tabs: z.record(z.string(), z.array(z.string())),
    landing: z.record(z.string(), z.string()),
    home: z.array(z.enum(HOME_SECTIONS)).min(1),
    work: z.array(workLink).min(1),
  })
  .strict();
const focusConfig = z
  .object({
    version: z.literal(1),
    about: z.string(),
    precedence: z.array(z.string()),
    everyDesk: z.object({ holds: z.array(z.string()).min(2), focus: roleFocus }).strict(),
    roles: z.record(z.string(), roleFocus),
  })
  .strict();

export type WorkLink = z.infer<typeof workLink>;
export type RoleFocus = z.infer<typeof roleFocus> & {
  /** The role the focus is that of, or `everyDesk` for a person who does the work of them all. */
  role: Role | 'everyDesk';
};

/** The configuration as written; a file that does not fit the shape stops the app at start. */
export const ROLE_FOCUS = focusConfig.parse(focusJson);

/**
 * Whether a build leads to a page: the demo has no files or records of a team's own, and the
 * private portal has none of the pages that need a system it is not connected to.
 */
const inThisBuild = ({ to }: { to: string }): boolean =>
  previewMode
    ? !BOOK_LINKS.some((link) => link.to === to)
    : !(privateMode && NOT_IN_PRIVATE.has(to));
const DATA_GROUP = [...BOOK_LINKS, ...DATA_LINKS].filter(inThisBuild);

/**
 * The focus of a user: that of the first role in the configured precedence that the user holds,
 * or the whole portfolio's for a person who holds the roles of every desk. A user with no
 * configured role (the service account) has none and sees the usual order.
 */
export function focusOf(roles: readonly string[] | undefined): RoleFocus | null {
  if (roles === undefined) return null;
  const { everyDesk, precedence } = ROLE_FOCUS;
  const role = everyDesk.holds.every((r) => roles.includes(r))
    ? 'everyDesk'
    : precedence.find((r) => roles.includes(r));
  const focus =
    role === 'everyDesk'
      ? everyDesk.focus
      : role === undefined
        ? undefined
        : ROLE_FOCUS.roles[role];
  return focus === undefined
    ? null
    : { ...focus, work: focus.work.filter(inThisBuild), role: role as RoleFocus['role'] };
}

/** The listed items first, in the listed order, then every other item in its usual order. */
export function orderByFocus<T extends { to: string }>(
  items: readonly T[],
  first: readonly string[],
): T[] {
  const listed = first
    .map((to) => items.find((item) => item.to === to))
    .filter((item): item is T => item !== undefined);
  return [...listed, ...items.filter((item) => !listed.includes(item))];
}

export interface NavLink {
  /** The link's own path: its key and the name its icon is filed under. */
  to: string;
  label: string;
  /** Where the link goes for this role when that is another page of the same area. */
  href: string;
}

export interface RoleNav {
  /** The name over the first group: the role's area, or null when there is no focus. */
  area: string | null;
  /** Home, My work and Team schedule, then the areas this role works in, in its order. */
  focus: NavLink[];
  /** Every other area, in the usual order. */
  more: NavLink[];
  /** The Data links that are not part of the role's own group. */
  data: NavLink[];
  /** What is opened now and then, behind one line: the private portal alone has it so. */
  seldom: NavLink[];
}

/**
 * What comes first for every role, before the areas it works in: Home, what waits for the person,
 * and the schedule of the team.
 */
const FIRST: ReadonlySet<string> = new Set(['/', '/work', '/schedule']);

/**
 * What the private portal has behind one line of its menu (decision 0041, D52): pages about the
 * record itself and settings. With them in sight its menu was taller than a screen, and the line
 * that leads to the versions and the team stood below its edge.
 */
const SELDOM: ReadonlySet<string> = new Set([
  '/data/health',
  '/data/dictionary',
  '/data/taxonomy',
  '/data/exceptions',
  '/assistants',
  '/admin/flags',
]);

/** The page an area opens on: its own, or the first of its tabs that this build has. */
const openOn = (area: string): string =>
  inThisBuild({ to: area }) ? area : (TAB_ROWS[area]?.find((tab) => inThisBuild(tab))?.to ?? area);

/** The main navigation for a role: its own areas first, under its name, and nothing left out. */
export function navFor(focus: RoleFocus | null): RoleNav {
  const link = (item: { to: string; label: string }): NavLink => ({
    to: item.to,
    label: item.label,
    href: focus?.landing[item.to] ?? openOn(item.to),
  });
  if (privateMode) {
    const inSight = (item: { to: string }): boolean => !SELDOM.has(item.to);
    const areas = orderByFocus(NAV_GROUPS, [...FIRST, ...(focus?.nav ?? [])]);
    return {
      area: null,
      focus: areas.filter(inSight).map(link),
      more: [],
      data: DATA_GROUP.filter(inSight).map(link),
      seldom: [...DATA_GROUP, ...NAV_GROUPS].filter((item) => !inSight(item)).map(link),
    };
  }
  if (focus === null)
    return {
      area: null,
      focus: NAV_GROUPS.map(link),
      more: [],
      data: DATA_GROUP.map(link),
      seldom: [],
    };
  const every = [...NAV_GROUPS, ...DATA_GROUP];
  const own = focus.nav
    .map((to) => every.find((item) => item.to === to))
    .filter((item): item is { to: string; label: string } => item !== undefined);
  const first = NAV_GROUPS.filter((item) => FIRST.has(item.to));
  const rest = (items: readonly { to: string; label: string }[]): NavLink[] =>
    items.filter((item) => !FIRST.has(item.to) && !own.includes(item)).map(link);
  return {
    area: focus.area,
    focus: [...first, ...own].map(link),
    more: rest(NAV_GROUPS),
    data: rest(DATA_GROUP),
    seldom: [],
  };
}

/**
 * The tabs of an area that this build has, in the role's order. A configured order applies to the
 * tab row that holds every path it lists; a row with no configured order, and any tab the order
 * leaves out, keeps the usual order.
 */
export function tabsFor<T extends { to: string }>(
  items: readonly T[],
  focus: RoleFocus | null,
): T[] {
  const order = Object.values(focus?.tabs ?? {}).find(
    (list) => list.length > 0 && list.every((to) => items.some((item) => item.to === to)),
  );
  return orderByFocus(items.filter(inThisBuild), order ?? []);
}

/** Every path a tab row or the main navigation links to: what the configuration may name. */
export const KNOWN_PATHS: ReadonlySet<string> = new Set(
  [
    ...NAV_GROUPS,
    ...BOOK_LINKS,
    ...DATA_LINKS,
    ...ADMIN_TABS,
    ...ANALYTICS_TABS,
    ...CAPITAL_TABS,
    ...DOCUMENTS_TABS,
    ...PIPELINE_TABS,
    ...PORTFOLIO_TABS,
    ...REPORTING_TABS,
    ...VALUATION_TABS,
  ].map((item) => item.to),
);

/** The tab rows the configuration may reorder, by the area's own path. */
export const TAB_ROWS: Readonly<Record<string, readonly { to: string }[]>> = {
  '/admin/flags': ADMIN_TABS,
  '/analytics': ANALYTICS_TABS,
  '/capital-activity': CAPITAL_TABS,
  '/documents': DOCUMENTS_TABS,
  '/pipeline': PIPELINE_TABS,
  '/portfolio': PORTFOLIO_TABS,
  '/reporting': REPORTING_TABS,
  '/valuations': VALUATION_TABS,
};

/** The usual order of the page, for a user with no configured role. */
export const DEFAULT_HOME: readonly HomeSection[] = [
  'tiles',
  'attention',
  'capital',
  'charts',
  'dataHealth',
  'work',
];

/** The sections that take half the width; two that follow each other share a row. */
const HALF_WIDTH: ReadonlySet<HomeSection> = new Set(['attention', 'capital', 'dataHealth']);

/** Groups the sections into rows: a full-width one alone, half-width ones in pairs. */
export function homeRows(order: readonly HomeSection[]): HomeSection[][] {
  const rows: HomeSection[][] = [];
  for (const section of order) {
    const last = rows[rows.length - 1];
    const first = last?.[0];
    if (
      HALF_WIDTH.has(section) &&
      last !== undefined &&
      first !== undefined &&
      last.length === 1 &&
      HALF_WIDTH.has(first)
    )
      last.push(section);
    else rows.push([section]);
  }
  return rows;
}
