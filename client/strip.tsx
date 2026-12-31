import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { cut, Icon } from './ui';
import { TypeIcon } from './booking-type';
import { bookingType } from '../shared/booking-types.cjs';
import { useGrab } from './sideways';
import { calm } from './motion';
import { isRtl } from './i18n';
import type { Listing } from './api';

// What the open tab belongs to, which is its own row of the toolbar.
export const TOOLS = 'tools';

// Every comparison that can be switched to, as the tabs of a browser. The open one has its whole name. Once they do not fit, the longest of
// the others give way first, as far as one can still tell them apart; after that they are scrolled.
type StripProps = { label: string; list: Listing[]; at: string | null; empty: string; onPick: (id: string) => void };
export function Strip({ label, list, at, empty, onPick }: StripProps) {
  const box = useRef<HTMLDivElement>(null);
  // On which sides there is more.
  const [more, setMore] = useState('');
  const measure = () => {
    const { scrollLeft, scrollWidth, clientWidth } = box.current!;
    const past = Math.abs(scrollLeft);
    setMore([past > 1 && 'before', scrollWidth - clientWidth - past > 1 && 'after'].filter(Boolean).join(' '));
    const names = box.current!.querySelectorAll('button > span > :last-child');
    for (const name of names) {
      name.toggleAttribute('data-over', name.scrollWidth > name.clientWidth);
      name.closest('button')!.style.setProperty('--own', `${name.scrollWidth}px`);
    }
  };
  const grab = useGrab();
  const reveal = (behavior: ScrollBehavior) =>
    box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior });
  // While the mouse stays among the tabs, one that was open keeps its width, so that those beside the pointer stay where they are.
  const [held, setHeld] = useState<string[]>([]);
  const inside = useRef(false);
  // Whether the open one is kept in view while the widths change.
  const follow = useRef(false);
  function pick(event: MouseEvent, id: string) {
    if (id === at) return;
    // Nothing moves for the keyboard.
    box.current!.toggleAttribute('data-glides', event.detail > 0 && !calm());
    if (inside.current && at) setHeld([...held, at]);
    onPick(id);
  }
  function leave() {
    inside.current = false;
    if (!held.length) return;
    const seen = box.current!.getBoundingClientRect();
    const tab = box.current!.querySelector('[aria-selected="true"]')?.getBoundingClientRect();
    follow.current = !!tab && tab.right > seen.left && tab.left < seen.right;
    setHeld([]);
  }
  const shown = useRef(false);
  const ids = list.map(({ id }) => id).join();
  useLayoutEffect(() => {
    follow.current = true;
    reveal(shown.current ? 'auto' : 'instant');
    shown.current = true;
  }, [at, ids]);
  useLayoutEffect(() => {
    if (box.current) measure();
  });
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const watch = new ResizeObserver((sizes) => {
      measure();
      if (follow.current || sizes.some(({ target }) => target === element)) reveal('instant');
    });
    for (const one of [element, ...element.children]) watch.observe(one);
    // The names get wider or narrower as their font arrives.
    void document.fonts?.ready.then(() => {
      if (!box.current) return;
      measure();
      reveal('instant');
    });
    return () => watch.disconnect();
  }, [ids]);
  // The arrows go from one to the next, and Enter or Space opens it, as opening takes a request.
  function keys(event: KeyboardEvent<HTMLDivElement>) {
    const all = [...event.currentTarget.querySelectorAll('button')];
    const from = all.indexOf(document.activeElement as HTMLButtonElement);
    const by = isRtl() ? -1 : 1;
    const to = { ArrowRight: from + by, ArrowLeft: from - by, Home: 0, End: -1 }[event.key];
    if (to === undefined || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    all.at(to % all.length)!.focus();
  }
  const open = list.some(({ id }) => id === at) ? at : list[0]?.id;
  // For whoever has no way to scroll sideways. The keys have their own.
  const step = (side: 'before' | 'after') => {
    const by = (side === 'after' ? 1 : -1) * (isRtl() ? -1 : 1);
    const on = () => box.current!.scrollBy({ left: by * box.current!.clientWidth * 0.7, behavior: calm() ? 'instant' : 'smooth' });
    return (
      more.includes(side) && (
        <button
          type="button"
          className={`strip-step ${side}`}
          tabIndex={-1}
          aria-hidden="true"
          onMouseDown={(event) => event.preventDefault()}
          onClick={on}
        >
          <Icon name={side === 'after' ? 'next' : 'back'} />
        </button>
      )
    );
  };
  if (!list.length) return <p className="sub grow">{empty}</p>;
  return (
    <div className="strip-box">
      <div
        ref={box}
        className="strip-tabs"
        role="tablist"
        aria-label={label}
        data-more={more || undefined}
        onScroll={measure}
        onKeyDown={keys}
        onPointerEnter={({ pointerType }) => (inside.current = pointerType === 'mouse')}
        onPointerLeave={leave}
        {...grab}
      >
        {list.map(({ id, title, type }) => (
          <button
            type="button"
            role="tab"
            key={id}
            aria-selected={id === at}
            aria-controls={id === at ? TOOLS : undefined}
            tabIndex={id === open ? 0 : -1}
            data-whole={id === at || held.includes(id) || undefined}
            onClick={(event) => pick(event, id)}
          >
            <span {...cut(title)}>
              <TypeIcon type={bookingType(type)} />
              <span data-name={title}>{title}</span>
            </span>
          </button>
        ))}
      </div>
      {step('before')}
      {step('after')}
    </div>
  );
}
