import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '@fluentui/react-components';
import { CursorHover16Regular, Dismiss16Regular, Open16Regular } from '@fluentui/react-icons';
import { PDF_MEDIA_TYPE } from '@pb/contracts';
import { Notice } from '../../components/ui.js';
import { useNarrowScreen, useWideScreen } from '../../lib/media.js';
import { whyNotDone } from './api.js';
import { AtHand, usePaper } from './paper-at-hand.js';
import { useKeepsFocus } from './paper-focus.js';
import { showsPdf, useInTab } from './paper-tab.js';
import { usePointing } from './pointing-at-hand.js';
import './book.css';

/*
 * The paper beside its figures (decision 0041, D24): the PDF a file is, in the browser's own reader
 * and at the page of the figure in hand, beside what was read from it. The reader cannot mark a
 * word, so the words a figure was read from stand beside it and lead to their page. Where there is
 * no room for both, or the browser shows no PDF in a page, the paper opens in a tab instead.
 */

/** Put away on one paper, it stays so on the next, until the tab is closed. */
let isPutAway = false;

interface Place {
  page: number;
  words: string | null;
}

/**
 * The paper in the browser's own reader. It is in the page only while the paper is to be seen: it
 * asks for the bytes when it comes, under an address in this tab that it lets go when it leaves.
 */
export function PaperFrame({
  name,
  page,
  read,
  onAgain,
}: {
  name: string;
  page: number;
  read: () => Promise<Blob>;
  onAgain: () => void;
}): ReactNode {
  const [held, setHeld] = useState<{ url: string } | { why: string } | null>(null);
  const from = useRef(read);
  useEffect(() => {
    let url: string | null = null;
    let gone = false;
    from.current().then(
      (paper) => {
        if (gone) return;
        // Only ever a PDF: any other kind could be a page that runs as part of the portal.
        url = URL.createObjectURL(paper.slice(0, paper.size, PDF_MEDIA_TYPE));
        setHeld({ url });
      },
      (error: unknown) => {
        if (!gone) setHeld({ why: whyNotDone(error, 'The paper could not be opened.') });
      },
    );
    return () => {
      gone = true;
      if (url !== null) URL.revokeObjectURL(url);
    };
  }, []);
  if (held === null)
    return <p className="pb-paper-frame pb-paper-waits pb-meta">Opening the paper.</p>;
  if ('why' in held)
    return (
      <Notice tone="bad">
        {held.why}{' '}
        <button type="button" className="pb-btn-quiet pb-notice-action" onClick={onAgain}>
          Try again
        </button>
      </Notice>
    );
  // A new frame for each page: a reader that is open already does not turn to one.
  return <OpenPaper key={page} name={name} page={page} url={held.url} />;
}

function OpenPaper({ name, page, url }: { name: string; page: number; url: string }): ReactNode {
  const frame = useRef<HTMLIFrameElement>(null);
  useKeepsFocus(frame);
  return (
    <iframe
      ref={frame}
      className="pb-paper-frame"
      title={`${name}, page ${page}`}
      // Without its side pane: half a page has room for the paper alone.
      src={`${url}#page=${page}&view=FitH&navpanes=0`}
    />
  );
}

/**
 * A page of figures with the paper they were read from: side by side where the screen is wide
 * enough, the paper above the rows at a press where it is not.
 */
export function PaperBeside({
  name,
  read,
  hasOwnButton = false,
  start = null,
  children,
}: {
  /** The name of the file. */
  name: string;
  /** Its bytes, asked for when the paper is to be seen and not before. */
  read: () => Promise<Blob>;
  /** The page opens the file in a tab with a button of its own. */
  hasOwnButton?: boolean;
  /** The page of the paper the person came for: it is shown at once, wherever it can be shown. */
  start?: number | null;
  children: ReactNode;
}): ReactNode {
  const isWide = useWideScreen();
  const isPhone = useNarrowScreen();
  const canShow = showsPdf() && !isPhone;
  const pointing = usePointing();
  const cameForPage = start !== null;
  const [putAway, setPutAway] = useState(isPutAway && !cameForPage);
  // Below the width for both, the paper is asked for: it would push the rows out of sight.
  const [asked, setAsked] = useState(cameForPage);
  const [place, setPlace] = useState<Place>({ page: start ?? 1, words: null });
  const { inTab, notOpened } = useInTab(name, read);
  const isOpen = canShow && (isWide ? !putAway : asked);
  const [tries, setTries] = useState(0);
  const frame = useId();
  const side = useRef<HTMLElement>(null);
  const showButton = useRef<HTMLButtonElement | null>(null);
  const captureShow = useCallback((el: HTMLButtonElement | null): void => {
    showButton.current = el;
  }, []);

  const show = useCallback((): void => {
    isPutAway = false;
    setPutAway(false);
    setAsked(true);
  }, []);
  const follow = useCallback((page: number): void => {
    // The words of the figure that was asked for are not those of the one looked at now.
    setPlace((now) => (now.page === page ? now : { page, words: null }));
  }, []);
  const open = useCallback(
    (page: number, words: string | null): void => {
      setPlace({ page, words });
      if (!canShow) {
        inTab(page);
        return;
      }
      show();
      if (!isWide) side.current?.scrollIntoView({ block: 'start' });
    },
    [canShow, inTab, isWide, show],
  );
  const isBeside = isWide && isOpen;
  const atHand = useMemo(
    () => ({ follow, open, isBeside, cameForPage }),
    [follow, open, isBeside, cameForPage],
  );
  const putItAway = (): void => {
    isPutAway = true;
    setPutAway(true);
    setAsked(false);
    // The button that brings it back stands where it was.
    requestAnimationFrame(() => showButton.current?.focus());
  };

  const toPoint =
    pointing === null ? null : (
      <Button
        size="small"
        appearance="subtle"
        icon={<CursorHover16Regular />}
        onClick={() => pointing.open({ page: place.page })}
      >
        {pointing.way}
      </Button>
    );

  return (
    <AtHand value={atHand}>
      <div className={isOpen ? 'pb-paper is-open' : 'pb-paper'}>
        <section ref={side} className="pb-paper-side" aria-label="The paper" data-testid="paper">
          {isOpen ? (
            <>
              <a className="pb-skip pb-paper-skip" href={`#${frame}`}>
                Skip the paper
              </a>
              <div className="pb-paper-head">
                <p className="pb-paper-place" aria-live="polite">
                  <strong>Page {place.page}</strong>{' '}
                  {place.words === null ? null : (
                    <span className="pb-meta">
                      Look for: <q>{place.words}</q>
                    </span>
                  )}
                </p>
                <span className="pb-actions">
                  {toPoint}
                  {hasOwnButton ? null : (
                    <Button
                      size="small"
                      appearance="subtle"
                      icon={<Open16Regular />}
                      onClick={() => inTab(place.page)}
                    >
                      Open in a tab
                    </Button>
                  )}
                  <Button
                    size="small"
                    appearance="subtle"
                    icon={<Dismiss16Regular />}
                    onClick={putItAway}
                  >
                    Hide the paper
                  </Button>
                </span>
              </div>
              <PaperFrame
                key={tries}
                name={name}
                page={place.page}
                read={read}
                onAgain={() => setTries((n) => n + 1)}
              />
            </>
          ) : canShow || !hasOwnButton || cameForPage ? (
            <span className="pb-actions">
              <Button
                ref={captureShow}
                size="small"
                icon={<Open16Regular />}
                onClick={() => (canShow ? show() : inTab(place.page))}
              >
                {canShow
                  ? 'Show the paper'
                  : cameForPage
                    ? `Open the paper at page ${place.page}`
                    : 'Open the paper'}
              </Button>
              {toPoint}
            </span>
          ) : null}
          {notOpened === '' ? null : <Notice tone="bad">{notOpened}</Notice>}
        </section>
        <div id={frame} tabIndex={-1} className="pb-paper-rows">
          {children}
        </div>
      </div>
    </AtHand>
  );
}

/** Where on the paper a figure stands: a button that shows its page, or the page in words. */
export function PageOf({
  page,
  words = null,
  label = `Page ${page}`,
}: {
  page: number;
  words?: string | null;
  label?: string;
}): ReactNode {
  const paper = usePaper();
  if (paper === null) return <span className="pb-meta">{label}</span>;
  return (
    <button
      type="button"
      className="pb-btn-quiet pb-paper-page"
      {...(words === null ? {} : { 'aria-label': `${label}: ${words}` })}
      title={`Show page ${page} of the paper`}
      onClick={() => paper.open(page, words)}
    >
      {label}
    </button>
  );
}
