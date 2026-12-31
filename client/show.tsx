import { useEffect, useRef, useState } from 'react';
import { isRtl } from './i18n';
import type { Phase } from './chosen';
import { calm } from './motion';
import type { Rect } from './engine';

// What follows each phase, and after how many milliseconds.
const NEXT: Record<Phase, [Phase | null, number]> = { plain: ['lift', 260], lift: ['part', 400], part: [null, 460] };
const BURST_MS = 1300;
// The card has to touch down first.
const LANDS_MS = 170;
// How long the words can be read before anything else follows, where nothing moved or somebody cut it short.
const READ_MS = 900;

// Goes through the phases once, and says when it is over. Any press, key or scroll ends it where it was going to end anyway.
export function useShow() {
  const [phase, setPhase] = useState<Phase | null>(null);
  const [burst, setBurst] = useState(false);
  const over = useRef(() => {});
  // Whether whatever still moves is to be in its place at once.
  const cut = useRef(false);
  const on = phase !== null || burst;
  const read = () => void window.setTimeout(() => over.current(), READ_MS);
  useEffect(() => {
    if (!phase) return;
    const [next, after] = NEXT[phase];
    const timer = window.setTimeout(() => {
      setPhase(next);
      setBurst(!next);
    }, after);
    return () => window.clearTimeout(timer);
  }, [phase]);
  useEffect(() => {
    if (!burst) return;
    const timer = window.setTimeout(() => {
      setBurst(false);
      over.current();
    }, BURST_MS);
    return () => window.clearTimeout(timer);
  }, [burst]);
  useEffect(() => {
    if (!on) return;
    const stop = () => {
      cut.current = true;
      setPhase(null);
      setBurst(false);
      read();
    };
    const events = ['pointerdown', 'wheel', 'touchmove', 'keydown'];
    for (const event of events) addEventListener(event, stop, { capture: true, passive: true });
    return () => {
      for (const event of events) removeEventListener(event, stop, true);
    };
  }, [on]);
  useEffect(() => () => over.current(), []);
  return {
    phase,
    burst,
    cut,
    // Every comparison that opens begins anew, and only some have something to show. Whoever waits for the last one goes on.
    start(wanted: boolean) {
      over.current();
      setPhase(wanted && !calm() ? 'plain' : null);
      setBurst(false);
    },
    play: () =>
      new Promise<void>((resolve) => {
        over.current = resolve;
        if (calm()) read();
        else setPhase('plain');
      }),
  };
}

const PIECES = 112;
const between = (from: number, to: number) => from + Math.random() * (to - from);

// Paper and ribbons thrown up from both upper corners of the card, drawn on one canvas that goes when they are down.
export function Confetti({ from, w, h }: { from: Rect; w: number; h: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current!;
    const pen = element.getContext?.('2d');
    if (!pen) return;
    const ratio = Math.min(2, devicePixelRatio);
    Object.assign(element, { width: w * ratio, height: h * ratio });
    const style = getComputedStyle(element);
    const colours = [0, 1, 2, 3, 4, 5].map((one) => style.getPropertyValue(`--chip-${one}`).trim());
    const left = isRtl() ? w - from.x - from.w : from.x;
    const pieces = Array.from({ length: PIECES }, (_, index) => {
      const side = index % 2 ? 1 : -1;
      return {
        x: left + from.w * (0.5 + side * between(0.2, 0.5)),
        y: from.y + between(0, 40),
        vx: side * between(0, 420),
        vy: between(-620, -260),
        size: between(5, 9),
        turn: between(0, 7),
        spin: between(-9, 9),
        ribbon: index % 5 === 0,
        colour: colours[index % colours.length],
      };
    });
    const began = performance.now() + LANDS_MS;
    let frame = requestAnimationFrame(function draw(now) {
      const at = (now - began) / 1000;
      const share = (now - began) / (BURST_MS - LANDS_MS);
      if (share < 1) frame = requestAnimationFrame(draw);
      pen.setTransform(ratio, 0, 0, ratio, 0, 0);
      pen.clearRect(0, 0, w, h);
      if (at < 0 || share >= 1) return;
      pen.globalAlpha = Math.min(1, (1 - share) * 3);
      for (const { x, y, vx, vy, size, turn, spin, ribbon, colour } of pieces) {
        // The air slows it down on its way out, and then it sinks.
        const slowed = (1 - Math.exp(-2.4 * at)) / 2.4;
        pen.setTransform(ratio, 0, 0, ratio, (x + vx * slowed) * ratio, (y + vy * slowed + 330 * at * at) * ratio);
        pen.rotate(turn + spin * at * (ribbon ? 0.3 : 1));
        if (ribbon) {
          pen.beginPath();
          for (let along = 0; along <= 26; along += 2) pen.lineTo(along - 13, Math.sin(along / 3.4 + at * 9) * 4);
          Object.assign(pen, { strokeStyle: colour, lineWidth: 3, lineCap: 'round', lineJoin: 'round' }).stroke();
        } else {
          // Seen from the side now and then, as paper that turns over.
          pen.scale(1, Math.cos(turn + spin * at * 1.3));
          pen.fillStyle = colour;
          pen.fillRect(-size / 2, -size * 0.7, size, size * 1.4);
        }
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      // Gives its memory back at once.
      element.width = 0;
    };
  }, []);
  return <canvas ref={canvas} className="confetti" aria-hidden="true" />;
}
