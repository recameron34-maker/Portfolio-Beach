import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@fluentui/react-components';
import { getCredential, setCredential } from '../app/session.js';
import { Notice } from '../components/ui.js';
import { plural } from '../lib/format.js';
import { useDesk, useDeskView } from './desk-context.js';
import { OWN_SEAT, SECOND_LOOK } from './start.js';
import { lostLines, momentOf, saveSign } from './words.js';
import './private.css';

/** In the top bar, where the demo says what it is: whose book this is, and whether it is saved. */
export function PrivateBar({ compact }: { compact: boolean }): ReactNode {
  const view = useDeskView();
  const sign = saveSign(view);
  return (
    <div className="pb-private-bar">
      {compact || view.organization === '' ? null : (
        <span className="pb-private-firm">{view.organization}</span>
      )}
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
  const queryClient = useQueryClient();
  const [second, setSecond] = useState(() => getCredential() === SECOND_LOOK);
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
      onClick={() => {
        setCredential(second ? OWN_SEAT : SECOND_LOOK);
        setSecond(!second);
        queryClient.getMutationCache().clear();
        void queryClient.resetQueries();
      }}
    >
      {second ? 'Back to my seat' : 'Take a second look'}
    </Button>
  );
}

/** How long a notice stays that only says someone saved. */
const PASSING_MS = 12_000;

/** Over the page: what someone else saved, and which of this person's changes no longer apply. */
export function PrivateNotices(): ReactNode {
  const desk = useDesk();
  const { news, trouble } = useDeskView();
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
          desk.dismissNews();
        }}
      >
        Dismiss
      </Button>
    </span>
  );
  return (
    <>
      {trouble?.kind === 'stopped' ? (
        <Notice tone="bad" testId="portal-stopped">
          {`${trouble.message} Reload the page to go on with the last saved version.`}
          <span className="pb-notice-action">
            <Button size="small" onClick={() => window.location.reload()}>
              Reload
            </Button>
          </span>
        </Notice>
      ) : null}
      {news === null ? null : (
        <div className="pb-private-news" data-testid="private-news">
          <Notice tone={news.lost.length === 0 ? 'info' : 'watch'}>
            {`${news.book.by} saved changes on ${momentOf(news.book.at)}, and this page shows them now.`}
            {news.kept === 0
              ? null
              : ` Your ${plural(news.kept, 'change')} went on top of ${news.kept === 1 ? 'them' : 'theirs'}.`}
            {news.lost.length === 0 ? dismiss : null}
          </Notice>
          {news.lost.length === 0 ? null : (
            <div className="pb-private-lost">
              <p>
                These changes of yours no longer apply. Look at the records and make them again:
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
    </>
  );
}
