import { createContext } from 'react';

export type LogoKind = 'sponsor' | 'company';
export interface LogoPicture {
  src: string;
  /** A light logo, made to stand on a dark ground. */
  isForDark: boolean;
}
/** The logos a portal has, by the names on its records. */
export interface RecordLogos {
  /** Whether there is any logo: a list keeps no place for them before. */
  hasAny: boolean;
  subscribe: (listen: () => void) => () => void;
  /** The picture for a name when it is here; the same object for as long as it is the same picture. */
  picture: (kind: LogoKind, name: string) => LogoPicture | null;
  /** A page shows this name: its picture is fetched, if there is one. */
  want: (kind: LogoKind, name: string) => void;
  /** Opens the way to add the logo of a name, or to change it; not there for who may not. */
  change?: (kind: LogoKind, name: string) => void;
}

/** Null where a portal has no place for logos: the demo, and the full app. */
export const LogoContext = createContext<RecordLogos | null>(null);
