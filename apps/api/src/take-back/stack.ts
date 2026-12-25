/*
 * What a value goes back to when the file that gave it is taken back (decision 0041 D39). A record
 * may have been changed by several files and people, and an earlier one of them may be taken back
 * after a later one: so what lies under each change is worked out from its whole history, and never
 * from the value just before it.
 */

/** One change of one column, with the texts of its JSON before and after, so a figure stays exact. */
export interface Step {
  /** When its transaction began, in microseconds: everything one approval wrote has one time. */
  at: number;
  before: string;
  /** Null for one a correction put back in a table that keeps no values of it: what lay under. */
  after: string | null;
}

/** A correction that was carried out: when, and the times of the file it took back. */
export interface TakenBack {
  at: number;
  of: ReadonlySet<number>;
  /** Whether the record stayed in it, for something rested on what the file had given it. */
  stayed?: boolean;
}

/** A correction that was carried out, with the records on file that stayed as its file had left them. */
export interface Correction extends TakenBack {
  kept: ReadonlySet<string>;
}
/** The corrections as they were for one record. */
export const ofRecord = (corrections: readonly Correction[], id: string): TakenBack[] =>
  corrections.map(({ at, of, kept }) => ({ at, of, stayed: kept.has(id) }));

export type GoesBack =
  /** It is as it was without the file already. */
  | { what: 'nothing' }
  /** Something later gave it another value, which stays: what the file gave it was so until then. */
  | { what: 'keeps'; since: number; gave: string; until: number }
  | { what: 'back'; from: string; to: string };

interface Layer {
  /** Null for what was there before the first change. */
  at: number | null;
  value: string;
}

/** Several writes of one transaction are one change, and none when it ends where it began. */
function oneForEachTime(steps: readonly Step[]): Step[] {
  const out: Step[] = [];
  for (const step of steps) {
    const last = out.at(-1);
    if (last?.at === step.at) out[out.length - 1] = { ...last, after: step.after };
    else out.push(step);
  }
  return out;
}

/** The values that lie on each other, the one in force last: what was taken back lies there no more. */
function layersOf(steps: readonly Step[], corrections: readonly TakenBack[]): Layer[] {
  const changes = new Map(oneForEachTime(steps).map((step) => [step.at, step]));
  const takenBack = new Map(corrections.map((correction) => [correction.at, correction]));
  let layers: Layer[] = [{ at: null, value: steps[0]?.before ?? 'null' }];
  const times = [...new Set([...changes.keys(), ...takenBack.keys()])].sort((a, b) => a - b);
  for (const at of times) {
    const change = changes.get(at);
    const correction = takenBack.get(at);
    if (correction === undefined) {
      if (change !== undefined && change.after !== null && change.after !== change.before)
        layers.push({ at, value: change.after });
      continue;
    }
    // What the file gave a record that stayed lies where it did, also under a later value.
    if (correction.stayed === true && change === undefined) continue;
    const { of } = correction;
    const inForce = layers.at(-1);
    const without = layers.filter((layer) => layer.at === null || !of.has(layer.at));
    // A value that stood through the correction is still the file's when something rested on it:
    // then what lies under it is another value. One that lies under it too went with the file.
    const stays =
      change === undefined && inForce !== undefined && inForce.value !== without.at(-1)?.value;
    layers = stays && !without.includes(inForce) ? [...without, inForce] : without;
    const put = change?.after ?? null;
    if (put !== null && put !== layers.at(-1)?.value) layers.push({ at, value: put });
  }
  return layers;
}

/** When the value a column has today was given to it, or null when it is the first one again. */
export const standsSince = (
  steps: readonly Step[],
  corrections: readonly TakenBack[],
): number | null => layersOf(steps, corrections).at(-1)?.at ?? null;

/** What the value of a column goes back to when everything written at `mine` is taken back. */
export function goesBackTo(
  steps: readonly Step[],
  mine: ReadonlySet<number>,
  corrections: readonly TakenBack[],
): GoesBack {
  const layers = layersOf(steps, corrections);
  const inForce = layers.at(-1);
  if (inForce === undefined || !layers.some(({ at }) => at !== null && mine.has(at)))
    return { what: 'nothing' };
  if (inForce.at !== null && !mine.has(inForce.at)) {
    const last = layers.findLastIndex(({ at }) => at !== null && mine.has(at));
    const { value: gave } = layers[last] ?? inForce;
    const until = layers[last + 1]?.at ?? inForce.at;
    return { what: 'keeps', since: inForce.at, gave, until };
  }
  const under = layers.filter(({ at }) => at === null || !mine.has(at)).at(-1);
  return under === undefined || under.value === inForce.value
    ? { what: 'nothing' }
    : { what: 'back', from: inForce.value, to: under.value };
}
