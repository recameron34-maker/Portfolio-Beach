import { isNumbered, isOurs } from './contents.js';
import { countryOf } from './countries.js';

/*
 * Several names in one cell (decision 0041, D51). A summary by sector lists the companies of each:
 * "Sample Quartz Robotics, Trial Amber Logistics". Taken for one name it made a company of them
 * all, with the cost of them all. A comma stands inside names as well: "Sample Beach Co-Invest II,
 * L.P.", "Example Fund II, Series B", "Demo Foods, North America". So each part has to be a name
 * by itself, of two words at least that are written as names are.
 */

const AND = /\s(?:and|&)\s/i;
const BETWEEN = /\s*[,;\n\u2022]\s*/;
/** What stands behind a comma and is a part of the name before it. */
const LEGAL_FORM =
  /^(?:inc|incorporated|corp|corporation|co|company|llc|llp|lp|l\.? ?p|ltd|limited|plc|gmbh|ag|se|s\.? ?a|s\.? ?a ?r\.? ?l|scsp|slp|n\.? ?v|b\.? ?v|pte|pty)\.?(?: (?:ltd|limited))?\.?$/i;
/** A part of a fund or of a company, where it is, or what somebody is: none is a name by itself. */
const OF_THE_NAME =
  /^(?:series|class|tranche|compartment|sub-?fund|feeder|parallel|sleeve|onshore|offshore|unit|units|formerly|fka|f\/k\/a|dba|aka|via|through|managed|advised|represented|care of|c\/o|attn|the|and|or|new|old|as|at|in|of|on|by|for|to|from|with|incl|including|excl|excluding|chief|managing|senior|vice|general|head|partner|director|manager|controller|counsel|project)\b/i;
const A_PLACE =
  /\b(?:americas?|europe|asia|pacific|africa|east|west|north|south|emea|apac|region|division|operations|branch|office|international|worldwide|global)$/i;
/** Every word begins as a name does, but for the small ones between them: "Bank of Example". */
const AS_A_NAME = /^\p{Lu}\S*(?:\s+(?:\p{Lu}|\d|&|of\b|and\b|the\b|de\b|von\b|van\b)\S*)+$/u;

/** Whether a part of a cell is a name by itself. */
const isOneName = (part: string): boolean =>
  AS_A_NAME.test(part) &&
  !OF_THE_NAME.test(part) &&
  !A_PLACE.test(part) &&
  countryOf(part) === null;

/** What stands between two vehicles that are written on one line without a comma. */
const JOINS = /\s*[/+]\s*|\s+(?:and|&)\s+/;
const JUST_A_NUMBER = /^(?:[IVX]{1,5}|\d{1,2})$/;
/**
 * "Sample Beach Co-Invest II and Sample Beach CV I", "Sample Beach Co-Invest II/III": each part has
 * a number of its own. "Demo Primaries & Co-Invest Fund II" is one vehicle.
 */
function areSeveralOfOurs(text: string): boolean {
  const [first = '', ...rest] = text.split(JOINS).map((part) => part.trim());
  const isOne = (name: string): boolean => isNumbered(name) && isOurs(name);
  return rest.length > 0 && isOne(first) && rest.every((x) => JUST_A_NUMBER.test(x) || isOne(x));
}

/** Whether a cell lists several names. */
export function isSeveralNames(text: string): boolean {
  if (areSeveralOfOurs(text)) return true;
  if (!BETWEEN.test(text)) return false;
  const parts = text
    .split(BETWEEN)
    .map((part) => part.replace(/^and /i, '').trim())
    .filter((part) => part !== '' && !LEGAL_FORM.test(part));
  // "Mock Health, Wellness and Care Group" is one name with a list inside it.
  const last = parts.at(-1)?.split(AND) ?? [];
  if (last.length > 1 && !last.every((part) => AS_A_NAME.test(part))) return false;
  return parts.length > 1 && parts.every(isOneName);
}
