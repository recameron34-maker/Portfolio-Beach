import { isOneVehicle, isOurs, isVehicleLike } from './contents.js';

/*
 * A vehicle that a title has in brackets behind the company: "Demo Ivy Packaging (Sample Beach
 * Co-Invest I), USD" (decision 0041, D51). What stands in brackets says more about a name and is no
 * part of it, so a title is read without it, and whose the rows are went with it without a word.
 */

/** What leads up to the name: "held by Sample Beach Co-Invest I", "via SBCI II". */
const LEADS_UP = /^(?:(?:held|owned|made|bought) )?(?:by|via|through|in|for|of) (?:the )?/i;
/** What is said of another name than whose the rows are: "formerly Sample Beach Co-Invest A". */
const IS_ANOTHER =
  /^(?:formerly|previously|now|also|then|later|excl|incl|ex|without|with|and|not|before|after|see|like|next to|beside|alongside)\b/i;

/** The words in the brackets of a title that can be whose the rows are. */
export const inBrackets = (title: string): string[] =>
  [...title.matchAll(/\(([^()]+)\)/g)].flatMap(([, words = '']) => {
    const said = words.trim();
    return IS_ANOTHER.test(said) ? [] : [said.replace(LEADS_UP, '')];
  });

/** Whether some words in brackets are one vehicle of ours by their form alone. */
export const isVehicleInBrackets = (words: string): boolean =>
  isOurs(words) && isOneVehicle(words) && isVehicleLike(words);
