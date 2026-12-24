import type { BookKind } from '@pb/contracts';
import { namedAt } from './columns.js';
import type { TableColumn } from './table.js';

/*
 * The firms that run our vehicles (decision 0041, D51). Our list of legal entities has the general
 * partner and the management company beside the funds, and each was offered as a vehicle, with its
 * type to choose from the types of funds. Neither invests for a client, so neither is a vehicle of
 * the book. What the list calls it says so, and where it does not, the end of its name does.
 */

const NUMBER_OR_FORM =
  /[\s,](?:llc|l\.?l\.?c\.?|ltd\.?|limited|inc\.?|corp\.?|corporation|l\.?p\.?|llp|gmbh|s\.? ?[a\u00e0]\.? ?r\.? ?l\.?|sarl|plc|(?:i{1,3}|iv|v|vi{0,3}|ix|x|\d{1,2}))$/i;
/** What a type calls a firm that runs vehicles. */
const RUNS_THEM =
  /^(?:our |the |fund )?(?:general partners?|gps?|management (?:compan(?:y|ies)|firm)|manco|(?:investment |fund )?(?:managers?|advis[eo]rs?)|aifm|(?:carry|carried interest|promote) (?:vehicle|partnership|entity)|carry|special limited partner|service company|employer)(?: (?:entity|compan(?:y|ies)|llc|vehicle))?$/i;
/** The end of a name that says it of itself: "Sample Beach GP, LLC", "Sample Beach GP III". */
const CALLED_SO =
  /\s(?:gp|general partner|manco|management company|carry|carried interest|carry partners)$/i;

function withoutEnds(name: string): string {
  let rest = name.trim();
  for (let i = 0; i < 3; i += 1)
    rest = rest.replace(NUMBER_OR_FORM, '').trim().replace(/,$/, '').trim();
  return rest;
}

const quoted = (text: string): string => `"${text.trim()}"`;

/** Why a line of a list of vehicles is a firm that runs them, by its type or by its name; null for a vehicle. */
export function runsVehicles(
  kind: BookKind,
  name: string,
  type: { text: string; column: TableColumn } | null,
): string | null {
  if (kind !== 'vehicle' || name.trim() === '') return null;
  const so = 'It runs our vehicles and is none that invests.';
  if (type !== null && RUNS_THEM.test(type.text.trim()))
    return `${quoted(name)} is ${quoted(type.text)}, by ${namedAt(type.column)}. ${so}`;
  // A type that says something else is believed before the name.
  if (type !== null && type.text.trim() !== '') return null;
  return CALLED_SO.test(withoutEnds(name))
    ? `${quoted(name)} is a general partner or a management company by its name. ${so}`
    : null;
}
