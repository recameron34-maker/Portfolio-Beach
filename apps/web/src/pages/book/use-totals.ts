import { useMemo, useRef, useState } from 'react';
import type { BookFile, BookReading } from '@pb/contracts';
import { ControlTotals } from '@pb/validation';
import { useGiveTotals, whyNotDone } from './api.js';
import { hasTotals, hold, withTotals } from './totals.js';
import type { TotalGiven, TotalsNow, TotalsSaid } from './totals.js';

/* What the pages of a file know of its totals while they are open (decision 0041, D23). */

/** The control totals of a file with each total that was given held against them; null when it has none. */
export function useTotals(
  file: BookReading | BookFile | null,
  given: readonly TotalGiven[],
): TotalsNow | null {
  const control = useMemo(
    () => (file !== null && hasTotals(file) ? new ControlTotals(file) : null),
    [file],
  );
  return useMemo(
    () => (control === null ? null : { control, held: given.map((total) => hold(control, total)) }),
    [control, given],
  );
}

export interface KeptTotals {
  /** What was given, with what was typed a moment ago and is still on its way. */
  given: readonly TotalGiven[];
  give: (said: TotalsSaid) => void;
  /** Why the last that was typed is not kept. */
  failed: string | null;
  /** Once everything typed so far is kept, or could not be. */
  settled: () => Promise<void>;
}

/** The totals kept with a file taken in, for everybody who opens it. */
export function useKeptTotals(file: BookFile): KeptTotals {
  const keep = useGiveTotals(file.id);
  const [sent, setSent] = useState<readonly TotalsSaid[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const last = useRef<Promise<void>>(Promise.resolve());
  const given = useMemo(() => withTotals(file.expected ?? [], sent.flat()), [file.expected, sent]);
  return {
    given,
    give: (said) => {
      setFailed(null);
      setSent((now) => [...now, said]);
      last.current = keep
        .mutateAsync({ totals: said })
        .then(
          () => undefined,
          (error: unknown) => setFailed(whyNotDone(error, 'It was not kept.')),
        )
        .then(() => setSent((now) => now.filter((one) => one !== said)));
    },
    failed,
    settled: () => last.current,
  };
}
