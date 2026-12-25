/**
 * Something a person chooses about how the portal looks to them (decisions 0045 and 0046). It is
 * kept in this browser and nowhere else: it says nothing about the book, a reader may not save
 * there, and a colleague at the next desk may like it another way.
 */
export interface KeptChoice<T> {
  /** Before the first page is drawn: what was chosen here last time. */
  start: () => void;
  get: () => T;
  isStandard: () => boolean;
  set: (value: T) => void;
  /** Back to the standard, which from then on is whatever the portal says it is. */
  forget: () => void;
  /** Tells whoever draws by it, until the returned function is called. */
  on: (heard: () => void) => () => void;
}

export function keptChoice<T>({
  key,
  standard,
  read,
  write = String,
  show = () => undefined,
}: {
  /** The name it is kept under. */
  key: string;
  standard: T;
  /** What was kept, as one of the choices there are; `null` for anything else. */
  read: (kept: string) => T | null;
  write?: (value: T) => string;
  /** Puts it on the page. */
  show?: (value: T) => void;
}): KeptChoice<T> {
  const listeners = new Set<() => void>();
  let chosen = standard;
  const change = (value: T): void => {
    chosen = value;
    show(value);
    for (const heard of listeners) heard();
  };
  const kept = (): string | null => {
    try {
      return window.localStorage.getItem(key);
    } catch {
      // A browser that keeps nothing starts at the standard.
      return null;
    }
  };
  // What another window of the portal changes, this one shows too.
  const followOthers = (event: StorageEvent): void => {
    if (event.key !== key && event.key !== null) return;
    const words = kept();
    change((words === null ? null : read(words)) ?? standard);
  };
  return {
    start: () => {
      const words = kept();
      chosen = (words === null ? null : read(words)) ?? standard;
      show(chosen);
      window.removeEventListener('storage', followOthers);
      window.addEventListener('storage', followOthers);
    },
    get: () => chosen,
    isStandard: () => chosen === standard,
    set: (value) => {
      if (write(value) === write(chosen)) return;
      change(value);
      try {
        window.localStorage.setItem(key, write(value));
      } catch {
        // It holds until the page is closed.
      }
    },
    forget: () => {
      change(standard);
      try {
        window.localStorage.removeItem(key);
      } catch {
        // Nothing was kept.
      }
    },
    on: (heard) => {
      listeners.add(heard);
      return () => listeners.delete(heard);
    },
  };
}

/** One of a list of choices by its key, or `null`. */
export const oneOf =
  <T extends string>(choices: readonly { key: T }[]) =>
  (kept: string): T | null =>
    choices.find(({ key }) => key === kept)?.key ?? null;
