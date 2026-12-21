import publicSite from '../../apps/site/src/worker/index.ts';
import { createHandler } from './routes.mjs';
import book from '../previews/Finance.html';
import onboarding from '../previews/Onboarding.html';
import fixture from '../lab/secret/portal_fixture.json';
import owner from './owner.json';
export { TeamBook } from './team/store.mjs';
import workbookScript from './team/workbook.txt';
import teamScript from './team/app.txt';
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

export default {
  fetch: createHandler(publicSite.fetch, {
    book,
    close,
    workflow,
    workspaceScript,
    styles: display + styles + portalStyles + portfolioStyles + teamStyles,
    teamScript,
    workbookScript,
    portfolio,
    palette: brand.colors,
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
    client,
    protocol,
  }),
};
