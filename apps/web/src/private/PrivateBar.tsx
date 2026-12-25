import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { Button } from '@fluentui/react-components';
import { Notice } from '../components/ui.js';
import { plural } from '../lib/format.js';
import { useDesk, useDeskView } from './desk-context.js';
import { useSecondLook } from './second-look.js';
import { lostLines, newsLine, saveSign } from './words.js';
import './private.css';

/** Whose portal this is: the firm's logo where the owner gave one, else its name. */
export function FirmMark(): ReactNode {
  const desk = useDesk();
  const { organization, logo } = useDeskView();
  /** The logo whose picture did not come. */
  const [missing, setMissing] = useState<string | null>(null);
  if (logo !== null && logo.sha !== missing)
    return (
      <span className="pb-private-mark">
        <img
          className="pb-private-logo"
          src={desk.server.logoUrl(logo)}
          alt={organization === '' ? 'Logo' : organization}
          onError={() => {
            setMissing(logo.sha);
          }}
        />
      </span>
    );
  return organization === '' ? null : <span className="pb-private-firm">{organization}</span>;
}

/** In the top bar, where the demo says what it is: whose book this is, and whether it is saved. */
export function PrivateBar({ compact }: { compact: boolean }): ReactNode {
  const view = useDeskView();
  const sign = saveSign(view);
  return (
    <div className="pb-private-bar">
      {compact ? null : <FirmMark />}
      <Link to="/team" className="pb-save-sign" data-tone={sign.tone} title={sign.detail}>
        {sign.words}
      </Link>
      {/* Heard only when something is wrong: "saved" after every change would be noise. */}
      <span role="status" className="pb-visually-hidden">
        {view.trouble === null ? '' : sign.detail}
      </span>
    </div>
  );
}

/**
 * The owner's two seats (decision 0041, D5). Whoever prepares a value cannot approve it, so an
 * owner who works alone approves from a second, named seat. The page stays where it is: the
 * value to approve is usually the one on it.
 */
export function SeatSwitch(): ReactNode {
  const { seat } = useDeskView();
  const { second, change } = useSecondLook();
  if (seat.role !== 'owner') return null;
  return (
    <Button
      size="small"
      appearance="subtle"
      className="pb-topbar-signout"
      title={
        second
          ? 'Go back to preparing values and records under your own name.'
          : 'Approve what you prepared yourself. The audit trail shows it as your second look.'
      }
      onClick={change}
    >
      {second ? 'Back to my seat' : 'Take a second look'}
    </Button>
  );
}

/**
 * Where a page says that a second person confirms what this one entered: an owner who works alone
 * is that person from the second seat, and is offered it here. Anyone else reads the page's own
 * sentence.
 */
export function ConfirmOwn({
  otherwise,
  own = 'You entered these figures. To confirm them yourself, take a second look: the audit trail says that you did.',
}: {
  otherwise: string;
  /** What the owner is told, where it is not about figures. */
  own?: string | undefined;
}): ReactNode {
  const { seat } = useDeskView();
  const { second, change } = useSecondLook();
  if (seat.role !== 'owner') return otherwise;
  // What was done from the second seat is answered from the first one.
  if (second) return `${otherwise} Go back to your seat to do it yourself.`;
  return (
    <>
      <span>{own}</span>{' '}
      <Button
        size="small"
        onClick={() => {
          toPage();
          change();
        }}
      >
        Take a second look
      </Button>
    </>
  );
}

/** How long a notice stays that only says someone saved. */
const PASSING_MS = 12_000;

/** The button goes with its notice, so the keyboard goes on to the page. */
const toPage = (): void => document.getElementById('main')?.focus();

/** One try that came to nothing is most often a moment without a connection. */
const SAID_FROM_TRY = 2;

/** What keeps the last changes from being saved: the sign in the bar alone is easily missed. */
function Halted(): ReactNode {
  const desk = useDesk();
  const { trouble, unsaved } = useDeskView();
  const last = unsaved === 1 ? 'last change' : `last ${String(unsaved)} changes`;
  const tryAgain = (
    <Button
      size="small"
      onClick={() => {
        toPage();
        void desk.tryAgain();
      }}
    >
      Try again
    </Button>
  );
  if (trouble?.kind === 'unreachable' && unsaved > 0 && trouble.tries >= SAID_FROM_TRY)
    return (
      <Notice tone="watch" testId="not-saved-yet">
        {`Your ${last} ${unsaved === 1 ? 'is not saved yet and is' : 'are not saved yet and are'} only in this tab. ${trouble.why} Saving is tried again by itself: keep this tab open, or download a copy under `}
        <Link to="/team">Versions and team</Link>
        {'. '}
        {trouble.isSave
          ? `The private store can be read from here, but the last save did not reach it. Some company networks stop uploads: if this stays, ask your IT team to allow uploads to ${window.location.host}. `
          : null}
        <span className="pb-notice-action">{tryAgain}</span>
      </Notice>
    );
  if (trouble?.kind === 'refused' && unsaved > 0)
    return (
      <Notice tone="bad" testId="save-refused">
        {`Your ${last} ${unsaved === 1 ? 'is' : 'are'} only in this tab: the private store did not take ${unsaved === 1 ? 'it' : 'them'}. ${trouble.message} Do not close the tab: you can download a copy under `}
        <Link to="/team">Versions and team</Link>
        {'. '}
        <span className="pb-notice-action">{tryAgain}</span>
      </Notice>
    );
  if (trouble?.kind === 'stopped')
    return (
      <Notice tone="bad" testId="portal-stopped">
        {`The portal has stopped in this tab. ${trouble.message} `}
        {unsaved === 0
          ? null
          : `Your ${last} ${unsaved === 1 ? 'is not saved and is' : 'are not saved and are'} only in this tab: try again before you reload it. `}
        <span className="pb-notice-action">
          {tryAgain}{' '}
          <Button size="small" onClick={() => window.location.reload()}>
            Reload the page
          </Button>
        </span>
      </Notice>
    );
  return null;
}

/** Over the page: what someone else saved, and which of this person's changes no longer apply. */
export function PrivateNotices(): ReactNode {
  const desk = useDesk();
  const { news, seat } = useDeskView();
  const passing = news !== null && news.lost.length === 0;
  useEffect(() => {
    if (!passing) return undefined;
    const timer = setTimeout(() => {
      desk.dismissNews();
    }, PASSING_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [desk, passing, news]);
  const dismiss = (
    <span className="pb-notice-action">
      <Button
        size="small"
        appearance="transparent"
        onClick={() => {
          toPage();
          desk.dismissNews();
        }}
      >
        Dismiss
      </Button>
    </span>
  );
  return (
    <>
      <Halted />
      {/* Always there: only what appears inside a region that was there before is read out. */}
      <div aria-live="polite">
        {news === null ? null : (
          <div className="pb-private-news" data-testid="private-news">
            <Notice tone={news.lost.length === 0 ? 'info' : 'watch'}>
              {newsLine(news, seat.name)}
              {news.kept === 0
                ? null
                : ` Your ${plural(news.kept, 'unsaved change')} ${news.kept === 1 ? 'is' : 'are'} kept.`}
              {news.lost.length === 0 ? dismiss : null}
            </Notice>
            {news.lost.length === 0 ? null : (
              <div className="pb-private-lost">
                <p>
                  These changes of yours were not kept. Look at the records, and make them again if
                  they are still right:
                </p>
                <ul>
                  {lostLines(news.lost).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
                {dismiss}
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
