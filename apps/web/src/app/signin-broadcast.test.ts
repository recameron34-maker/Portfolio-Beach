import { EventHandler, EventType } from '@azure/msal-browser';
import type { AccountInfo, AuthenticationResult } from '@azure/msal-browser';
import { describe, expect, it } from 'vitest';

/*
 * A limit of Microsoft's library that the page cannot set aside (decision 0034, slice A4, found in
 * the review of A4 to A8). At the version apps/web/package.json pins, MSAL Browser posts its
 * sign-in, sign-out and active-account events on a BroadcastChannel to every page of the same
 * origin, and a sign-in's event carries the account with its ID token; no setting turns it off.
 * This test holds the pinned library to that, so the record's answer (A7 serves the page from an
 * origin of its own, where no other page can listen) stays in force until the library changes.
 * No client is made and no authority is named; every value is made up.
 */

/** The channel the library posts on, as its source names it. */
const CHANNEL = 'msal.broadcast.event';
const ID_TOKEN = 'synthetic-id-token-for-the-broadcast-test';

const READER: AccountInfo = {
  homeAccountId: 'synthetic-reader.home',
  environment: 'login.microsoftonline.com',
  tenantId: '11111111-1111-4111-8111-111111111111',
  username: 'reader@synthetic-team.example',
  localAccountId: 'synthetic-reader',
  name: 'Synthetic Reader',
  idToken: ID_TOKEN,
};

describe("the sign-in library's broadcast to pages of the same origin", () => {
  it('posts a sign-in, the account and its ID token with it, where another page of the origin hears it', async () => {
    expect(typeof BroadcastChannel).toBe('function');
    const listener = new BroadcastChannel(CHANNEL);
    const heard = new Promise<unknown>((resolve) => {
      listener.onmessage = (event: MessageEvent) => resolve(event.data);
    });
    const handler = new EventHandler();
    try {
      const result = { account: READER, idToken: ID_TOKEN } as AuthenticationResult;
      handler.emitEvent(EventType.LOGIN_SUCCESS, 'synthetic-correlation', undefined, result);
      const message = (await heard) as { eventType?: unknown };
      expect(message.eventType).toBe(EventType.LOGIN_SUCCESS);
      expect(JSON.stringify(message)).toContain(ID_TOKEN);
    } finally {
      listener.close();
      // The library keeps its channel open for the page's life; a test closes it.
      (handler as unknown as { broadcastChannel?: BroadcastChannel }).broadcastChannel?.close();
    }
  });
});
