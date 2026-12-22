import type { QueryClient } from '@tanstack/react-query';
import { setCredential } from '../app/session.js';
import { BookDesk } from './desk.js';
import type { DeskStep } from './desk.js';
import type { Engine } from './engine.js';
import { createPortalFetch } from './portal-fetch.js';
import { withNewIds } from './replay.js';
import { PrivateServer, SignedOutError } from './server.js';

/** The credential of the person's own seat in the engine; the other is "second-look" (D5). */
export const OWN_SEAT = 'seat';
export const SECOND_LOOK = 'second-look';

export type StartView =
  | { phase: 'starting'; step: DeskStep }
  | { phase: 'failed'; signedOut: boolean; message: string }
  | { phase: 'open'; desk: BookDesk };

export interface PortalParts {
  makeEngine: () => Promise<Engine>;
  queryClient: QueryClient;
  /** The router's history: the address in it can name a record that has another id now. */
  history: { location: { href: string }; replace: (href: string) => void };
}

/** Opens the portal of this page: once, and again when the person asks after a failure. */
export class PortalStart {
  private state: StartView = { phase: 'starting', step: { step: 'signing-in' } };
  private readonly listeners = new Set<() => void>();
  private begun = false;
  private readonly realFetch = window.fetch.bind(window);

  constructor(private readonly parts: PortalParts) {}

  get view(): StartView {
    return this.state;
  }
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private show(state: StartView): void {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  /** Safe to call again while it runs: a page that mounts twice starts one portal. */
  begin(): void {
    if (this.begun) return;
    this.begun = true;
    void this.open();
  }
  again(): void {
    this.begun = false;
    this.show({ phase: 'starting', step: { step: 'signing-in' } });
    this.begin();
  }

  private async open(): Promise<void> {
    const { makeEngine, queryClient, history } = this.parts;
    // The page is one step below the private area: /secret/team/app/.
    const area = new URL('../', window.location.href).pathname;
    // The API is in this tab: without a connection it answers all the same, and a change that
    // waited for one would be lost with the tab, uncounted.
    const { queries, mutations } = queryClient.getDefaultOptions();
    queryClient.setDefaultOptions({
      queries: { ...queries, networkMode: 'always' },
      mutations: { ...mutations, networkMode: 'always' },
    });
    // Used later, loaded now: by then the sign-in may have ended, and the private area gives its
    // files to nobody else. One that does not come is asked for again when it is used.
    void Promise.all([import('./leave.js'), import('./TeamPage.js')]).catch(() => undefined);
    try {
      const desk = await BookDesk.open(
        {
          server: new PrivateServer(area, this.realFetch),
          makeEngine,
          onNewBook: (ids) => {
            const { href } = history.location;
            const now = withNewIds(href, ids);
            if (now !== href) history.replace(now);
            // What an earlier page read is of the version before, and would show there first.
            queryClient.removeQueries({ type: 'inactive' });
            return queryClient.invalidateQueries();
          },
        },
        (step) => {
          this.show({ phase: 'starting', step });
        },
      );
      setCredential(OWN_SEAT);
      window.fetch = createPortalFetch(desk, this.realFetch);
      this.show({ phase: 'open', desk });
    } catch (error) {
      this.show({
        phase: 'failed',
        signedOut: error instanceof SignedOutError,
        message:
          error instanceof Error && error.message !== ''
            ? error.message
            : 'Something went wrong while the portal was starting.',
      });
    }
  }
}
