import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { setCredential } from '../app/session.js';
import { clearActionLogs } from '../lib/workflow.js';
import { BookDesk } from './desk.js';
import type { DeskStep } from './desk.js';
import type { Engine } from './engine.js';
import { createPortalFetch } from './portal-fetch.js';
import { withNewIds } from './replay.js';
import { NotOpenedError, Rescue } from './rescue.js';
import { PrivateServer, SignedOutError } from './server.js';

/** The credential of the person's own seat in the engine; the other is "second-look" (D5). */
export const OWN_SEAT = 'seat';
export const SECOND_LOOK = 'second-look';

export type StartView =
  | { phase: 'starting'; step: DeskStep }
  /** `rescue` is there when it was the saved book that did not open. */
  | { phase: 'failed'; signedOut: boolean; message: string; rescue: Rescue | null }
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
    const server = new PrivateServer(area, this.realFetch);
    try {
      const desk = await BookDesk.open(
        {
          server,
          makeEngine,
          onNewBook: (ids, lost) => {
            if (lost.length > 0) clearActionLogs();
            // What an earlier page read is of the version before, and would show there first.
            queryClient.removeQueries({ type: 'inactive' });
            const { href } = history.location;
            const now = withNewIds(href, ids);
            if (now !== href) {
              // The page goes on at its new address with what it shows until it has read again:
              // drawn from nothing, it would lose what is typed on it.
              for (const { queryKey, state } of queryClient.getQueryCache().getAll()) {
                const key = JSON.stringify(queryKey);
                const next = withNewIds(key, ids);
                if (next !== key)
                  queryClient.setQueryData(JSON.parse(next) as QueryKey, state.data);
              }
              history.replace(now);
            }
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
      const message =
        error instanceof Error && error.message !== ''
          ? error.message
          : 'Something went wrong while the portal was starting.';
      this.show({
        phase: 'failed',
        signedOut: error instanceof SignedOutError,
        message,
        rescue:
          error instanceof NotOpenedError
            ? new Rescue({ server, makeEngine, state: error.state, book: error.book, why: message })
            : null,
      });
    }
  }
}
