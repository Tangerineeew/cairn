import { KEYS, project, RESPONSE, settle, still, UNITS, type Box, type Key, type Spring } from './motion';

export type View = 'overview' | 'details' | 'compare' | 'archive';
export type Rect = { x: number; y: number; w: number; h: number };
type Layout = {
  view: View;
  phone: boolean;
  rtl: boolean;
  w: number;
  h: number;
  wide: number;
  // Where the grid of the overview starts, and how wide it is.
  area: { x: number; y: number; w: number };
  // The candidates in their order, the archive with the latest first, what is compared, and what is open.
  row: string[];
  archived: string[];
  compared: string[];
  at: string | null;
};
// A lifted card takes the rest of the selection along, and in a comparison it makes room for itself at a slot.
type Held = { ids: string[]; px: number; py: number; gx: number; gy: number; slot: number | null };
type Offset = Record<Key, Spring>;

export const BAR = 52;
// The name and price under the picture, the same in every view.
export const LABEL = 66;
// Only the name, above the rows of a comparison.
export const NAME = 26;
const RATIO = 1.42;
// The height of the buttons that turn the stack, large enough for a finger.
const PAGER = 44;
// How close to the basket counts as over it.
const NEAR = 64;
// The least width of a long card in a comparison.
const LONG = 236;
// This many go round without an end, and as many as this are seen on either side.
export const REACH = 3;
export const goesRound = (count: number) => count >= REACH;
const NOTHING: Layout = {
  view: 'overview',
  phone: false,
  rtl: false,
  w: 0,
  h: 0,
  wide: 0,
  area: { x: 0, y: 0, w: 0 },
  row: [],
  archived: [],
  compared: [],
  at: null,
};
// A comparison is read down its rows where its cards would be too narrow to read side by side, or too short.
export const readsDown = (w: number, h: number, count: number) => h < 460 || w < 32 + Math.min(count, 3) * LONG;
export function moved(ids: string[], id: string, to: number) {
  const rest = ids.filter((other) => other !== id);
  return [...rest.slice(0, to), id, ...rest.slice(to)];
}
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (value: number, least = 0, most = 1) => Math.max(least, Math.min(most, value));
const card = (box: Rect & Partial<Box>): Box => ({ p: box.h - LABEL, s: 1, r: 0, m: 0, n: 0, o: 1, z: 20, ...box });
// What stands still does so on whole pixels, or its words and pictures would be smeared over two.
const whole = <T extends Rect>(box: T): T => {
  const [x, y] = [Math.round(box.x), Math.round(box.y)];
  return { ...box, x, y, w: Math.round(box.x + box.w) - x, h: Math.round(box.y + box.h) - y };
};
// Small, in the middle of this place.
const within = ({ w, h }: Box, place: Rect, s: number) => ({
  s,
  x: place.x + (place.w - w * s) / 2,
  y: place.y + (place.h - h * s) / 2,
});
// Up and down again within one step, almost straight both ways, so the card under a hand keeps up with it.
const arc = (part: number) => (1.007 - Math.hypot(2 * part - 1, 0.12)) / 0.887;

// Lays out and moves the cards. Positions run from the inline start; only `draw` knows which side that is.
export class Engine {
  layout = NOTHING;
  held: Held | null = null;
  // How far the stack in the details is turned past the open card, in cards, and whether a hand is on it.
  turn: Spring = { d: 0, v: 0 };
  turning = false;
  // Set when a card is let go, so it leaves with the speed of the hand.
  thrown: { id: string; x: number; y: number } | null = null;
  elements = new Map<string, HTMLElement>();
  offsets = new Map<string, Offset>();
  stage: HTMLElement | null = null;
  lay: HTMLElement | null = null;
  // How far the overview was scrolled when it was left, where the selection lies in its pile, and where the basket stands.
  saved = 0;
  pile: Rect | null = null;
  basket: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private response = RESPONSE;
  private frame = 0;
  private last = 0;
  private drawn = new Map<string, string>();

  get top() {
    return this.stage?.scrollTop ?? 0;
  }
  get left() {
    return Math.abs(this.stage?.scrollLeft ?? 0);
  }
  // Where a card may be let go: near the basket, or on the band along the bottom.
  get zone(): Rect {
    const { w, h, view } = this.layout;
    if (view === 'archive' || view === 'compare') return { x: 12, y: h - 92, w: w - 24, h: 80 };
    const { basket } = this;
    return { x: basket.x - NEAR, y: basket.y - NEAR, w: basket.w + 2 * NEAR, h: basket.h + 2 * NEAR };
  }

  // How much of the next cards shows past the open one: above it only their picture, below it their name and price as well.
  private get reach() {
    const { w, h, phone, wide } = this.layout;
    if (phone) return { before: 17, after: h < 600 ? 40 : 52, fall: 0.45 };
    const beside = (w - this.open.w) / 2 - 20;
    return {
      before: Math.min(130 + wide * 50, beside / 2.31),
      after: Math.min(130 + wide * 50, beside / 2.31),
      fall: 0.75,
    };
  }
  get open(): Rect {
    const { w, h, phone, wide } = this.layout;
    if (phone) return whole({ x: 18, y: BAR + 30, w: w - 36, h: h - BAR - 30 - this.below - PAGER - 6 });
    const room = h - BAR - 6 - this.below - PAGER - 6;
    const height = Math.min(room, 640 + wide * 360);
    const width = Math.min(height * 0.81, w - 160);
    return whole({ x: (w - width) / 2, y: BAR + 6 + (room - height) / 3, w: width, h: height });
  }
  // From the open card, past what shows of the others on a phone, to the buttons that turn the stack.
  private get below() {
    if (!this.layout.phone) return 10;
    const { after, fall } = this.reach;
    return (after * (1 - fall ** REACH)) / (1 - fall) + 6;
  }
  get pager() {
    return Math.round(this.open.y + this.open.h + this.below);
  }
  // The details come up over the lower part of the open card.
  get leaf() {
    return Math.round(this.open.h * (this.layout.phone ? 0.68 : 0.62));
  }
  // Seen from the open card: how far the centre of one that is this many places on lies from it.
  private shift(far: number) {
    const { phone } = this.layout;
    const { before, after, fall } = this.reach;
    const size = phone ? this.open.h : this.open.w;
    const [reach, away] = [far < 0 ? before : after, Math.abs(far)];
    const tucked = (size * (1 - this.scale(far))) / 2 + (reach * (1 - fall ** away)) / (1 - fall);
    // On its way behind the stack a card first slides clear of it, so it never passes through another.
    const aside = away < 1 ? (Math.max(0, size * 0.94 - reach) / 2) * arc(away) : 0;
    return Math.sign(far) * (tucked + aside);
  }
  private scale(far: number) {
    return 1 - (this.layout.phone ? 0.06 : 0.09) * Math.min(4, Math.abs(far));
  }
  // The way a hand goes for one card, so that the card stays under it.
  get stride() {
    return this.shift(0.02) / 0.02;
  }
  get round() {
    return goesRound(this.layout.row.length);
  }
  private away(index: number) {
    const { row, at } = this.layout;
    const far = index - row.indexOf(at!) - this.turn.d;
    const count = row.length;
    return this.round ? ((((far + count / 2) % count) + count) % count) - count / 2 : far;
  }
  // Without a round the first and the last one give way a little and come back.
  turnTo(d: number) {
    const [first, last] = this.ends;
    const limit = this.round ? d : clamp(d, first, last);
    this.turn = { d: limit + (d - limit) * 0.3, v: 0 };
    this.turning = true;
    this.run();
  }
  private get ends() {
    const { row, at } = this.layout;
    return [-row.indexOf(at!), row.length - 1 - row.indexOf(at!)];
  }
  // Lets go at this many pixels a second, and says how many cards on it will stop: a short push is enough for the next.
  release(speed: number) {
    const v = -speed / this.stride;
    const heading = clamp(this.turn.d + project(v), this.turn.d - REACH, this.turn.d + REACH);
    const steps = Math.abs(heading) < 1 ? Math.round(heading * 4) && Math.sign(heading) : Math.round(heading);
    this.turn = calm() ? { d: steps && this.turn.d, v: 0 } : { d: this.turn.d, v };
    this.turning = false;
    this.run();
    return this.round ? steps : clamp(steps, ...(this.ends as [number, number]));
  }
  private stacked(far: number): Box {
    const { phone, row } = this.layout;
    const { open } = this;
    const away = Math.abs(far);
    const s = this.scale(far);
    const [x, y] = phone ? [0, this.shift(far)] : [this.shift(far), 0];
    const n = clamp(1 - away * 1.6);
    return card({
      x: open.x + (open.w * (1 - s)) / 2 + x,
      y: open.y + (open.h * (1 - s)) / 2 + y + this.top,
      w: open.w,
      h: open.h,
      p: open.h - LABEL - n * (this.leaf - LABEL),
      s,
      n,
      m: Math.min(REACH, away) / REACH,
      // The one opposite changes sides unseen.
      o: Math.min(clamp((REACH + 0.5 - away) * 2), this.round ? clamp((row.length / 2 - away) * 2) : 1),
      z: 100 - Math.round(away * 10),
    });
  }

  get rows() {
    const { w, h, compared } = this.layout;
    return readsDown(w, h, compared.length);
  }
  // Above the rows the compared cards stand small beside each other, and overlap once there are too many of them.
  get head() {
    const { h, wide } = this.layout;
    return Math.round(this.rows ? this.columns.w * 0.62 + NAME : clamp(h * 0.27, 150, 210 + wide * 60));
  }
  // Long cards side by side. When not all of them fit, the last one in sight is cut off, which says that there is more.
  get columns() {
    const { w, compared, wide } = this.layout;
    const count = Math.max(1, compared.length);
    if (this.rows) {
      const [gap, room] = [8, w - 24];
      const size = clamp((room + gap) / count - gap, 64, 116);
      const each = Math.min(size + gap, (room - size) / Math.max(1, count - 1));
      return { gap: 0, width: w, left: (w - size - each * (count - 1)) / 2, each, w: size };
    }
    const gap = 16;
    const room = w - 32;
    const each = Math.max(LONG, Math.min(room / count, 348 + wide * 70));
    const width = count * each;
    return { gap, width, left: Math.max((w - width) / 2, (w - room) / 2), each, w: each - gap };
  }
  get tall() {
    const table = (this.lay?.firstElementChild as HTMLElement | null)?.offsetHeight ?? 0;
    return this.rows ? this.head : Math.min(this.layout.h - BAR - 16, this.head + table + 2);
  }
  // What is written on the long cards goes from below their label down to their end; the rows take all that is left below the small ones.
  fit() {
    if (!this.lay) return;
    const { left, width, gap } = this.columns;
    this.lay.style.setProperty('--gap', `${gap}px`);
    const from = BAR + 4 + this.head;
    const [start, top, height] = this.rows
      ? [0, from + 8, this.layout.h - from - 8]
      : [left, from, this.tall - this.head - 1];
    const place = { insetInlineStart: start, width, top: top + this.top, height };
    for (const [key, value] of Object.entries(place)) Object.assign(this.lay.style, { [key]: `${value}px` });
  }
  private column(index: number) {
    const { left, each, gap } = this.columns;
    return left + index * each + gap / 2;
  }
  slotAt(px: number) {
    const { left, each } = this.columns;
    return clamp(Math.floor((px + this.left - left) / each), 0, this.layout.compared.length - 1);
  }

  private grid(count: number, archive: boolean) {
    const { phone, wide, area } = this.layout;
    const gap = phone ? 12 : 20;
    const least = phone ? 140 : 188 + wide * 50;
    const across = Math.max(1, Math.floor((area.w + gap) / (least + gap)));
    const w = (area.w - (across - 1) * gap) / across;
    const h = w * RATIO + (archive ? (phone ? 122 : 106) : 0);
    // Room above the first row for the ones that are raised.
    const y = archive ? BAR + 8 : area.y + 8;
    return { gap, across, w, h, y, bottom: y + Math.ceil(count / across) * (h + gap) };
  }
  private *cells(ids: string[], archive = false) {
    const { gap, across, w, h, y } = this.grid(ids.length, archive);
    for (const [index, id] of ids.entries())
      yield [
        id,
        card({
          ...whole({
            x: this.layout.area.x + (index % across) * (w + gap),
            y: y + Math.floor(index / across) * (h + gap),
            w,
            h,
          }),
          p: Math.round(w * RATIO) - LABEL,
          z: 20 + index,
        }),
      ] as const;
  }
  // Room below the last row for what floats over the bottom.
  get extent() {
    const { view, row, archived } = this.layout;
    const archive = view === 'archive';
    return this.grid((archive ? archived : row).length, archive).bottom + (archive ? 24 : 120);
  }

  boxes() {
    const { view, row, archived, compared, at } = this.layout;
    const { top, basket } = this;
    const boxes = new Map<string, Box>();
    // Outside the overview, whatever is not shown waits unseen where it was, so only what is chosen moves.
    for (const [id, box] of this.cells(row))
      boxes.set(id, view === 'overview' ? box : { ...box, y: box.y - this.saved + top, o: 0 });
    if (view === 'archive') for (const [id, box] of this.cells(archived, true)) boxes.set(id, box);
    else {
      // An archived card lies unseen in the basket, and passes over the others on its way there.
      const { w } = this.grid(row.length, false);
      const full = card({ x: 0, y: 0, w, h: w * RATIO, p: w * RATIO - LABEL, o: 0, z: 150 });
      const small = within(full, basket, (basket.w * 0.4) / w);
      for (const id of archived) boxes.set(id, { ...full, ...small, y: small.y + top });
    }
    if (view === 'details' && at)
      for (const [index, id] of row.entries()) {
        const box = this.stacked(this.away(index));
        if (box.o) boxes.set(id, box);
      }
    if (view === 'compare') {
      const { w } = this.columns;
      const [id, slot] = [this.held?.ids[0], this.held?.slot ?? null];
      const order = slot === null ? compared : moved(compared, id!, slot);
      const { head, tall, rows } = this;
      for (const [index, id] of order.entries())
        boxes.set(
          id,
          card({
            ...whole({ x: this.column(index), y: BAR + 4 + top, w, h: tall }),
            p: head - (rows ? NAME : LABEL),
            z: 60 + index,
          }),
        );
    }
    if (this.held) this.follow(boxes, this.held);
    return boxes;
  }
  // What is lifted is an ordinary card again, with the rest of the selection staggered behind it.
  private follow(boxes: Map<string, Box>, { ids, px, py, gx, gy }: Held) {
    const from = boxes.get(ids[0]);
    if (!from) return;
    const small = this.layout.view === 'compare' && this.rows;
    const w = Math.min(from.w, this.layout.w * 0.4, 190);
    const h = small ? from.h : w * RATIO;
    for (const [index, id] of ids.entries())
      boxes.set(
        id,
        card({
          x: px + this.left - gx * w + Math.min(index, 4) * 7,
          y: py + this.top - gy * h + Math.min(index, 4) * 3,
          w,
          h,
          p: small ? from.p : h - LABEL,
          r: 3 + Math.min(index, 4) * 4,
          o: index < 5 ? 1 : 0,
          z: 900 - index,
        }),
      );
  }

  shown() {
    const boxes = this.boxes();
    for (const [id, offset] of this.offsets) {
      const box = boxes.get(id);
      if (box) for (const key of KEYS) box[key] += offset[key].d;
    }
    return boxes;
  }
  // Everything may change in here; what was on screen a moment ago is where each card starts from.
  change(edit: () => void, response = RESPONSE) {
    const before = this.shown();
    const { top, left } = this;
    const { layout: old, held } = this;
    edit();
    this.response = response;
    this.fit();
    const { view, row, at, compared } = this.layout;
    const same = old.view === 'details' && view === 'details' && old.row.join() === row.join() && held === this.held;
    if (same && old.at !== at) {
      // The whole stack turns, however many cards it goes on, instead of each card finding its own way.
      let steps = row.indexOf(at!) - row.indexOf(old.at!);
      if (this.round) steps -= row.length * Math.round((steps - this.turn.d) / row.length);
      this.turn.d = calm() ? 0 : this.turn.d - steps;
    }
    if (same) return this.run();
    this.turn = { d: 0, v: 0 };
    this.turning = false;
    if (old.view === 'overview' && view === 'compare')
      for (const id of compared) {
        const was = before.get(id)!;
        if (!this.pile) continue;
        const small = within(was, this.pile, this.pile.w / was.w);
        before.set(id, { ...was, ...small, y: small.y + top });
      }
    const scrolled = [this.left - left, this.top - top];
    for (const [id, box] of this.boxes()) {
      const was = before.get(id);
      const old = this.offsets.get(id);
      this.offsets.delete(id);
      // What stays out of sight has no way to go.
      if (!was || calm() || (was.o <= 0 && box.o <= 0)) continue;
      was.x += scrolled[0];
      was.y += scrolled[1];
      if (!old && KEYS.every((key) => was[key] === box[key])) continue;
      const offset = Object.fromEntries(
        KEYS.map((key) => [key, { d: was[key] - box[key], v: old?.[key].v ?? 0 }]),
      ) as Offset;
      if (this.thrown?.id === id) {
        offset.x.v = this.thrown.x;
        offset.y.v = this.thrown.y;
      }
      this.offsets.set(id, offset);
    }
    this.thrown = null;
    this.run();
  }
  // The first time a comparison opens, its cards move from one stack to their places.
  arrive() {
    if (calm()) return;
    const { w, h, row } = this.layout;
    for (const [id, box] of this.boxes()) {
      const index = row.indexOf(id);
      if (index < 0) continue;
      const still = { d: 0, v: 0 };
      this.offsets.set(id, {
        ...(Object.fromEntries(KEYS.map((key) => [key, { ...still }])) as Offset),
        x: { d: (w - box.w) / 2 + (index % 5) * 5 - box.x, v: 0 },
        y: { d: h * 0.55 - box.h / 2 + this.top - (index % 5) * 2 - box.y, v: 0 },
        r: { d: ((index * 7) % 11) - 5, v: 0 },
      });
    }
    this.response = RESPONSE * 1.5;
    this.run();
  }

  run() {
    if (this.frame) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame((at) => this.tick(at));
  }
  private tick(at: number) {
    this.frame = 0;
    const dt = Math.min(0.05, Math.max(0, at - this.last) / 1000);
    this.last = at;
    for (const [id, offset] of this.offsets) {
      for (const key of KEYS) settle(offset[key], dt, this.response);
      if (KEYS.every((key) => still(offset[key], UNITS[key]))) this.offsets.delete(id);
    }
    if (!this.turning && this.turn.d) {
      settle(this.turn, dt, this.response);
      if (still(this.turn, 0.001)) this.turn = { d: 0, v: 0 };
    }
    this.draw();
    if (this.offsets.size || (this.turn.d && !this.turning)) this.run();
  }
  draw() {
    const { rtl, view, compared, archived } = this.layout;
    const side = rtl ? -1 : 1;
    const shown = this.shown();
    for (const [id, { x, y, w, h, p, s, r, m, n, o, z }] of shown) {
      const element = this.elements.get(id);
      if (!element) continue;
      const seen = clamp(o);
      // One that is on its way back to a smaller place stays above the others until it is there.
      const above = (this.offsets.get(id)?.w.d ?? 0) > 1 && z < 60 ? 100 : 0;
      // A layer of its own keeps showing what was painted when it was made, so a card that has arrived has none and stays sharp.
      const moving = this.offsets.has(id) || this.held?.ids.includes(id) || (view === 'details' && this.turn.d);
      const start = x - (w * (1 - s)) / 2;
      const down = y - (h * (1 - s)) / 2;
      const style = [
        // One that is out of sight would still give the page something to scroll to.
        `transform:translate(${(start * side).toFixed(2)}px,${(seen && down).toFixed(2)}px) scale(${s.toFixed(4)}) rotate(${(r * side).toFixed(2)}deg)`,
        ...(moving ? ['will-change:transform'] : []),
        `width:${Math.max(1, w).toFixed(2)}px`,
        `height:${Math.max(1, h).toFixed(2)}px`,
        `--photo:${Math.max(0, p).toFixed(2)}px`,
        `--shade-of:${clamp(m).toFixed(3)}`,
        `--out:${clamp(n).toFixed(3)}`,
        `--leaf-seen:${n > 0.002 ? 'visible' : 'hidden'}`,
        // Stays solid for most of the way out, and all the way into the basket, which hides it.
        `opacity:${(archived.includes(id) ? Math.ceil(seen) : seen ** 0.4).toFixed(3)}`,
        `visibility:${seen ? 'visible' : 'hidden'}`,
        `z-index:${z + above}`,
      ].join(';');
      if (this.drawn.get(id) === style && element.style.length) continue;
      this.drawn.set(id, style);
      element.style.cssText = style;
    }
    if (view !== 'compare' || !this.lay || this.rows) return;
    // What is written on a long card moves along with it, and shows once the card has its full length.
    for (const [index, id] of compared.entries()) {
      const { x, h } = shown.get(id)!;
      const lifted = this.held?.ids[0] === id;
      this.lay.style.setProperty(`--x-${id}`, `${((x - this.column(index)) * side).toFixed(2)}px`);
      this.lay.style.setProperty(`--o-${id}`, lifted ? '0' : clamp(1.2 - Math.abs(this.tall - h) / 90).toFixed(3));
    }
  }
}
