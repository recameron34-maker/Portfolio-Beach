import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { FluentProvider } from '@fluentui/react-components';
import './styles.css';
import { createTheme, cssVariables } from './app/theme.js';
import { browserInflateRaw } from './lib/inflate.js';
import { platformSha256Hex } from './lib/sha256.js';
import { LIVE_CONFIGURATION, startLivePage } from './pages/holdings/live.js';
import type { LivePageStart } from './pages/holdings/live.js';
import { TeamHoldingsLivePage } from './pages/holdings/TeamHoldingsLive.js';

/*
 * The entry of the live Team holdings page (team-holdings.html; decision 0034, slice A6). It hands
 * the page the browser's own fetch, timer, inflater, hash and clock, and the one sign-in its build
 * carries. Each condition below is written out where its import is, as main.tsx writes the
 * preview's, so the bundler drops the other import from the build: the live build (`build:live`)
 * holds Microsoft's sign-in and no stand-in, and the stand-in build (the dev server, and the
 * end-to-end walk's build) holds the stand-in and not a line of Microsoft's library. The checks of
 * scripts/lib/live-page.mjs prove both on what the bundler made.
 */

const standIn = import.meta.env.DEV || import.meta.env.VITE_PB_PREVIEW === 'true';

const startSignIn: LivePageStart['startSignIn'] =
  import.meta.env.DEV || import.meta.env.VITE_PB_PREVIEW === 'true'
    ? () =>
        import('./pages/holdings/synthetic.js').then((made) => ({
          signIn: made.standInSignIn(),
          notice: made.STAND_IN_PAGE,
        }))
    : (configuration) =>
        import('./app/signin-microsoft.js').then(async (microsoft) => ({
          signIn: await microsoft.startMicrosoftSignIn(configuration),
        }));

const style = document.createElement('style');
style.textContent = cssVariables();
document.head.appendChild(style);

// Started once a page load, before anything can change the address the redirect came back to.
const start = startLivePage({
  standIn,
  // The file beside the page, with the site's own sign-in (its cookie) and never from a cache.
  readConfiguration: () =>
    window.fetch(new URL(LIVE_CONFIGURATION, window.location.href), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
    }),
  startSignIn,
  platform: {
    fetch: (input, init) => window.fetch(input, init),
    wait: (ms) =>
      new Promise((resolve) => {
        window.setTimeout(resolve, ms);
      }),
    inflateRaw: browserInflateRaw,
    sha256Hex: platformSha256Hex(),
    now: () => new Date().toISOString(),
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <FluentProvider theme={createTheme()}>
      <TeamHoldingsLivePage start={start} />
    </FluentProvider>
  </StrictMode>,
);
