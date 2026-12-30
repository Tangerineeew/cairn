import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type MouseEvent } from 'react';

type Point = { x: number; y: number };
// How far it is from its place, and where in its width it was taken.
type Held = Point & { key: string; grab: number; width: number };
// `grab` is where in it the pointer took it, `at` where the pointer is in the window, `end` how far the form scrolls without it.
type Press = { key: string; pointer: number; grab: Point; from: Point; at: Point; end: number; timer: number; lifted: boolean };
type Handlers = {
  // Where the pointer is by now, from the corner of the list, as often as it moves or the list scrolls under it.
  track: (key: string, at: Point) => void;
  lift?: (key: string) => void;
  drop?: (key: string) => void;
  // Taken back with Escape, or by the system: all is to be as it was.
  cancel: (key: string) => void;
};

// Taken while it glides, it is to follow the hand and nothing else.
const still = (item: HTMLElement) => item.getAnimations?.().forEach((one) => one.cancel());

// Carries what has a `data-key` in a list, by what `handle` selects in it. A mouse takes one at once; a finger scrolls the form until it
// has rested, unless it is on a grip, which is there for nothing else.
export function useCarrying<T extends HTMLElement = HTMLUListElement>(handle: string, handlers: Handlers) {
  const ref = useRef<T>(null);
  const [held, setHeld] = useState<Held | null>(null);
  const press = useRef<Press | null>(null);
  const places = useRef(new Map<string, Point>());
  const dropped = useRef(false);
  const now = useRef(handlers);
  now.current = handlers;
  // Its own, not those of a list inside one of them.
  const scrollerOf = () => ref.current!.closest('.body');
  const items = () =>
    [...ref.current!.querySelectorAll<HTMLElement>('[data-key]')].filter((item) => {
      const outer = item.parentElement!.closest('[data-key]');
      return !outer || !ref.current!.contains(outer);
    });

  // Once the order changes, or which of them stand together, each glides from where it was seen last, and so does what is let go.
  const order = useRef('');
  const loose = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    const before = places.current;
    const next = items()
      .map((item, at, all) => `${item.parentElement === all[at - 1]?.parentElement ? ' ' : '\n'}${item.dataset.key}`)
      .join('');
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const same = next === order.current;
    order.current = next;
    places.current = new Map(
      items().map((item) => {
        const { offsetLeft: x, offsetTop: y } = item;
        const key = item.dataset.key!;
        const lifted = held?.key === key;
        const from = before.get(key);
        if (from && !lifted && !calm && (!same || key === loose.current) && (from.x !== x || from.y !== y)) {
          // One still on its way goes on from where it is seen.
          const [dx = 0, dy = 0] = getComputedStyle(item).translate?.split(' ').map((one) => parseFloat(one) || 0) ?? [];
          still(item);
          item.animate?.({ translate: [`${from.x + dx - x}px ${from.y + dy - y}px`, '0 0'] }, { duration: 200, easing: 'ease-out' });
        }
        return [key, lifted ? { x: x + held.x, y: y + held.y } : { x, y }];
      }),
    );
    loose.current = held?.key;
  });
  useEffect(() => {
    const list = ref.current!;
    const claim = (event: TouchEvent) => press.current?.lifted && event.cancelable && event.preventDefault();
    list.addEventListener('touchmove', claim, { passive: false });
    return () => list.removeEventListener('touchmove', claim);
  }, []);

  function follow() {
    const { key, at, grab } = press.current!;
    const item = items().find(({ dataset }) => dataset.key === key);
    // Somebody else may have taken it out meanwhile.
    if (!item) return end(true);
    // From inside its border, as the places of what is in it are.
    const { clientLeft, clientTop } = ref.current!;
    const box = ref.current!.getBoundingClientRect();
    const point = { x: at.x - box.left - clientLeft, y: at.y - box.top - clientTop };
    setHeld({ key, x: point.x - grab.x - item.offsetLeft, y: point.y - grab.y - item.offsetTop, grab: grab.x, width: item.offsetWidth });
    now.current.track(key, point);
  }
  function lift() {
    const { pointer, key } = press.current!;
    press.current!.lifted = true;
    ref.current!.setPointerCapture?.(pointer);
    const item = items().find(({ dataset }) => dataset.key === key);
    if (item) still(item);
    now.current.lift?.(key);
    follow();
  }
  function end(back: boolean) {
    const { timer, lifted, key } = press.current ?? {};
    window.clearTimeout(timer);
    // The click that ends a drag presses nothing.
    dropped.current = !!lifted;
    window.setTimeout(() => (dropped.current = false));
    press.current = null;
    if (!lifted) return;
    setHeld(null);
    if (back) now.current.cancel(key!);
    else now.current.drop?.(key!);
  }
  const lifted = !!held;
  useEffect(() => {
    if (!lifted) return;
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      end(true);
    };
    document.addEventListener('keydown', key, true);
    // Near an edge of what scrolls, the list moves on, faster the nearer it is.
    const scroller = scrollerOf();
    let frame = 0;
    const scroll = () => {
      frame = requestAnimationFrame(scroll);
      if (!press.current || !scroller || scroller.scrollHeight <= scroller.clientHeight) return;
      const { top, bottom } = scroller.getBoundingClientRect();
      const { y } = press.current.at;
      const zone = Math.min(56, (bottom - top) / 4);
      const by = Math.max(0, y - bottom + zone) - Math.max(0, top + zone - y);
      const was = scroller.scrollTop;
      // What is carried past the end would make the form longer and longer.
      if (by) scroller.scrollTop = Math.min(press.current.end, was + Math.sign(by) * Math.ceil(Math.min(Math.abs(by), zone) / 6));
      if (scroller.scrollTop !== was) follow();
    };
    frame = requestAnimationFrame(scroll);
    return () => {
      document.removeEventListener('keydown', key, true);
      cancelAnimationFrame(frame);
    };
  }, [lifted]);
  return {
    held,
    items,
    list: {
      ref,
      onPointerDown(event: ReactPointerEvent) {
        const grip = (event.target as Element).closest(handle);
        const item = grip?.closest<HTMLElement>('[data-key]');
        if (!grip || !item || !ref.current!.contains(item) || event.button || !event.isPrimary) return;
        const rests = event.pointerType !== 'mouse' && getComputedStyle(grip).touchAction !== 'none';
        const at = { x: event.clientX, y: event.clientY };
        const { left, top } = item.getBoundingClientRect();
        const { scrollHeight = 0, clientHeight = 0 } = scrollerOf() ?? {};
        press.current = {
          key: item.dataset.key!,
          pointer: event.pointerId,
          grab: { x: at.x - left, y: at.y - top },
          from: at,
          at,
          end: scrollHeight - clientHeight,
          timer: rests ? window.setTimeout(lift, 300) : 0,
          lifted: false,
        };
      },
      onPointerMove(event: ReactPointerEvent) {
        const own = press.current;
        if (!own || own.pointer !== event.pointerId) return;
        own.at = { x: event.clientX, y: event.clientY };
        if (own.lifted) return follow();
        if (Math.hypot(own.at.x - own.from.x, own.at.y - own.from.y) < 6) return;
        if (own.timer) end(true);
        else lift();
      },
      onPointerUp: () => end(false),
      onPointerCancel: () => end(true),
      onClickCapture(event: MouseEvent) {
        if (!dropped.current) return;
        event.preventDefault();
        event.stopPropagation();
      },
    },
  };
}

// Sorts the list while one is carried through it: it takes the place of whatever it is over.
export function useSorting(keys: string[], move: (key: string, to: number) => void, handle: string) {
  const start = useRef(0);
  const last = useRef<string | undefined>(undefined);
  const { held, items, list } = useCarrying(handle, {
    lift(key) {
      start.current = keys.indexOf(key);
      last.current = undefined;
    },
    track(key, { x, y }) {
      const over = items().find(
        ({ offsetLeft: left, offsetTop: top, offsetWidth: width, offsetHeight: height }) =>
          x > left && x < left + width && y > top && y < top + height,
      )?.dataset.key;
      // A wide one that took the place of a narrow one may still have the pointer over that, and does not go back for it.
      if (over && over !== key && over !== last.current) move(key, keys.indexOf(over));
      last.current = over === key ? undefined : over;
    },
    cancel: (key) => move(key, start.current),
  });
  return { held, list };
}
