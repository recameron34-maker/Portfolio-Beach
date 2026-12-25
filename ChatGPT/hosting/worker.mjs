import peOwner from './team/owner.json';
import publicSite from '../../apps/site/src/worker/index.ts';
import { createHandler } from './routes.mjs';
import book from '../previews/Finance.html';
import onboarding from '../previews/Onboarding.html';
import fixture from '../lab/secret/portal_fixture.json';
import owner from './owner.json';
export { TeamBook } from './team/store.mjs';
import workbookScript from './team/workbook.txt';
import teamScript from './team/app.txt';
import peApp from './pe-app.txt';
import peStyles from './pe-app-styles.txt';
import teamStyles from './team/styles.txt';
import portfolio from './portfolio.txt';
import portfolioStyles from './portfolio-styles.txt';
import client from './client.txt';
import protocol from './protocol.txt';

import close from './close.json';
import workspaceScript from './workspace.txt';
import workflow from './workflow.txt';
import finance from './finance.txt';
import outlook from './outlook.txt';
import financeStyles from './finance-styles.txt';
import portals from './portals.txt';
import portalStyles from './portal-styles.txt';
import styles from './ledger.txt';
import display from './display.txt';
import stamp from './stamp.txt';
import lake from './lake.txt';
import brand from '../../config/brand.json';

// Add a login beside the existing demo actions only on the public home page. It opens the full
// portal; its page, its files and the team's data stay behind the team's sign-in.
async function site(request, env, ctx) {
  const address = new URL(request.url);
  if (
    address.origin !== 'https://cameroncastle.com' ||
    address.pathname !== '/' ||
    request.method !== 'GET' ||
    !env.PE_TEAM
  )
    return publicSite.fetch(request, env, ctx);
  const headers = new Headers(request.headers);
  headers.delete('if-none-match');
  headers.delete('if-modified-since');
  const response = await publicSite.fetch(new Request(request, { headers }), env, ctx);
  if (response.status !== 200 || !response.headers.get('content-type')?.includes('text/html'))
    return response;
  response.headers.delete('etag');
  response.headers.delete('last-modified');
  return new globalThis.HTMLRewriter()
    .on('head', {
      element(el) {
        el.append('<style>@media(max-width:1200px){.site-header .pe-login{display:none}}</style>', {
          html: true,
        });
      },
    })
    .on('.site-header-actions a[href="demo/index.html"]', {
      element(el) {
        el.after(
          ' <a class="button button-small button-quiet pe-login" href="/secret/team/app/">Login</a>',
          { html: true },
        );
      },
    })
    .on('.hero .actions a[href="demo/index.html"], .demo-text a[href="demo/index.html"]', {
      element(el) {
        el.after(' <a class="button button-quiet" href="/secret/team/app/">Login</a>', {
          html: true,
        });
      },
    })
    .transform(response);
}

export default {
  fetch: createHandler(site, {
    peApp,
    peStyles,
    book,
    close,
    workflow,
    workspaceScript,
    styles: display + styles + portalStyles + portfolioStyles + teamStyles,
    teamScript,
    workbookScript,
    portfolio,
    palette: brand.colors,
    ground: brand.looks[0].colors.ui,
    displayFace: brand.fonts.display?.join(', '),
    portals,
    finance,
    outlook,
    financeStyles,
    comparison: brand.colors.chartSeries[1],
    lake,
    stamp,
    series: brand.colors.chartSeries[0],
    onboarding,
    fixture,
    verifier: owner.publicKey,
    adminDigest: peOwner.digest,
    client,
    protocol,
  }),
};
