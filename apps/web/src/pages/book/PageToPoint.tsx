import { memo, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import type { BookPage, BookPiece } from '@pb/contracts';
import { pieceAfterKey } from './pointing.js';
import './book.css';

/** How far a letter reaches above its line and below it, as a share of its size. */
const ABOVE = 0.86;
const BELOW = 0.26;
/** The room around a piece that is pressed with it, in page units. */
const AROUND = 1.5;

/** One thing on the page that a press gives to a field. The drawing itself takes the press. */
const Piece = memo(function Piece({
  piece,
  index,
  height,
  mark,
  isTaken,
  isWanted,
  isStop,
}: {
  piece: BookPiece;
  index: number;
  /** Of the page: places on it are counted from its lower edge. */
  height: number;
  /** The field it was read for. */
  mark: string | undefined;
  isTaken: boolean;
  /** The field in hand takes a figure of this kind. */
  isWanted: boolean;
  /** The Tab key stops at one piece of the page; the arrow keys go on from there. */
  isStop: boolean;
}): ReactNode {
  const { text, left, right, up, size, sign } = piece;
  const state = [
    isTaken ? ' is-taken' : mark === undefined ? '' : ' is-read',
    isWanted ? ' is-wanted' : '',
  ].join('');
  return (
    <g
      role="button"
      tabIndex={isStop ? 0 : -1}
      className={`pb-point-piece${state}`}
      aria-pressed={isTaken}
      aria-label={mark === undefined ? text : `${text}, read as ${mark}`}
      data-piece={index}
    >
      <rect
        x={left - AROUND}
        y={height - up - size * ABOVE - AROUND}
        width={right - left + AROUND * 2}
        height={size * (ABOVE + BELOW) + AROUND * 2}
        rx={2}
      />
      {/* As wide as it is on the paper, whatever the letters of this font are. */}
      <text
        x={left}
        y={height - up}
        fontSize={size}
        textLength={Math.max(right - left, 1)}
        lengthAdjust="spacingAndGlyphs"
      >
        {text}
      </text>
      {sign === undefined ? null : (
        <text x={right} y={height - up} fontSize={size} aria-hidden="true">
          {sign}
        </text>
      )}
      {mark === undefined ? null : <title>{mark}</title>}
    </g>
  );
});

/** The piece an event on the drawing is about, or null for one beside every piece. */
function pieceOf(target: EventTarget): number | null {
  const piece = target instanceof Element ? target.closest<SVGElement>('[data-piece]') : null;
  return piece === null ? null : Number(piece.dataset.piece);
}

/**
 * A page of a paper drawn from its text (decision 0041, D41): every amount, date and name on it can
 * be pressed, with a finger or with the keyboard, and what is read already is marked with its field.
 */
export function PageToPoint({
  page,
  label,
  marks,
  taken,
  isWanted,
  showsAt,
  onPress,
}: {
  page: BookPage;
  label: string;
  marks: ReadonlyMap<number, string>;
  /** What the field in hand was given on this page. */
  taken: readonly number[];
  isWanted: (piece: BookPiece) => boolean;
  /** The piece to bring in sight, and what for: again only when that changes. */
  showsAt: { index: number | null; why: string };
  onPress: (index: number) => void;
}): ReactNode {
  const { pieces, width, height } = page;
  const drawing = useRef<SVGSVGElement>(null);
  /** The piece that has the focus. */
  const [at, setAt] = useState<number | null>(null);
  const stop = at ?? taken[0] ?? showsAt.index ?? 0;
  const goOn = (event: KeyboardEvent<SVGSVGElement>): void => {
    const isPress = event.key === 'Enter' || event.key === ' ';
    const next = isPress ? stop : pieceAfterKey(pieces, stop, event.key);
    if (next === null) return;
    event.preventDefault();
    if (isPress) onPress(next);
    else drawing.current?.querySelector<SVGElement>(`[data-piece="${next}"]`)?.focus();
  };
  const { index: shown, why } = showsAt;
  const target = shown === null ? null : (pieces[shown] ?? null);
  const seen = useRef<string | null>(null);
  useLayoutEffect(() => {
    const pane = drawing.current?.parentElement;
    if (seen.current === why || pane === null || pane === undefined) return;
    seen.current = why;
    if (target === null) return;
    // The pane alone is moved: to scroll the piece itself into view would move the page behind too.
    const scale = (drawing.current?.getBoundingClientRect().width ?? 0) / width;
    pane.scrollTop = Math.max(0, (height - target.up) * scale - pane.clientHeight / 2);
    pane.scrollLeft = Math.max(0, target.left * scale - pane.clientWidth / 2);
  }, [why, target, width, height]);
  return (
    <svg
      ref={drawing}
      className="pb-point-page"
      viewBox={`0 0 ${width} ${height}`}
      role="group"
      aria-label={label}
      data-testid="page-to-point"
      onClick={(event) => {
        const index = pieceOf(event.target);
        if (index !== null) onPress(index);
      }}
      onFocus={(event) => setAt(pieceOf(event.target))}
      onBlur={() => setAt(null)}
      onKeyDown={goOn}
    >
      <rect className="pb-point-sheet" x="0.5" y="0.5" width={width - 1} height={height - 1} />
      {pieces.map((piece, index) => (
        <Piece
          key={index}
          piece={piece}
          index={index}
          height={height}
          mark={marks.get(index)}
          isTaken={taken.includes(index)}
          isWanted={isWanted(piece)}
          isStop={index === stop}
        />
      ))}
    </svg>
  );
}
