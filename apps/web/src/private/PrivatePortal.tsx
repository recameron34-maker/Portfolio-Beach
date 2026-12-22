import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import { LakeScene } from '../components/marks/LakeScene.js';
import { Notice, PageHeader } from '../components/ui.js';
import { Wordmark } from '../components/Wordmark.js';
import { plural } from '../lib/format.js';
import { CHECK_MS } from './desk.js';
import type { BookDesk, DeskStep } from './desk.js';
import { DeskContext, useDesk, useDeskView } from './desk-context.js';
import type { PortalStart } from './start.js';
import { versionLine } from './words.js';
import './private.css';

/** The page before the portal is open, in the sign-in page's frame: the picture, then the words. */
function Frame({ title, children }: { title: string; children: ReactNode }): ReactNode {
  // The moment the page opened, read once, so the picture stays as it was first drawn.
  const [at] = useState(() => new Date());
  return (
    <div className="pb-signin-page">
      <header className="pb-signin-bar">
        <Wordmark />
      </header>
      <main className="pb-signin-picker" aria-label={title}>
        <figure className="pb-signin-postcard">
          <div className="pb-signin-postcard-picture">
            <LakeScene at={at} />
          </div>
          <figcaption className="pb-signin-postcard-caption">
            Greetings from Portfolio Beach.
          </figcaption>
        </figure>
        <PageHeader title={title} />
        {children}
      </main>
    </div>
  );
}

const STEPS = ['signing-in', 'reading', 'starting'] as const;

function Starting({ step }: { step: DeskStep }): ReactNode {
  const book = step.step === 'signing-in' ? undefined : step.state.book;
  const words: Record<(typeof STEPS)[number], string> = {
    'signing-in': 'Checking your sign-in',
    reading:
      book === undefined || book === null
        ? 'Fetching your records'
        : `Fetching your records: ${versionLine(book).replace('Version', 'version')}`,
    starting: 'Starting the portal in this browser, which takes a few seconds',
  };
  const now = STEPS.indexOf(step.step);
  return (
    <Frame title="Opening the portal">
      <ol className="pb-start-steps" aria-busy="true">
        {STEPS.map((name, index) => (
          <li
            key={name}
            data-state={index < now ? 'done' : index === now ? 'now' : 'next'}
            aria-current={index === now ? 'step' : undefined}
          >
            {words[name]}
          </li>
        ))}
      </ol>
    </Frame>
  );
}

function Failed({
  signedOut,
  message,
  onAgain,
}: {
  signedOut: boolean;
  message: string;
  onAgain: () => void;
}): ReactNode {
  return (
    <Frame title={signedOut ? 'Your sign-in has ended' : 'The portal did not open'}>
      {signedOut ? (
        <p>Sign in again to open the portal. Everything you saved is there.</p>
      ) : (
        <Notice tone="bad" testId="start-failed">
          {message}
        </Notice>
      )}
      <p className="pb-start-actions">
        {signedOut ? (
          <Button appearance="primary" onClick={() => window.location.reload()}>
            Sign in
          </Button>
        ) : (
          <Button appearance="primary" onClick={onAgain}>
            Try again
          </Button>
        )}
      </p>
    </Frame>
  );
}

/**
 * Over the whole page while the sign-in is over: nothing of the book stays readable, and nothing
 * under it can be reached, dialogs included. A native modal dialog, because it stands above every
 * layer the app draws. The changes stay in the tab and are saved after the next sign-in.
 */
export function LockScreen(): ReactNode {
  const desk = useDesk();
  const { trouble, seat, unsaved } = useDeskView();
  const [checking, setChecking] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element === null) return undefined;
    const show = (): void => {
      if (!element.open) element.showModal();
    };
    show();
    // Some browsers close a modal dialog on a second Escape whatever the page says.
    element.addEventListener('close', show);
    return () => {
      element.removeEventListener('close', show);
      element.close();
    };
  }, []);
  const other = trouble?.kind === 'someone-else' ? trouble.name : null;
  return (
    <dialog
      ref={dialog}
      className="pb-lock"
      aria-labelledby="pb-lock-title"
      data-testid="lock-screen"
      onCancel={(event) => {
        event.preventDefault();
      }}
    >
      <Wordmark />
      <h1 id="pb-lock-title">Your sign-in has ended</h1>
      <p>
        {other === null
          ? 'Sign in again in a new tab, then come back to this one. It carries on where you were.'
          : `This browser is signed in as ${other} now. To go on here, sign in again as ${seat.name}.`}
      </p>
      {unsaved === 0 ? null : (
        <Notice tone="watch">
          {`${plural(unsaved, 'change')} ${unsaved === 1 ? 'is' : 'are'} waiting in this tab and will be saved then. Do not close it.`}
        </Notice>
      )}
      <p className="pb-start-actions">
        <Button
          as="a"
          appearance="primary"
          href={desk.server.againUrl}
          target="_blank"
          rel="noopener"
        >
          Sign in again
        </Button>
        <Button
          disabled={checking}
          onClick={() => {
            setChecking(true);
            void desk.check().finally(() => {
              setChecking(false);
            });
          }}
        >
          I have signed in
        </Button>
      </p>
    </dialog>
  );
}

/** Keeps the desk in step with the page: asks the store now and then, and saves before leaving. */
function useCompany(desk: BookDesk): void {
  useEffect(() => {
    const check = (): void => void desk.check();
    const seen = (): void => {
      if (document.visibilityState === 'visible') check();
      else void desk.saveNow();
    };
    const leaving = (event: BeforeUnloadEvent): void => {
      if (desk.waiting > 0) event.preventDefault();
    };
    const every = setInterval(() => {
      // A tab nobody looks at asks nothing; it asks when it is looked at again.
      if (document.visibilityState === 'visible' || desk.waiting > 0) check();
    }, CHECK_MS);
    window.addEventListener('online', check);
    window.addEventListener('focus', check);
    window.addEventListener('beforeunload', leaving);
    document.addEventListener('visibilitychange', seen);
    return () => {
      clearInterval(every);
      window.removeEventListener('online', check);
      window.removeEventListener('focus', check);
      window.removeEventListener('beforeunload', leaving);
      document.removeEventListener('visibilitychange', seen);
    };
  }, [desk]);
}

function Open({ children }: { children: ReactNode }): ReactNode {
  const desk = useDesk();
  const { trouble } = useDeskView();
  useCompany(desk);
  const locked = trouble?.kind === 'signed-out' || trouble?.kind === 'someone-else';
  return (
    <>
      <div hidden={locked}>{children}</div>
      {locked ? <LockScreen /> : null}
    </>
  );
}

/** The app over the team's own book: it opens the portal first, then shows the pages. */
export function PrivatePortal({
  start,
  children,
}: {
  start: PortalStart;
  children: ReactNode;
}): ReactNode {
  const view = useSyncExternalStore(start.subscribe, () => start.view);
  useEffect(() => {
    start.begin();
  }, [start]);
  if (view.phase === 'starting') return <Starting step={view.step} />;
  if (view.phase === 'failed')
    return (
      <Failed
        signedOut={view.signedOut}
        message={view.message}
        onAgain={() => {
          start.again();
        }}
      />
    );
  return (
    <DeskContext.Provider value={view.desk}>
      <Open>{children}</Open>
    </DeskContext.Provider>
  );
}
