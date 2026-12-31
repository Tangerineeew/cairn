import { RESPONSE, settle, still, type Spring } from './motion';
import type { Rect } from './engine';

const mix = (from: number, to: number, share: number) => from + (to - from) * share;

// How the page is drawn on its way: 0 is where it lies on its card, as wide as that and cut off at its lower edge, and 1 fills the window.
// `radius` is that of the card, and `tall` how high the page has to be for either end.
export function pose(card: Rect, page: { w: number; h: number }, radius: number, at: number) {
  const small = card.w / page.w;
  const scale = mix(small, 1, at);
  const shown = mix(card.h / small, page.h, at);
  return {
    transform: `translate(${mix(card.x, 0, at)}px, ${mix(card.y, 0, at)}px) scale(${scale})`,
    // It is scaled along with everything else, so it is given larger.
    clipPath: `inset(0 0 calc(100% - ${shown}px) 0 round ${mix(radius, 0, at) / scale}px)`,
    tall: Math.max(page.h, card.h / small),
    // The card shows through at the end of the way.
    page: Math.min(1, Math.max(0, at / 0.3)),
  };
}

// Seconds the page takes to come through once it is there.
const FADE = 0.15;
// One page that shrinks into its card or grows out of it. It can be sent back at any moment, and keeps its speed.
export class Flight {
  private spring: Spring;
  private to: number;
  private frame = 0;
  private box = document.createElement('div');
  private page: HTMLElement | null = null;
  private shows = 0;
  private done: (() => void) | null = null;

  constructor(private host: HTMLElement, private card: HTMLElement, at: 0 | 1) {
    this.spring = { d: 0, v: 0 };
    this.to = at;
    this.box.className = 'flight';
    this.box.ariaHidden = 'true';
    // On top of the dialog, and outside it, where its styles would reach the likeness of the page.
    this.box.popover = 'manual';
    const own = document.createElement('div');
    own.className = 'deck';
    own.append(card.cloneNode(true));
    const [w, wide] = [card.offsetWidth, host.clientWidth];
    Object.assign(own.style, { width: `${w}px`, height: `${card.offsetHeight}px`, transform: `scale(${wide / w})` });
    this.box.append(own);
    // Whatever stands for the page keeps the width of the window.
    this.box.style.width = `${wide}px`;
    document.body.append(this.box);
    card.dataset.away = '';
    this.draw();
  }

  get at() {
    return this.to + this.spring.d;
  }

  // A likeness of the page as it is now, scrolled as it is. It fades in unless it was in view already, as `atOnce` says.
  carry(page: HTMLElement, atOnce = false) {
    const copy = page.cloneNode(true) as HTMLElement;
    const holder = document.createElement('div');
    holder.className = 'page-of';
    holder.style.height = `${this.host.clientHeight}px`;
    holder.append(copy);
    if (atOnce) this.shows = 1;
    this.page?.remove();
    this.page = holder;
    this.box.append(holder);
    for (const name of ['.stage', '.strip-tabs']) {
      const [from, into] = [page, copy].map((one) => one.querySelector(name));
      if (from && into) into.scrollTop = from.scrollTop;
    }
    copy.scrollTop = page.scrollTop;
    this.draw();
  }

  go(to: 0 | 1, done: () => void) {
    this.spring.d = this.at - to;
    this.to = to;
    this.done = done;
    // Above the dialog again, which may have been opened since.
    this.box.hidePopover?.();
    this.box.showPopover?.();
    cancelAnimationFrame(this.frame);
    let last = performance.now();
    const step = (now: number) => {
      // A frame that comes late does not make it jump.
      const dt = Math.min(0.032, Math.max(0, (now - last) / 1000));
      last = now;
      settle(this.spring, dt, RESPONSE);
      if (this.page) this.shows = Math.min(1, this.shows + dt / FADE);
      const there = still(this.spring, 0.002);
      if (there) this.spring = { d: 0, v: 0 };
      this.draw();
      // On its way out it waits for the page.
      if (there && (to === 0 || this.shows === 1)) {
        this.frame = 0;
        const tell = this.done;
        this.done = null;
        return tell?.();
      }
      this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }

  end() {
    cancelAnimationFrame(this.frame);
    this.box.remove();
    delete this.card.dataset.away;
  }

  private draw() {
    const { left: x, top: y, width: w, height: h } = this.card.getBoundingClientRect();
    const { clientWidth, clientHeight } = this.host;
    const radius = parseFloat(getComputedStyle(this.card).borderRadius) || 0;
    const { tall, page, ...style } = pose({ x, y, w, h }, { w: clientWidth, h: clientHeight }, radius, this.at);
    Object.assign(this.box.style, style, { height: `${tall}px` });
    // From here on what is tapped is what is seen.
    if (this.to) this.host.toggleAttribute('data-there', this.at > 0.9);
    if (this.page) this.page.style.opacity = `${page * this.shows}`;
  }
}
