import { divide, RATIO, type Phase } from './chosen';
import { BRISK, calm, KEYS, project, RESPONSE, settle, still, UNITS, type Box, type Key, type Spring } from './motion';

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
  veil: HTMLElement | null = null;
  // How far the overview was scrolled when it was left, where the selection lies in its pile, and where the basket stands.
  saved = 0;
  pile: Rect | null = null;
  basket: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private response = RESPONSE;
  private frame = 0;
  private last = 0;
  private drawn = new Map<string, string>();
  // Where each card that is not to be seen any more stood, and which of the compared ones lies over which while they move.
  private gone = new Map<string, Box>();
  private layers: string[] = [];
  // What is written on the compared cards waits until all of them are where it fits.
  private waits = false;
  // How high what is written on them is, kept for the way back, when it is gone already.
  private table = 0;
  // A long card in a hand takes what is written on it along, as the others lie under it with all that is written on them.
  private taken: { id: string; copy: HTMLElement } | null = null;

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
    return Math.round(this.rows ? this.columns.w * 0.62 + NAME : clamp((h - this.under) * 0.27, 150, 210 + wide * 60));
  }
  // Long cards side by side. When not all of them fit, the last one in sight is cut off, which says that there is more.
  get columns() {
    const { w, compared, wide, phone } = this.layout;
    const count = Math.max(1, compared.length);
    if (this.rows) {
      const [gap, room] = [8, w - 24];
      const size = clamp((room + gap) / count - gap, 64, 116);
      const each = Math.min(size + gap, (room - size) / Math.max(1, count - 1));
      return { gap: 0, width: w, left: (w - size - each * (count - 1)) / 2, each, w: size };
    }
    const gap = 16;
    // Height is what there is least of, so the sides are kept free rather than the bottom wherever that leaves the cards wide enough.
    const beside = !phone && count * LONG <= w - 2 * BASKET ? BASKET : 16;
    const room = w - 2 * beside;
    // In whole pixels, as the cards are: what is written on them would be made to fit any difference, and stand higher or lower on some.
    const each = Math.max(LONG, Math.floor(Math.min(room / count, 348 + wide * 70)));
    const width = count * each;
    return { gap, width, left: Math.max(Math.round((w - width) / 2), beside), each, w: each - gap };
  }
  // What the long cards keep free below them.
  private get under() {
    const { left, gap } = this.columns;
    return !this.layout.phone && left + gap / 2 < BASKET ? 12 + LEDGE : 12;
  }
  get tall() {
    if (this.rows) return this.head;
    return Math.min(this.layout.h - BAR - 4 - this.under, this.head + this.table + 2);
  }
  // What is written on the long cards goes from below their label down to their end; the rows take all that is left below the small ones.
  fit() {
    if (!this.lay) return;
    this.table = (this.lay.firstElementChild as HTMLElement).offsetHeight;
    const { left, width, gap } = this.columns;
    const from = BAR + 4 + this.head;
    // It is as wide as the window, or it would cut what is written on a card that comes from beside the others.
    const [beside, top, height] = this.rows
      ? [0, from + 8, this.layout.h - from - 8]
      : [left, from, this.tall - this.head - 1];
    const place = { width: width + 2 * beside, 'padding-inline': beside, top: top + this.top, height, '--gap': gap, '--room': height };
    for (const [key, value] of Object.entries(place)) this.lay.style.setProperty(key, `${value}px`);
    // Everything on one card grows from the same corner, so each line has to know how far below it stands.
    const lines = [...this.lay.querySelectorAll<HTMLElement>('.line')];
    const tops = lines.map(({ offsetTop }) => offsetTop - this.lay!.scrollTop);
    lines.forEach((line, index) => line.style.setProperty('--top', `${tops[index]}px`));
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
  // The places kept in the overview for what is held.
  gaps(): Rect[] {
    const { ids = [] } = (this.layout.view === 'overview' && this.held) || {};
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
    // Outside the overview, whatever is not shown stays where it was last seen, so only what is chosen moves.
    for (const [id, box] of this.laid())
      boxes.set(id, view === 'overview' ? box : { ...box, y: box.y - this.saved + top, o: 0, ...this.gone.get(id) });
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
            z: 60 + this.layers.indexOf(id),
          }),
        );
    }
    if (this.held) this.follow(boxes, this.held);
    return boxes;
  }
  // What is lifted is an ordinary card again, with the rest of the selection staggered behind it, or a long one made smaller.
  private follow(boxes: Map<string, Box>, { ids, px, py, gx, gy }: Held) {
    const from = boxes.get(ids[0]);
    if (!from) return;
    const compared = this.layout.view === 'compare';
    const w = Math.min(from.w, this.layout.w * 0.4, 190);
    if (compared && !this.rows) {
      const s = w / from.w;
      boxes.set(ids[0], { ...from, x: px + this.left - gx * w, y: py + this.top - gy * from.h * s, s, r: 3, z: 900 });
      return;
    }
    const h = compared ? from.h : w * RATIO;
    for (const [index, id] of ids.entries())
      boxes.set(
        id,
        card({
          x: px + this.left - gx * w + Math.min(index, 4) * 7,
          y: py + this.top - gy * h + Math.min(index, 4) * 3,
          w,
          h,
          p: compared ? from.p : h - LABEL,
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
  change(edit: () => void, response?: number) {
    const before = this.shown();
    const { top, left } = this;
    const { layout: old, held } = this;
    edit();
    this.response = response ?? (this.layout.view === 'compare' ? BRISK : RESPONSE);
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
    const same = old.compared.join() === compared.join();
    // The others have made way for the one in a hand already, unless there is one less of them.
    const placed = held && old.compared.length === compared.length;
    if (view !== 'compare' || this.rows || this.held) this.waits = false;
    else if (old.view !== view || (!same && !placed)) this.waits = true;
    if (view !== 'compare') this.leave();
    else if (this.held && !this.rows) this.take(this.held.ids[0]);
    const scrolled = [this.left - left, this.top - top];
    for (const box of before.values()) {
      box.x += scrolled[0];
      box.y += scrolled[1];
    }
    this.gone.clear();
    const depth = (id: string) => (before.get(id)?.o ? before.get(id)!.z : 0);
    this.layers = [...compared].sort((a, b) => depth(a) - depth(b));
    const boxes = this.boxes();
    if (view !== 'overview' && !calm())
      for (const id of row) {
        const was = before.get(id);
        if (!was || was.o <= 0 || boxes.get(id)!.o > 0) continue;
        this.gone.set(id, { ...was, o: 0 });
        boxes.set(id, { ...was, o: 0 });
      }
    this.emerge(before, boxes, old.view === 'overview');
    const beyond = ({ y, h, s }: Box, from: number) => y + h * s < from - 40 || y > from + this.layout.h + 40;
    // Once it can be read, a long card is as long as what is written on it at once.
    const stands = view === 'compare' && !this.rows && !this.waits;
    for (const [id, box] of boxes) {
      const was = before.get(id);
      const old = this.offsets.get(id);
      this.offsets.delete(id);
      // What stays out of sight has no way to go.
      if (was && stands) Object.assign(was, { h: box.h, p: box.p });
      if (!was || calm() || (was.o <= 0 && box.o <= 0) || (beyond(was, top) && beyond(box, this.top))) continue;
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
  // Cards are never seen through. What a comparison takes from the overview comes out of the pile, unless it is still on its way back
  // there, and what was out of sight, in the details or a comparison, from behind the nearest card that was not.
  private emerge(before: Map<string, Box>, boxes: Map<string, Box>, piled: boolean) {
    const { view, compared, row, at } = this.layout;
    if (view !== 'compare' && view !== 'details') return;
    const all = view === 'compare' ? compared : row;
    const seen = all.filter((id) => before.get(id)?.o && boxes.get(id)!.o);
    const far = (id: string, from: string) => Math.abs(all.indexOf(id) - all.indexOf(from));
    const pile = view === 'compare' && (piled || !seen.length) && this.pile && { ...this.pile, y: this.pile.y + this.top };
    for (const id of all) {
      const box = boxes.get(id)!;
      if (!box.o || (seen.includes(id) && (!pile || this.offsets.has(id)))) continue;
      const host = view === 'details' ? seen.find((one) => one === at) : [...seen].sort((a, b) => far(id, a) - far(id, b))[0];
      const from = host && before.get(host)!;
      const place = pile || (from && { ...from, w: from.w * from.s, h: from.h * from.s });
      if (!place) continue;
      const s = pile ? place.w / box.w : Math.min(place.w / box.w, place.h / box.h) * 0.9;
      before.set(id, { ...box, ...within(box, place, s), r: 0 });
      this.offsets.delete(id);
    }
  }
  private take(id: string) {
    const element = this.elements.get(id);
    if (!this.lay || !element || this.taken?.id === id) return;
    this.leave();
    const copy = this.lay.cloneNode(true) as HTMLElement;
    for (const cell of this.cellsIn(copy)) Object.assign(cell.style, { transform: '', visibility: cell.dataset.of === id ? '' : 'hidden' });
    Object.assign(copy.style, { top: `${this.head}px`, insetInlineStart: `${-this.column(this.layout.compared.indexOf(id))}px` });
    copy.removeAttribute('data-waits');
    copy.inert = true;
    element.append(copy);
    copy.scrollTop = this.lay.scrollTop;
    this.taken = { id, copy };
  }
  private cellsIn(lay: HTMLElement) {
    return lay.querySelectorAll<HTMLElement>('[data-of]');
  }
  private leave() {
    this.taken?.copy.remove();
    this.taken = null;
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
    this.next();
  }
  private next() {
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
    if (!this.offsets.size) this.layers = this.layout.compared;
    this.draw();
    // Counts from this frame, not from when it is drawn, or a slow one would hold everything up.
    if (this.offsets.size || (this.turn.d && !this.turning)) this.next();
  }
  draw() {
    const { rtl, view, compared, archived } = this.layout;
    const side = rtl ? -1 : 1;
    const shown = this.shown();
    const { ids: turned } = this.stack;
    if (this.waits && this.arrived(shown)) this.waits = false;
    if (this.taken && !this.held && !this.offsets.has(this.taken.id)) this.leave();
    // Those that come into sight where they are, or go out of it, do so together under one veil.
    let bare = 0;
    for (const [id, { x, y, w, h, p, s, r, m, n, o, z }] of shown) {
      const element = this.elements.get(id);
      if (!element) continue;
      const seen = o < UNITS.o ? 0 : o > 1 - UNITS.o ? 1 : o;
      const offset = this.offsets.get(id);
      const veiled = !archived.includes(id) && Math.abs(offset?.o.d ?? 0) >= UNITS.o;
      if (veiled) bare = Math.max(bare, seen);
      // One that is on its way back to a smaller place stays above the others until it is there, and the one a hand has moved above what
      // is written on them.
      const above = veiled ? -1000 : ((offset?.w.d ?? 0) > 1 && z < 60) || this.taken?.id === id ? 100 : 0;
      // A layer of its own keeps showing what was painted when it was made, so a card that has arrived has none and stays sharp.
      const moving = offset || this.held?.ids.includes(id) || (this.turn.d && turned.includes(id));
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
        // Only the last one of a stack fades as it is turned out of sight. The basket hides what goes into it.
        `opacity:${(veiled || archived.includes(id) ? Math.ceil(seen) : seen ** 0.4).toFixed(3)}`,
        `visibility:${seen ? 'visible' : 'hidden'}`,
        `z-index:${z + above}`,
      ].join(';');
      if (this.drawn.get(id) === style && element.style.length) continue;
      this.drawn.set(id, style);
      element.style.cssText = style;
    }
    this.veil?.style.setProperty('opacity', (1 - bare ** 2).toFixed(3));
    if (view !== 'compare' || !this.lay) return;
    this.lay.toggleAttribute('data-waits', this.waits);
    if (this.rows) {
      // The rows come up after the small cards, below which they stand.
      const low =
        Math.max(...compared.map((id) => shown.get(id)!).map(({ y, h, s }) => y + h * s)) - (BAR + 4 + this.top + this.head);
      this.lay.style.setProperty('clip-path', low > 0.5 && !this.held ? `inset(${low.toFixed(2)}px 0 0)` : 'none');
      return;
    }
    this.lay.style.setProperty('clip-path', 'none');
    this.lay.toggleAttribute('data-moves', this.offsets.size > 0);
    if (this.waits) return;
    // What is written on a long card is as wide as the card, and ends where that does. Each cell is told by itself: what the whole table
    // hands down would have the browser go through all that is written in it on every frame.
    const places = new Map(
      compared.map((id, index) => {
        const box = shown.get(id)!;
        const size = this.share(box);
        const x = (box.x - this.column(index)) * side;
        const y = box.y + box.h * box.s - (BAR + 4 + this.top + this.head) - size * (this.tall - this.head);
        return [id, `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${size.toFixed(4)})`];
      }),
    );
    for (const { style, dataset } of this.cellsIn(this.lay)) {
      style.transform = places.get(dataset.of!) ?? '';
      style.visibility = this.taken?.id === dataset.of ? 'hidden' : '';
    }
  }
  private share({ w, s }: Box) {
    return (w * s) / this.columns.w;
  }
  // Whether each card lies clear of the one before it, with room for what is written on it.
  private arrived(shown: Map<string, Box>) {
    const { tall, head, columns } = this;
    const boxes = this.layout.compared.map((id) => shown.get(id)!);
    return boxes.every((box, index) => {
      const last = boxes[index - 1];
      const room = (box.h - box.p - LABEL) * box.s;
      return (!last || box.x >= last.x + last.w * last.s) && Math.abs(room - this.share(box) * (tall - head)) < columns.gap;
    });
  }
}
