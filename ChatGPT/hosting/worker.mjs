import publicSite from '../../apps/site/src/worker/index.ts';
import { createHandler } from './routes.mjs';
import book from '../previews/Finance.html';
import onboarding from '../previews/Onboarding.html';
import fixture from '../lab/secret/portal_fixture.json';
import owner from './owner.json';
import client from './client.txt';
import protocol from './protocol.txt';

export default {
  fetch: createHandler(publicSite.fetch, {
    book,
    onboarding,
    fixture,
    verifier: owner.publicKey,
    client,
    protocol,
  }),
};
