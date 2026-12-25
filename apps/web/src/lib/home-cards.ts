import { keptChoice } from '../app/kept-choice.js';

/**
 * The cards Home can show (decision 0046), each with its name and what stands on it. A role has
 * its own few of them in an order (config/role_focus.json); under Preferences a person chooses
 * others and puts them in theirs. Two cards of half the width that follow each other share a row.
 */
const CARDS = [
  {
    key: 'work',
    name: 'Your work',
    about: 'A link to each page your role works on',
    half: false,
  },
  {
    key: 'tiles',
    name: 'Key figures',
    about: 'Positions, invested capital, NAV and returns of the whole portfolio',
    half: false,
  },
  { key: 'attention', name: 'Attention', about: 'Positions with a flag', half: true },
  {
    key: 'capital',
    name: 'Capital activity',
    about: 'Calls and distributions still to be paid or received',
    half: true,
  },
  { key: 'exposure', name: 'Exposure by vehicle', about: 'NAV of each vehicle', half: true },
  { key: 'trend', name: 'NAV by quarter', about: 'The NAV at each quarter end', half: true },
  { key: 'dataHealth', name: 'Data health', about: 'Checks of the record', half: true },
  { key: 'waiting', name: 'Waiting for you', about: 'What My work lists first', half: true },
  { key: 'coming', name: 'Coming up', about: 'What the team schedule has next', half: true },
  {
    key: 'deals',
    name: 'Deals in progress',
    about: 'The deals that are due first, with their stage',
    half: true,
  },
  { key: 'sectors', name: 'Exposure by sector', about: 'NAV of each sector', half: true },
  { key: 'sponsors', name: 'Exposure by sponsor', about: 'NAV with each manager', half: true },
] as const;

export type HomeSection = (typeof CARDS)[number]['key'];
export interface HomeCard {
  key: HomeSection;
  name: string;
  about: string;
  half: boolean;
}
export const HOME_CARDS: readonly HomeCard[] = CARDS;
export const HOME_SECTIONS = CARDS.map(({ key }) => key) as [HomeSection, ...HomeSection[]];

const cardOf = (key: string): HomeCard | undefined => HOME_CARDS.find((card) => card.key === key);

/** Groups the cards into rows: a full-width one alone, half-width ones in pairs. */
export function homeRows(order: readonly HomeSection[]): HomeSection[][] {
  const rows: HomeSection[][] = [];
  let open: HomeSection[] | null = null;
  for (const key of order) {
    const half = cardOf(key)?.half === true;
    if (half && open !== null) {
      open.push(key);
      open = null;
      continue;
    }
    const row = [key];
    rows.push(row);
    open = half ? row : null;
  }
  return rows;
}

/** Home as a person arranged it: the cards they see, in their order. `null` leaves it to their role. */
export const homeChoice = keptChoice<readonly HomeSection[] | null>({
  key: 'pb-home',
  standard: null,
  // A card that is no longer there drops out; one that came since waits under Preferences. Kept
  // empty, every card was hidden; words that name no card at all are nobody's arrangement.
  read: (kept) => {
    const cards = new Set(kept.split(' ').flatMap((key) => cardOf(key)?.key ?? []));
    return kept !== '' && cards.size === 0 ? null : [...cards];
  },
  write: (cards) => (cards === null ? 'as the role has it' : cards.join(' ')),
});

/** The cards with one more at the end, or without it. */
export const withCard = (
  cards: readonly HomeSection[],
  key: HomeSection,
  shown: boolean,
): HomeSection[] => [...cards.filter((card) => card !== key), ...(shown ? [key] : [])];

/** The cards with one a place further up (-1) or down (1); as they are at either end. */
export function moveCard(
  cards: readonly HomeSection[],
  key: HomeSection,
  by: -1 | 1,
): HomeSection[] {
  const from = cards.indexOf(key);
  const to = from + by;
  const rest = cards.filter((card) => card !== key);
  if (from < 0 || to < 0 || to > rest.length) return [...cards];
  return [...rest.slice(0, to), key, ...rest.slice(to)];
}
