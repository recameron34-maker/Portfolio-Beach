import { INVESTORS_LINK, LOGOS_LINK, PRIVATE_LINKS } from '../private/nav.js';
import { privateMode } from './env.js';
import {
  ADMIN_TABS,
  ANALYTICS_TABS,
  BOOK_LINKS,
  CAPITAL_TABS,
  DATA_LINKS,
  DEAL_TABS,
  DOCUMENTS_TABS,
  NAV_GROUPS,
  PIPELINE_TABS,
  PORTFOLIO_TABS,
  PREFERENCES_LINK,
  REPORTING_TABS,
  VALUATION_TABS,
} from './nav.js';

/*
 * What the browser's tab says of each page (docs/06 section 2). The words are the menu's; the page
 * of a record says what kind of record it is and never its name. A browser keeps the titles in its
 * history, and may copy that to every device its owner is signed in to, where a company or a
 * client has no business. The addresses hold ids and no names either.
 */

const APP = 'Portfolio Beach';

type Named = readonly [path: string, name: string];

const links = (list: readonly { to: string; label: string }[]): Named[] =>
  list.map(({ to, label }) => [to, label]);

/** The tabs of an area. The first one is the area's own page and goes by its name. */
const tabs = (
  area: string,
  list: readonly { to: string; label: string; exact?: boolean }[],
): Named[] =>
  list.filter(({ exact }) => exact !== true).map(({ to, label }) => [to, `${label} · ${area}`]);

/** By the address as the router writes it, `/portfolio/$id/performance`. */
const NAMES: ReadonlyMap<string, string> = new Map<string, string>([
  ...links(NAV_GROUPS),
  ...links([PREFERENCES_LINK]),
  ...tabs('Portfolio', PORTFOLIO_TABS),
  ...tabs('Pipeline', PIPELINE_TABS),
  ...tabs('Documents', DOCUMENTS_TABS),
  ...tabs('Valuations', VALUATION_TABS),
  ...tabs('Capital activity', CAPITAL_TABS),
  ...tabs('Reporting', REPORTING_TABS),
  ...tabs('Analytics', ANALYTICS_TABS),
  ...tabs('Admin', ADMIN_TABS),
  // After the tabs of Admin, which lists some of them too: their names say enough alone.
  ...links(BOOK_LINKS),
  ...links(DATA_LINKS),
  ...(privateMode ? links([...PRIVATE_LINKS, INVESTORS_LINK, LOGOS_LINK]) : []),
  ...DEAL_TABS.map(({ path, label }): Named => [
    `/portfolio/$id${path}`,
    path === '' ? 'Investment' : `${label} · Investment`,
  ]),
  ['/portfolio/vehicles/$id', 'Vehicle'],
  ['/pipeline/new', 'New opportunity'],
  ['/pipeline/$id', 'Opportunity'],
  ['/pipeline/$id/closing', 'Closing · Opportunity'],
  ['/sponsors/$id', 'Sponsor'],
  ['/documents/$id', 'Document'],
  ['/documents/extraction/$id', 'Extraction'],
  ['/valuations/$id', 'Valuation'],
  ['/capital-activity/$id', 'Notice'],
  ['/capital-activity/wires/$id', 'Wire instruction'],
  ['/reporting/issues/$id', 'Issued weekly report'],
  ['/reporting/packages/$id', 'Client package'],
  ['/reporting/clients/$id', 'Client'],
  ['/data/add/$key', 'What was read'],
  ['/data/files/$id', 'File taken in'],
  ['/data/records/$kind', 'Records'],
  ['/data/doubles', 'Entered twice'],
  ['/data/doubles/$kind/$stays/$leaves', 'Two records'],
  ['/data/intake/$id', 'Intake file'],
  ['/data/weekly/$id', 'Weekly values file'],
  ['/data/lookthrough/$id', 'Look-through run'],
  ['/data/exceptions/$id', 'Exception'],
  ['/sign-in', 'Sign in'],
  ['/$', 'No page here'],
]);

/** What a page is called, by the address the router has for it; undefined where it has no name. */
export const pageName = (path: string): string | undefined =>
  // The first tab of a page that has tabs stands at the page's own address with a slash behind it.
  NAMES.get(path === '/' ? path : path.replace(/\/$/, ''));

/** What the browser's tab says while a page is open, ended as the pages of the website end theirs. */
export function tabTitle(path: string | undefined): string {
  const name = path === undefined ? undefined : pageName(path);
  return name === undefined ? APP : `${name} | ${APP}`;
}
