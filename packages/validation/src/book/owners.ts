import { isCompanyLike, isFundLike, isNumbered, isVehicleLike } from './contents.js';
import type { Contents } from './contents.js';
import type { Heading } from './headings.js';

/*
 * Who an "Owner" is (decision 0041, D51). On a schedule it can be the vehicle that holds the
 * investment. On most lists of a team it is the colleague who looks after the row, and on a list
 * of targets whoever owns the company today, so "DA", "Sample Hollis" and "Founder" became
 * vehicles of ours. A vehicle shows in its name: a fund, a co-investment, an account, a company,
 * or the number of one in a row of them. Where none of the names has that, none is a vehicle.
 */

export const NO_VEHICLES = 'none of the names under it is that of a vehicle';

/** "SBCI II" and "FOF3" are short for a vehicle, "DA" and "MJT" for a colleague. */
const SHORT_FOR_ONE = /\d|^(?:\p{Lu}{4,}|SMA|SPV|CV|FOF|LP)$/u;
const isOfAVehicle = (name: string): boolean =>
  [isVehicleLike, isFundLike, isCompanyLike, isNumbered].some((is) => is(name)) ||
  SHORT_FOR_ONE.test(name.trim());

/** Whether a column is headed "Owner" and names no vehicle. */
export const ownsNothing = ({ core }: Heading, { texts }: Contents): boolean =>
  core === 'owner' && texts.size > 0 && ![...texts].some(isOfAVehicle);
