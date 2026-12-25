import './app/no-eval.js';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { PositioningConfigurationProvider } from '@fluentui/react-components';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
// The shared stylesheet loads before the router pulls in every page's CSS, so a page rule wins
// over a shared rule of the same specificity without doubling its classes.
import './styles.css';
import { privateMode } from './app/env.js';
import { LookProvider } from './app/LookProvider.js';
import { place } from './app/placing.js';
import { startPreferences } from './app/preferences.js';
import { router } from './app/router.js';

startPreferences();

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

async function bootstrap(): Promise<void> {
  const root = document.getElementById('root')!;
  // Preview builds (VITE_PB_PREVIEW=true) run against recorded synthetic API responses; see src/preview/shim.ts.
  if (import.meta.env.VITE_PB_PREVIEW === 'true') {
    try {
      const { installPreviewShim } = await import('./preview/shim.js');
      await installPreviewShim('./preview/fixtures.json', './preview/book.json');
    } catch (error) {
      // Without the recordings nothing can render; say so rather than leave the page blank.
      const reason = error instanceof Error ? error.message : 'unknown error';
      root.textContent = `This preview could not load its recorded data (preview/fixtures.json, preview/book.json): ${reason}.`;
      return;
    }
  }
  let app = <RouterProvider router={router} />;
  // The private portal opens the team's book first (decision 0041); see src/private/start.ts.
  if (privateMode) {
    try {
      const [{ PrivatePortal }, { PortalStart }, { createEngine }] = await Promise.all([
        import('./private/PrivatePortal.js'),
        import('./private/start.js'),
        import('./private/engine.js'),
        // Used later, loaded now. By then the sign-in may have ended, and the private area gives
        // its files to nobody else; or a new release of the site has other names for them.
        import('./private/PrivateBar.js'),
        import('./private/SavedLine.js'),
        import('./private/GuidePage.js'),
        import('./private/InvestorRelationsPage.js'),
        import('./private/RelationsPage.js'),
        import('./private/LogosPage.js'),
        import('./private/TeamPage.js'),
        import('./private/leave.js'),
        import('./private/EarlierPortal.js'),
        import('./pages/analytics/value-creation-tabs.js'),
        import('./pages/analytics/map/MapTab.js'),
        import('./pages/book/workbook.js'),
        import('./components/WorkflowActions.js'),
        import('./lib/table-workbook.js'),
        import('./lib/everything-file.js'),
        import('./pages/book/entry-workbook.js'),
        import('./pages/book/entry-words.js'),
        import('./pages/book/totals-workbook.js'),
      ]);
      const start = new PortalStart({
        makeEngine: createEngine,
        queryClient,
        history: router.history,
      });
      app = <PrivatePortal start={start}>{app}</PrivatePortal>;
    } catch {
      root.textContent =
        'The portal could not be loaded. Check your connection, then reload this page.';
      return;
    }
  }
  createRoot(root).render(
    <StrictMode>
      <LookProvider>
        <PositioningConfigurationProvider value={place}>
          <QueryClientProvider client={queryClient}>{app}</QueryClientProvider>
        </PositioningConfigurationProvider>
      </LookProvider>
    </StrictMode>,
  );
}

void bootstrap();
