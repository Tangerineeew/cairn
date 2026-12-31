import { divide, RATIO, type Phase } from './chosen';
import { calm, KEYS, project, RESPONSE, settle, still, UNITS, type Box, type Key, type Spring } from './motion';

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
  // How high what stands above the cards of the archive is.
  lead: number;
  // The candidates in their order, the archive with the latest first, what is compared, and what is open.
  row: string[];
  // Those the row begins with because they were chosen, once they stand apart from the others, and which of them is in front.
  chosen: string[];
  front: string | null;
  // While what was chosen is shown, how far that is, and which card it is about.
  phase: Phase | null;
  raised: string | null;
  // How high the line above the cards is, and what is kept free along the bottom of the window.
  ahead: number;
  ledge: number;
  // How high what the cards that stand out say below their name and price is at most.
  about: number;
  archived: string[];
  compared: string[];
  at: string | null;
};
// A lifted card takes the rest of the selection along, and makes room for itself at a slot where it can be let go.
type Held = { ids: string[]; px: number; py: number; gx: number; gy: number; slot: number | null };
type Offset = Record<Key, Spring>;
// Cards one behind the other around the one `at` the front, which lies `open`. `down` they go upright, `shrink` by this much each, and
// `before` and `after` are what shows of the next ones, less by `fall` each time. `low` is what each keeps free below its picture, `leaf`
// what the one in front does if that is more, and `turn` how far they are turned.
type Stack = {
  ids: string[];
  at: string | null;
  open: Rect;
  down: boolean;
  shrink: number;
  before: number;
  after: number;
  fall: number;
  low: number;
  leaf?: number;
  turn: number;
};

export const BAR = 52;
// The name and price under the picture, the same in every view.
export const LABEL = 66;
// Only the name, above the rows of a comparison.
export const NAME = 26;
// The height of the buttons that turn the stack, large enough for a finger.
const PAGER = 44;
// How close to the basket counts as over it.
const NEAR = 64;
// How much room the basket, or the button TREK floats in the other corner, needs beside the cards, and what the bottom keeps free where
// there is less.
export const BASKET = 80;
export const LEDGE = 72;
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
  lead: 0,
  row: [],
  chosen: [],
  front: null,
  phase: null,
  raised: null,
  ahead: 0,
  ledge: 0,
  about: 0,
  archived: [],
  compared: [],
  at: null,
};
// A comparison is read down its rows where its cards would be too narrow to read side by side, or too short.
export const readsDown = (w: number, h: number, count: number) => h < 460 || w < 32 + Math.min(count, 3) * LONG;
export function moved(ids: string[], going: string[], to: number) {
  const rest = ids.filter((id) => !going.includes(id));
  return [...rest.slice(0, to), ...going, ...rest.slice(to)];
}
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
  // How far the stack on screen is turned past the card in front, in cards, and whether a hand is on it.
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
  // The two that can be turned: all candidates around the open one, and in the overview those that were chosen.
  private get around(): Stack {
    const { row, at, phone, view } = this.layout;
    const { open } = this;
    const turn = view === 'details' ? this.turn.d : 0;
    const shrink = phone ? 0.06 : 0.09;
    return { ids: row, at, open: { ...open, y: open.y + this.top }, down: phone, shrink, ...this.reach, low: LABEL, leaf: this.leaf, turn };
  }
  private get decided(): Stack | null {
    const { chosen: ids, front: at, view, about } = this.layout;
    const { lead: open, edge } = this.parts;
    if (!open) return null;
    // On either side as many as there are, up to where the one opposite would be.
    const count = goesRound(ids.length) ? Math.min(REACH, Math.ceil(ids.length / 2) - 1) : 1;
    const fall = 0.6;
    const each = (edge * (1 - fall)) / (1 - fall ** count);
    const turn = view === 'overview' ? this.turn.d : 0;
    return { ids, at, open, down: false, shrink: 0.05, before: each, after: each, fall, low: LABEL + about, turn };
  }
  private get stack() {
    return (this.layout.view === 'overview' && this.decided) || this.around;
  }
  // Seen from the card in front: how far the centre of one that is this many places on lies from it.
  private shift(far: number, { open, down, shrink, before, after, fall }: Stack) {
    const size = down ? open.h : open.w;
    const [reach, away] = [far < 0 ? before : after, Math.abs(far)];
    const tucked = (size * (1 - this.scale(far, shrink))) / 2 + (reach * (1 - fall ** away)) / (1 - fall);
    // On its way behind the stack a card first slides clear of it, so it never passes through another.
    const aside = away < 1 ? (Math.max(0, size * 0.94 - reach) / 2) * arc(away) : 0;
    return Math.sign(far) * (tucked + aside);
  }
  private scale(far: number, shrink: number) {
    return 1 - shrink * Math.min(4, Math.abs(far));
  }
  // The way a hand goes for one card, so that the card stays under it.
  get stride() {
    return this.shift(0.02, this.stack) / 0.02;
  }
  get round() {
    return goesRound(this.stack.ids.length);
  }
  private away(index: number, { ids, at, turn }: Stack) {
    const far = index - ids.indexOf(at!) - turn;
    const count = ids.length;
    return goesRound(count) ? ((((far + count / 2) % count) + count) % count) - count / 2 : far;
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
    const { ids, at } = this.stack;
    return [-ids.indexOf(at!), ids.length - 1 - ids.indexOf(at!)];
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
  private stacked(index: number, stack: Stack): Box {
    const { ids, open, down, shrink, low, leaf } = stack;
    const far = this.away(index, stack);
    const away = Math.abs(far);
    const s = this.scale(far, shrink);
    const aside = this.shift(far, stack);
    const n = leaf ? clamp(1 - away * 1.6) : 0;
    return card({
      x: open.x + (open.w * (1 - s)) / 2 + (down ? 0 : aside),
      y: open.y + (open.h * (1 - s)) / 2 + (down ? aside : 0),
      w: open.w,
      h: open.h,
      p: open.h - low - n * ((leaf ?? low) - low),
      s,
      n,
      m: Math.min(REACH, away) / REACH,
      // The one opposite changes sides unseen.
      o: Math.min(clamp((REACH + 0.5 - away) * 2), goesRound(ids.length) ? clamp((ids.length / 2 - away) * 2) : 1),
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
    if (this.rows) return this.head;
    const { left, gap } = this.columns;
    const under = !this.layout.phone && left + gap / 2 < BASKET ? LEDGE : 12;
    return Math.min(this.layout.h - BAR - 4 - under, this.head + table + 2);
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
    if (this.rows) return;
    // How far down each line ends, for a card that is not that long yet.
    const lines = [...this.lay.querySelectorAll<HTMLElement>('.line')];
    const ends = lines.map(({ offsetTop, offsetHeight }) => offsetTop + offsetHeight);
    lines.forEach((line, index) => line.style.setProperty('--end', `${ends[index]}px`));
    const dock = lines.findIndex((line) => line.classList.contains('dock'));
    this.lay.style.setProperty('--dock-end', `${ends[dock]}px`);
    this.lay.style.setProperty('--dock', `${lines[dock].offsetHeight}px`);
  }
  private column(index: number) {
    const { left, each, gap } = this.columns;
    return left + index * each + gap / 2;
  }
  slotAt(px: number) {
    const { left, each } = this.columns;
    return clamp(Math.floor((px + this.left - left) / each), 0, this.layout.compared.length - 1);
  }

  private get spacing() {
    const { phone, wide } = this.layout;
    return phone ? { gap: 12, least: 140 } : { gap: 20, least: 188 + wide * 50 };
  }
  // Where the cards of the overview go, below the line above them.
  private get field() {
    const { area, ahead } = this.layout;
    return { ...area, y: area.y + ahead };
  }
  private grid(count: number, archive = false, area = this.field) {
    const { phone, lead } = this.layout;
    const { gap, least } = this.spacing;
    const across = Math.max(1, Math.floor((area.w + gap) / (least + gap)));
    const w = (area.w - (across - 1) * gap) / across;
    const h = w * RATIO + (archive ? (phone ? 122 : 106) : 0);
    // Room above the first row for the ones that are raised.
    const y = (archive ? BAR + lead : area.y) + 8;
    return { gap, across, w, h, y, bottom: y + Math.ceil(count / across) * (h + gap) };
  }
  private *cells(ids: string[], archive = false, area = this.field) {
    const { gap, across, w, h, y } = this.grid(ids.length, archive, area);
    for (const [index, id] of ids.entries())
      yield [
        id,
        card({
          ...whole({
            x: area.x + (index % across) * (w + gap),
            y: y + Math.floor(index / across) * (h + gap),
            w,
            h,
          }),
          p: Math.round(w * RATIO) - LABEL,
          z: 20 + index,
        }),
      ] as const;
  }
  // The parts of the overview: whatever stands out, and those that can be moved about.
  private get parts() {
    const { row, chosen, phone, h, ledge, about, wide } = this.layout;
    if (!chosen.length) return { rest: this.field, bottom: this.grid(row.length).bottom };
    const rest = row.length - chosen.length;
    const room = h - ledge - this.field.y - 32;
    const size = { phone, room, wide, ...this.spacing, chosen: chosen.length, rest, about, foot: PAGER + 6 };
    const { lead, edge, rest: others } = divide(this.field, size);
    const foot = lead.y + 8 + lead.h + (edge ? 6 : 0);
    const bottom = Math.max(foot + (edge ? PAGER : 0) + this.spacing.gap, rest && this.grid(rest, false, others).bottom);
    // As far down as the first row of the others, which leaves room for those that are raised.
    return { lead: whole({ ...lead, y: lead.y + 8 }), edge, foot: Math.round(foot), rest: others, bottom };
  }
  private *laid() {
    const { row, chosen, front, phase, raised, h, ledge, view } = this.layout;
    const { rest } = this.parts;
    const movable = row.slice(chosen.length);
    const { ids, slot = null } = this.held ?? {};
    const order = view === 'overview' && ids && slot !== null ? moved(movable, movable.filter((id) => ids.includes(id)), slot) : movable;
    for (const [id, box] of this.cells(order, false, rest)) {
      if (phase !== 'lift' || id !== raised) {
        yield [id, box] as const;
        continue;
      }
      // Held up over the others, and in sight wherever it lay.
      const [w, up] = [box.w * 1.25, box.h * 1.25];
      const y = clamp(box.y - (up - box.h) / 2 - 12, this.top + 16, this.top + h - ledge - up - 16);
      yield [id, card({ x: clamp(box.x - (w - box.w) / 2, 8, this.layout.w - w - 8), y, w, h: up, z: 200 })] as const;
    }
    const stack = this.decided;
    if (!stack) return;
    for (const [index, id] of chosen.entries()) {
      const box = this.stacked(index, stack);
      // The one in front is still held up while the others get there.
      yield [id, phase === 'part' && id === front ? { ...box, y: box.y - 36, z: 200 } : box] as const;
    }
  }
  // Where among those that can be moved something would land when it is let go here, or null beside them.
  placeAt(px: number, py: number) {
    const { rest: area } = this.parts;
    const count = this.layout.row.length - this.layout.chosen.length;
    const { gap, across, w, h, y, bottom } = this.grid(count, false, area);
    const [x, down] = [px + this.left - area.x, py + this.top - y];
    if (x < -gap || x > area.w + gap || down < -gap || py + this.top > bottom + gap) return null;
    const column = clamp(Math.floor((x + gap / 2) / (w + gap)), 0, across - 1);
    return Math.min(count - 1, Math.max(0, Math.floor((down + gap / 2) / (h + gap))) * across + column);
  }
  // The places kept for what is held.
  gaps(): Rect[] {
    const { ids = [] } = this.held ?? {};
    return [...this.laid()].filter(([id]) => ids.includes(id) && !this.layout.chosen.includes(id)).map(([, box]) => box);
  }
  // Scrolls as little as it takes to have all of a card in sight.
  reveal(id: string) {
    const box = this.boxes().get(id);
    if (!box || !this.stage) return;
    const least = box.y + box.h + 24 - (this.layout.h - this.layout.ledge);
    this.stage.scrollTop = Math.max(least, Math.min(this.top, box.y - 24));
  }
  // Where the buttons that turn the chosen ones go, as wide as the card above them.
  get foot() {
    const { lead, foot = 0 } = this.parts;
    return { x: lead?.x ?? 0, y: foot, w: lead?.w ?? 0 };
  }
  // Room below the last row for what floats over the bottom.
  get extent() {
    const { view, archived, ledge } = this.layout;
    if (view === 'archive') return this.grid(archived.length, true).bottom + (ledge || 24);
    return this.parts.bottom + (ledge ? ledge + 4 : 120);
  }

  boxes() {
    const { view, row, archived, compared, at } = this.layout;
    const { top, basket } = this;
    const boxes = new Map<string, Box>();
    // Outside the overview, whatever is not shown waits unseen where it was, behind the others, so only what is chosen moves.
    for (const [id, box] of this.laid())
      boxes.set(id, view === 'overview' ? box : { ...box, y: box.y - this.saved + top, o: 0, z: 0 });
    if (view === 'archive') for (const [id, box] of this.cells(archived, true)) boxes.set(id, box);
    else {
      // An archived card lies unseen in the basket, and passes over the others on its way there.
      const { w } = this.grid(row.length);
      const full = card({ x: 0, y: 0, w, h: w * RATIO, p: w * RATIO - LABEL, o: 0, z: 150 });
      const small = within(full, basket, (basket.w * 0.4) / w);
      for (const id of archived) boxes.set(id, { ...full, ...small, y: small.y + top });
    }
    if (view === 'details' && at) {
      const { around } = this;
      for (const [index, id] of row.entries()) {
        const box = this.stacked(index, around);
        if (box.o) boxes.set(id, box);
      }
    }
    if (view === 'compare') {
      const { w } = this.columns;
      const [id, slot] = [this.held?.ids[0], this.held?.slot ?? null];
      const order = slot === null ? compared : moved(compared, [id!], slot);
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
    const { view, row, chosen, front, compared } = this.layout;
    const { ids, at } = this.stack;
    const from = view === 'details' ? old.at : old.front;
    const alike = old.view === view && [old.row, old.chosen].join() === [row, chosen].join() && held === this.held;
    if (alike && (view === 'details' || (old.front !== front && chosen.includes(from!) && view === 'overview'))) {
      // The whole stack turns, however many cards it goes on, instead of each card finding its own way.
      let steps = ids.indexOf(at!) - ids.indexOf(from!);
      if (steps && this.round) steps -= ids.length * Math.round((steps - this.turn.d) / ids.length);
      if (steps) this.turn.d = calm() ? 0 : this.turn.d - steps;
      return this.run();
    }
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
    const beyond = ({ y, h, s }: Box, from: number) => y + h * s < from - 40 || y > from + this.layout.h + 40;
    for (const [id, box] of this.boxes()) {
      const was = before.get(id);
      const old = this.offsets.get(id);
      this.offsets.delete(id);
      // What stays out of sight has no way to go.
      if (!was || calm() || (was.o <= 0 && box.o <= 0) || (beyond(was, top) && beyond(box, this.top))) continue;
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
    // What is written on the cards is in its new order already, so nothing waits for the next frame.
    if (view === 'compare') this.draw();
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
    const { ids: turned } = this.stack;
    const long = view === 'compare' && !this.rows;
    // How far apart it is from those that lie further back, side by side being where all of them are going. Less than nothing is over one.
    const apart = (id: string) => {
      const { x, w, s, z } = shown.get(id)!;
      const behind = compared.map((other) => shown.get(other)!).filter((other) => other.z < z);
      return Math.min(...behind.map((other) => Math.max(x - other.x - other.w * other.s, other.x - x - w * s)));
    };
    for (const [id, { x, y, w, h, p, s, r, m, n, o, z }] of shown) {
      const element = this.elements.get(id);
      if (!element) continue;
      const seen = clamp(o);
      // One that is on its way back to a smaller place where it is seen stays above the others until it is there, and one that is still
      // over another in a comparison above what is written on that.
      const back = (this.offsets.get(id)?.w.d ?? 0) > 1 && z > 0 && z < 60;
      const above = back || (long && z < 100 && compared.includes(id) && apart(id) < 0) ? 100 : 0;
      // A layer of its own keeps showing what was painted when it was made, so a card that has arrived has none and stays sharp.
      const moving = this.offsets.has(id) || this.held?.ids.includes(id) || (this.turn.d && turned.includes(id));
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
        // Stays solid for most of the way out unless it goes behind the others, and all the way into the basket, which hides it.
        `opacity:${(archived.includes(id) ? Math.ceil(seen) : z > 0 ? seen ** 0.4 : seen).toFixed(3)}`,
        `visibility:${seen ? 'visible' : 'hidden'}`,
        `z-index:${z + above}`,
      ].join(';');
      if (this.drawn.get(id) === style && element.style.length) continue;
      this.drawn.set(id, style);
      element.style.cssText = style;
    }
    if (!long || !this.lay) return;
    // What is written on a long card begins below its name wherever that is and ends where the card does. It shows over the last of the
    // way to its full length, once the card is upright and over no other.
    const { tall, head, lay } = this;
    const from = BAR + 4 + this.top + head;
    const { w: width, gap } = this.columns;
    lay.toggleAttribute('data-moves', this.offsets.size > 0);
    for (const [index, id] of compared.entries()) {
      const { x, y, w, h, p, s, r, n } = shown.get(id)!;
      const lifted = this.held?.ids[0] === id;
      const pixels = {
        x: (x - this.column(index)) * side,
        y: y + (p + LABEL) * s - from,
        cut: Math.max(0, width - w * s),
        foot: y + h * s - from + lay.scrollTop,
      };
      for (const [name, value] of Object.entries(pixels)) lay.style.setProperty(`--${name}-${id}`, `${value.toFixed(2)}px`);
      const seen = Math.min(clamp(((h * s) / tall - 0.7) * 4), clamp((2 * apart(id)) / gap)) * clamp(1 - Math.abs(r)) * (1 - clamp(n));
      lay.style.setProperty(`--o-${id}`, lifted ? '0' : seen.toFixed(3));
    }
  }
}
