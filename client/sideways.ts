import { useRef, type PointerEvent } from 'react';
import { calm, project, Speed } from './motion';
import { isRtl } from './i18n';

const scrolls = (box: Element, axis: 'overflowX' | 'overflowY') => /auto|scroll/.test(getComputedStyle(box)[axis]);

// A table or code in notes that goes on sideways keeps the arrows and what is pushed sideways to itself.
export const goesOn = (target: Element) => {
  const box = target.closest('.md :is(pre, .wide)');
  return !!box && box.scrollWidth > box.clientWidth;
};

// A mouse has only one wheel: over something that scrolls sideways and not up and down, it goes sideways. At either end the page has it
// back, and over notes always, as they are read downwards.
export function turnWheel() {
  let last = -Infinity;
  const wheel = (event: WheelEvent) => {
    const { deltaX, deltaY, shiftKey, ctrlKey, timeStamp } = event;
    if (event.defaultPrevented || shiftKey || ctrlKey || Math.abs(deltaX) >= Math.abs(deltaY) || goesOn(event.target as Element)) return;
    const pause = timeStamp - last;
    last = timeStamp;
    for (let box = event.target as Element | null; box; box = box.parentElement) {
      if (box.scrollHeight > box.clientHeight + 1 && scrolls(box, 'overflowY')) return;
      if (box.scrollWidth <= box.clientWidth + 1 || !scrolls(box, 'overflowX')) continue;
      const left = box.scrollWidth - box.clientWidth - Math.abs(box.scrollLeft);
      if (deltaY > 0 ? left <= 1 : Math.abs(box.scrollLeft) <= 1) continue;
      event.preventDefault();
      const by = isRtl() ? -1 : 1;
      // What rests on one picture after the other goes on by one for each push, however long that is.
      if (!getComputedStyle(box).scrollSnapType?.includes('mandatory')) box.scrollBy({ left: deltaY * by, behavior: 'instant' });
      else if (pause > 120) box.scrollBy({ left: Math.sign(deltaY) * by * box.clientWidth, behavior: calm() ? 'instant' : 'smooth' });
      return;
    }
  };
  addEventListener('wheel', wheel, { passive: false });
  return () => removeEventListener('wheel', wheel);
}

// Something that scrolls sideways can be dragged with the mouse as with a finger, and what it is let go on is not clicked.
export function useGrab() {
  const held = useRef<{ x: number; from: number; moved: boolean; speed: Speed } | null>(null);
  const swallow = useRef(false);
  const end = ({ currentTarget: box, timeStamp }: PointerEvent) => {
    if (held.current?.moved && !calm()) box.scrollBy({ left: -project(held.current.speed.get(timeStamp).x), behavior: 'smooth' });
    held.current = null;
  };
  return {
    onPointerDown: ({ currentTarget: box, pointerType, button, clientX: x }: PointerEvent) => {
      swallow.current = false;
      if (pointerType !== 'mouse' || button || box.scrollWidth <= box.clientWidth) return;
      held.current = { x, from: box.scrollLeft, moved: false, speed: new Speed() };
    },
    onPointerMove: (event: PointerEvent) => {
      const { currentTarget: box, clientX: x, timeStamp, pointerId } = event;
      if (!held.current) return;
      if (!event.buttons) return end(event);
      held.current.speed.add(timeStamp, x, 0);
      if (!held.current.moved && Math.abs(x - held.current.x) < 6) return;
      if (!held.current.moved) box.setPointerCapture?.(pointerId);
      held.current.moved = swallow.current = true;
      box.scrollLeft = held.current.from + held.current.x - x;
    },
    onPointerUp: end,
    onPointerCancel: end,
    onClickCapture: (event: { stopPropagation: () => void }) => {
      if (swallow.current) event.stopPropagation();
      swallow.current = false;
    },
  };
}
