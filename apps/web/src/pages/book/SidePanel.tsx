import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Button,
  DrawerBody,
  DrawerFooter,
  DrawerHeader,
  OverlayDrawer,
} from '@fluentui/react-components';
import { Dismiss20Regular } from '@fluentui/react-icons';
import { DrawerSlide, useReducedMotion } from '../../components/motion.js';
import { Notice } from '../../components/ui.js';
import { PanelClose } from './panel-close.js';
import './book.css';

/**
 * A panel at the page's end edge for one record: everything a row holds, or the form that adds or
 * changes one. The page stays where it was behind it, and focus goes back to what opened it. It is
 * in the page only while it is open or leaving: the page mounts it to open it, and takes it out
 * again on `onClosed`. What stands in it closes it with usePanelClose.
 */
export function SidePanel({
  title,
  meta,
  head,
  foot,
  wide = false,
  beside = false,
  mayClose,
  onClosed,
  onFocusLost,
  children,
}: {
  title: string;
  /** One line under the title: what sort of record it is and where it stands. */
  meta?: ReactNode;
  /** Commands beside the close button, such as the next row. */
  head?: ReactNode;
  /** The panel's own commands, always in view at its foot. */
  foot?: ReactNode;
  wide?: boolean;
  /** What stands at the other side of the page is read with it: that stays in sight and in use. */
  beside?: boolean;
  /** Asked when the person leaves with Escape, beside the panel or with its close button: false keeps it open. */
  mayClose?: (() => boolean) | undefined;
  onClosed: () => void;
  /** What opened the panel is gone from the page: the page gives focus a place. */
  onFocusLost?: (() => void) | undefined;
  children: ReactNode;
}): ReactNode {
  const titleId = useId();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(true);
  const [opener] = useState(() => document.activeElement);
  const closing = useRef(false);
  const lost = useRef(onFocusLost);
  useEffect(() => {
    lost.current = onFocusLost;
  }, [onFocusLost]);
  // After the panel has gone: before that the drawer holds the focus inside itself.
  useEffect(
    () => () => {
      if (!closing.current) return;
      if (opener instanceof HTMLElement && opener.isConnected && opener !== document.body)
        opener.focus();
      else lost.current?.();
    },
    [opener],
  );
  const close = (): void => {
    closing.current = true;
    if (reduced) onClosed();
    else setOpen(false);
  };
  const leave = (): void => {
    if (mayClose?.() !== false) close();
  };
  return (
    <PanelClose value={close}>
      <OverlayDrawer
        open={open}
        onOpenChange={(_e, data) => {
          if (!data.open) leave();
        }}
        position="end"
        modalType={beside ? 'non-modal' : 'modal'}
        className={`pb-drawer pb-book-panel${wide ? ' is-wide' : ''}${beside ? ' is-beside' : ''}`}
        aria-labelledby={titleId}
        {...(beside ? {} : { backdrop: { className: 'pb-dialog-backdrop' } })}
        surfaceMotion={{
          children: (_component, props) => (
            <DrawerSlide
              {...props}
              reduced={reduced}
              edge="end"
              onMotionFinish={(event, data) => {
                props.onMotionFinish?.(event, data);
                if (data.direction === 'exit') onClosed();
              }}
            />
          ),
        }}
      >
        <DrawerHeader className="pb-drawer-head">
          <span className="pb-actions">{head}</span>
          <Button
            appearance="subtle"
            icon={<Dismiss20Regular />}
            aria-label="Close"
            onClick={leave}
          />
        </DrawerHeader>
        <DrawerBody className="pb-drawer-body pb-book-panel-body">
          {/* Said again when the panel moves to the next record with the focus on its button. */}
          <h2 id={titleId} className="pb-book-panel-title" aria-live="polite">
            {title}
          </h2>
          {meta === undefined ? null : <p className="pb-meta pb-book-panel-meta">{meta}</p>}
          {children}
        </DrawerBody>
        {foot === undefined ? null : (
          <DrawerFooter className="pb-book-panel-foot">{foot}</DrawerFooter>
        )}
      </OverlayDrawer>
    </PanelClose>
  );
}

/** What a press at the foot of the panel ran into, beside its button and read out at once. */
export function PanelRefusal({ words }: { words: readonly string[] }): ReactNode {
  return (
    <div role="alert" className="pb-book-panel-refusal" data-testid="panel-refusal">
      {words.map((one) => (
        <Notice key={one} tone="bad">
          {one}
        </Notice>
      ))}
    </div>
  );
}
