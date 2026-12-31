import { useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { STARS } from '../shared/values.cjs';
import { TYPE_ICONS } from './criterion-icons';
import { Dots, Glyph } from './ui';
import { Site } from './source';
import { count, t } from './i18n';
import type { RatingValue } from './api';

const Row = ({ lit }: { lit: number }) =>
  Array.from({ length: STARS }, (_, index) => (
    <i key={index} data-lit={index < lit ? '' : undefined}>
      <Glyph path={TYPE_ICONS.rating} />
    </i>
  ));
export const reviewsText = (n: number) => t('{n} 条', '{n, plural, one {# review} other {# reviews}}', { n });
const said = (stars: number) =>
  stars ? t('{n} 星，共 {max} 星', '{n} out of {max} stars', { n: stars, max: STARS }) : t('未填写', 'Not filled in');

export const Stars = ({ value }: { value: number }) => (
  <span className="stars" role="img" aria-label={said(value)}>
    <Row lit={value} />
  </span>
);

// How far a finger goes before it is choosing, not pressing.
const SLOP = 6;
// Pressed or slid over to light them. Pressing the last one that is lit, or sliding out before the first, puts them all out.
export function StarInput({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  // What the hand is on. It counts once that lets go, so a finger that only scrolls the form chooses nothing.
  const [held, setHeld] = useState<number | null>(null);
  const from = useRef<{ x: number; slid: boolean } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  function starAt({ clientX }: PointerEvent) {
    const { left, width } = box.current!.getBoundingClientRect();
    const share = (clientX - left) / width;
    const along = getComputedStyle(box.current!).direction === 'rtl' ? 1 - share : share;
    return Math.max(0, Math.min(STARS, Math.ceil(along * STARS)));
  }
  const drop = () => {
    from.current = null;
    setHeld(null);
  };
  const lit = held ?? value;
  return (
    <div
      ref={box}
      className="stars"
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={STARS}
      aria-valuenow={lit}
      aria-valuetext={said(lit)}
      onPointerDown={(event) => {
        if (event.button || !event.isPrimary) return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        from.current = { x: event.clientX, slid: false };
        if (event.pointerType !== 'touch') setHeld(starAt(event));
      }}
      onPointerMove={(event) => {
        if (!from.current) return;
        from.current.slid ||= Math.abs(event.clientX - from.current.x) > SLOP;
        if (from.current.slid) setHeld(starAt(event));
      }}
      onPointerUp={(event) => {
        if (!from.current) return;
        const star = starAt(event);
        onChange(star === value && !from.current.slid ? 0 : star);
        drop();
      }}
      onPointerCancel={drop}
      onLostPointerCapture={drop}
      onKeyDown={(event) => {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        const on = getComputedStyle(event.currentTarget).direction === 'rtl' ? -1 : 1;
        const by = { ArrowUp: 1, ArrowDown: -1, ArrowRight: on, ArrowLeft: -on }[event.key];
        const typed = /^\d$/.test(event.key) ? Number(event.key) : -1;
        const to = by ? value + by : { Home: 0, End: STARS, Delete: 0, Backspace: 0 }[event.key] ?? typed;
        if (!by && (to < 0 || to > STARS)) return;
        event.preventDefault();
        onChange(Math.max(0, Math.min(STARS, to)));
      }}
    >
      <Row lit={lit} />
    </div>
  );
}

// By the share of the full score. Rounded, as 2.4 of 3 comes out just below .8.
function toneOf({ score, max }: Pick<RatingValue, 'score' | 'max'>) {
  const share = Math.round((score / max) * 1e6) / 1e6;
  return share >= 0.8 ? 'high' : share >= 0.6 ? 'middle' : 'low';
}

// A score as a ring that is as full as it is good, with the numbers in it and what is known about them beside it. The small one has no
// room for the full score, which then comes first among the rest.
export function RatingRing({ value, small, best }: { value: RatingValue; small?: boolean; best: ReactNode }) {
  const { score, max, count: reviews, source } = value;
  const [won, full] = [count(score, 2), count(max, 2)];
  const about = [
    small ? t('满分 {max}', 'out of {max}', { max: full }) : '',
    reviews ? reviewsText(reviews) : '',
    source && <Site name={source} />,
  ].filter(Boolean);
  return (
    <span className="rating" data-small={small || undefined}>
      <span
        className="ring"
        role="img"
        aria-label={t('{score} 分，满分 {max}', '{score} out of {max}', { score: won, max: full })}
        data-tone={toneOf(value)}
      >
        <svg viewBox="0 0 40 40" aria-hidden="true">
          <circle cx="20" cy="20" r="18" />
          {score > 0 && <circle cx="20" cy="20" r="18" pathLength="100" strokeDasharray={`${(score / max) * 100} 100`} />}
        </svg>
        <b data-long={won.length > 3 || undefined}>{won}</b>
        {!small && <small dir="ltr">/{full}</small>}
      </span>
      {(about.length > 0 || best) && (
        <span className="about">{about.length > 0 ? <Dots text={about} last={best && <> {best}</>} /> : best}</span>
      )}
    </span>
  );
}
