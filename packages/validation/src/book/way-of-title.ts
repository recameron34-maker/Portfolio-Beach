/*
 * What a line over some payments says of them in plain words (decision 0041, D51): "Paid to
 * funds" and "Received from funds" stand over two lists, beside each other or one under the
 * other. Neither is a word for a type, so the whole sheet was asked for one type, which would
 * have made what came back a call. A line is taken as a whole, and only where it says to whom the
 * money went or that it came back: "Money in" is what one team put in and what another got, and
 * "Payments to managers" can be their fees.
 */

/** Words of such a line that say nothing of the way. */
const IDLE: ReadonlySet<string> = new Set(
  (
    'the our all what we was were has have been so far amount amounts money cash capital payment ' +
    'payments wire wires transfer transfers sum sums total totals list of usd eur gbp chf'
  ).split(' '),
);
const YEAR = /^(?:19|20)\d\d$/;
/** What we invest in, and neither who runs it nor who invests with us. */
const IN_WHAT =
  '(?:(?:underlying|portfolio|target) )?(?:funds?|compan(?:y|ies)|deals?|investments?|investees?)';
const PAID = new RegExp(
  `^(?:(?:paid|sent|wired|put|transferred|remitted|advanced)(?: in| out)? )?(?:to|into) ${IN_WHAT}$`,
);
/** Not "by": "Paid by fund" says how a list is parted. */
const BACK = new RegExp(
  `^(?:(?:received|returned|repaid|paid|back|came|got|distributed)(?: back)? )?from ${IN_WHAT}$`,
);
const CAME_BACK = /^(?:(?:came|got|paid|sent|given|received) )?back(?: to us)?$/;

/** The type of the payments under a line, by its key (`termKey`), or null where the line as a whole does not say it. */
export function wayOfTitle(key: string): string | null {
  const words = key.split(' ');
  const [year = words.length] = words.flatMap((word, at) => (YEAR.test(word) ? [at] : []));
  // "Received from funds, 2021 to 2024": what stands behind the first year says when.
  const said = words
    .slice(0, year)
    .filter((word) => !IDLE.has(word))
    .join(' ');
  if (PAID.test(said)) return 'flow_type.contribution';
  return BACK.test(said) || CAME_BACK.test(said) ? 'flow_type.distribution' : null;
}
