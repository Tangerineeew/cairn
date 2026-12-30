import { useId, useLayoutEffect, useRef, type PointerEvent, type ReactNode } from 'react';
import { Icon, type IconName } from './ui';
import { project, settle, Speed, still, type Spring } from './motion';

const SECONDS = 0.3;
// How far the hand goes before it is pulling, not pressing.
const SLOP = 5;

// A bar on top of the buttons of a dialog that is pressed or pulled up. What comes with it lies over the form, which stays as it is.
export function Drawer({
  label,
  icon,
  open,
  onOpen,
  says,
  children,
}: {
  label: string;
  icon: IconName;
  open: boolean;
  onOpen: (open: boolean) => void;
  // What came of it. It stays on the bar when the drawer is closed, and is read out as soon as it changes.
  says?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  // How far it is out, and how far that is from where it is going.
  const out = useRef(0);
  const frame = useRef(0);
  const thrown = useRef(0);
  const held = useRef<{ y: number; from: number; speed: Speed; pulled: boolean } | null>(null);
  const pulled = useRef(false);
  const draw = (height: number) => {
    out.current = height;
    inner.current!.style.height = `${height}px`;
  };
  const full = () => inner.current!.scrollHeight;
  function travel(to: boolean) {
    cancelAnimationFrame(frame.current);
    const { style } = inner.current!;
    const goal = to ? full() : 0;
    const spring: Spring = { d: out.current - goal, v: thrown.current };
    thrown.current = 0;
    // Once it is out it is as high as what is in it, whatever that becomes.
    const rest = () => {
      draw(goal);
      style.height = to ? 'auto' : '0px';
    };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return rest();
    let last = performance.now();
    const step = (now: number) => {
      settle(spring, Math.min(0.032, (now - last) / 1000), SECONDS);
      last = now;
      if (still(spring, 0.5)) return rest();
      draw(Math.max(0, goal + spring.d));
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  }
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) first.current = false;
    else travel(open);
    // A field that has the focus would raise the keyboard of a phone and cover what has just come up.
    if (open && !pulled.current && !matchMedia('(pointer: coarse)').matches) inner.current!.querySelector<HTMLElement>('input, textarea')?.focus();
    if (!open && inner.current!.contains(document.activeElement)) root.current!.querySelector('button')!.focus();
  }, [open]);
  useLayoutEffect(() => () => cancelAnimationFrame(frame.current), []);

  function drop(event: PointerEvent, cancelled = false) {
    const hand = held.current;
    held.current = null;
    if (!hand?.pulled) return cancelled ? travel(open) : undefined;
    // Up is out.
    thrown.current = cancelled ? 0 : -hand.speed.get(event.timeStamp).y;
    const to = cancelled ? open : out.current + project(thrown.current) > full() / 2;
    pulled.current = true;
    // The click that follows is still part of the pull.
    window.setTimeout(() => (pulled.current = false));
    if (to === open) travel(open);
    else onOpen(to);
  }
  return (
    <div className="drawer" ref={root} data-open={open || undefined}>
      <div className="panel-up">
        <div
          className="pull"
          onPointerDown={(event) => {
            if (event.button || !event.isPrimary) return;
            // One that is still moving is caught where it is.
            cancelAnimationFrame(frame.current);
            out.current = inner.current!.offsetHeight;
            held.current = { y: event.clientY, from: out.current, speed: new Speed(), pulled: false };
            held.current.speed.add(event.timeStamp, 0, event.clientY);
          }}
          onPointerMove={(event) => {
            const hand = held.current;
            if (!hand) return;
            if (!hand.pulled && Math.abs(event.clientY - hand.y) < SLOP) return;
            if (!hand.pulled) event.currentTarget.setPointerCapture?.(event.pointerId);
            hand.pulled = true;
            hand.speed.add(event.timeStamp, 0, event.clientY);
            const [height, most] = [hand.from + hand.y - event.clientY, full()];
            // Past its end it follows less and less.
            draw(Math.max(0, height > most ? most + Math.sqrt(height - most) : height));
          }}
          onPointerUp={(event) => drop(event)}
          onPointerCancel={(event) => drop(event, true)}
        >
          <button type="button" aria-expanded={open} aria-controls={id} onClick={() => !pulled.current && onOpen(!open)}>
            <Icon name={icon} />
            {label}
          </button>
          <span className={open ? 'hide' : 'says'} role="status">
            {says}
          </span>
          <Icon name="up" />
        </div>
        <div className="inside" id={id} ref={inner} inert={!open} style={{ height: 0 }}>
          <div>{children}</div>
        </div>
      </div>
    </div>
  );
}
