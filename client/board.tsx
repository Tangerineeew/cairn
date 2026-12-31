import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { Basket, Count, cut, Icon, Menu, Notices, Presence, Segmented, tip } from './ui';
import { arrowOf, Cover, placeIn, Viewer, type Look } from './gallery';
import { pictureName } from './booking-type';
import { BasisSwitch } from './values';
import { Card, type Act, type Shape } from './card';
import { CompareRows, CompareTable } from './compare';
import { BAR, BASKET, Engine, goesRound, LABEL, LEDGE, NAME, REACH, readsDown, type Rect } from './engine';
import { project, QUICK, Speed } from './motion';
import { goesOn } from './sideways';
import { judge, unarchived } from './derive';
import { cardButton, useShortcuts } from './shortcuts';
import { Confetti, useShow } from './show';
import { SortMenu } from './sort-menu';
import { isRtl, t, tFor } from './i18n';
import type { Candidate } from './api';
import type { BoardProps } from './context';
import type { BoardState } from './use-board';
import type { SortState } from './use-sort';

type Press = {
  id: string;
  pointer: number;
  touch: boolean;
  x: number;
  y: number;
  // On the picture of the open one, which has others beside it.
  slides: boolean;
  phase: 'wait' | 'lift' | 'turn' | 'slide';
  // How far the stack was turned when it was taken hold of.
  from: number;
  speed: Speed;
  timer: number;
};

const NONE: string[] = [];
const inside = ({ x, y, w, h }: Rect, px: number, py: number) => px >= x && px <= x + w && py >= y && py <= y + h;
// The cards move to their places once, the first time there are any to see.
let arrived = false;
// How far a finger may slip and still be tapping.
const SLACK = 9;
// About as many as stand side by side; more of them keep to their small pictures.
const FEW = 4;
// How high the line above the cards is, with the title and the order in it.
const AHEAD = 48;
// How close to the edge a held card scrolls the page, and by how many pixels a frame at most.
const EDGE = 72;
const PULL = 14;
const NO_LOOKS = { of: '', ids: {}, label: '' };

export function Board({
  props,
  board,
  phone,
  intro,
  empty,
  sorting,
  stale,
  asked,
  celebrate,
  onHelp,
}: {
  props: BoardProps;
  board: BoardState;
  phone: boolean;
  intro: ReactNode;
  empty: ReactNode;
  sorting: SortState;
  // Whether the cards have changed since they were put in order.
  stale: boolean;
  // The comparison somebody has just asked for, unlike one that opened because another went away.
  asked: string | null;
  // Goes back to the overview and shows what was chosen; done when that is over.
  celebrate: RefObject<(of: string) => Promise<void>>;
  onHelp: () => void;
}) {
  const { comparison, canEdit } = props;
  const { view, at, picked, archived, active, latest, movable, front, title } = board;
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLDivElement>(null);
  const extent = useRef<HTMLDivElement>(null);
  const lay = useRef<HTMLDivElement>(null);
  const veil = useRef<HTMLElement>(null);
  const kept = useRef<Engine>(null);
  const engine = (kept.current ??= new Engine());
  // How high what stands above the archived cards is.
  const above = useRef<HTMLDivElement>(null);
  const [lead, setLead] = useState(0);
  const [size, setSize] = useState({ w: 0, h: 0, area: { x: 0, y: 0, w: 0 } });
  // `slot` is where the held ones would land among the others in the overview.
  const [drag, setDrag] = useState<{ ids: string[]; over: boolean; slot: number | null } | null>(null);
  // Which picture each card shows, for as long as this view is open, and the label a comparison looks for in all of them.
  const [looks, setLooks] = useState<{ of: string; ids: Record<string, string>; label: string }>(NO_LOOKS);
  const [zoomed, setZoomed] = useState<string | null>(null);
  const press = useRef<Press | null>(null);
  const swallow = useRef(false);
  // Where the empty space around the cards was pressed.
  const blank = useRef<{ x: number; y: number } | null>(null);
  const touched = useRef(false);
  const quick = useRef(false);
  const pile = useRef<HTMLButtonElement>(null);
  const basket = useRef<HTMLButtonElement>(null);
  const known = useRef({ all: '', place: '', view });
  const rtl = isRtl();
  // The open one can be archived, unless somebody already has.
  const files = canEdit && active.some(({ id }) => id === at);
  const rows = view === 'compare' && readsDown(size.w, size.h, picked.length);
  if (looks.of !== view) setLooks({ ...NO_LOOKS, of: view });
  const show = useShow();
  const { phase } = show;
  // It starts before the new comparison is painted for the first time.
  const [opened, setOpened] = useState('');
  const [spoken, setSpoken] = useState('');
  if (opened !== comparison.id) {
    setOpened(comparison.id);
    setSpoken('');
    show.start(asked === comparison.id && !!title && view === 'overview');
  }
  // As usual until the others make room for it.
  const early = phase === 'plain' || phase === 'lift';
  const row = early ? board.plain : board.row;
  const chosen = early ? NONE : board.chosen;
  // Several of them can be turned like those in the details.
  const several = chosen.length > 1;
  const sorts = active.length > 1;
  const line = title || (sorts && !phone) ? AHEAD : 0;
  // Where the basket would lie on a card, it has a strip of its own.
  const small = phone || size.area.x < BASKET;
  const ledge = small && ((view === 'overview' && active.length > 0) || (view === 'archive' && !phone)) ? LEDGE : 0;
  // What only the cards that stand out say. All of them are as high as the longest takes at its full width.
  const abouts = () => board.chosen.flatMap((id) => engine.elements.get(id)?.querySelector<HTMLElement>('.lead-text') ?? []);
  const about = () => Math.max(0, ...abouts().map(({ offsetHeight }) => offsetHeight)) || engine.layout.about;
  const reach = () => void (extent.current!.style.height = `${Math.max(0, engine.extent - size.area.y)}px`);
  const named = (id: string | null) => comparison.candidates.find((candidate) => candidate.id === id);
  const labels = [...new Set(picked.flatMap((id) => named(id)?.pictures.flatMap(({ label }) => label ?? []) ?? []))];
  const label = view === 'compare' && labels.includes(looks.label) ? looks.label : '';
  const lookOf = ({ id, pictures }: Candidate): Look =>
    looks.ids[id] ?? (label ? (pictures.find((picture) => picture.label === label)?.id ?? '') : undefined);
  const look = (id: string, picture: string) => setLooks((old) => ({ ...old, ids: { ...old.ids, [id]: picture } }));
  // To the picture beside the one that shows, if there is one.
  const slide = (id: string | null, by: number) => {
    const candidate = named(id);
    const next = candidate?.pictures[placeIn(candidate, lookOf(candidate)) + by];
    if (next) look(candidate!.id, next.id);
  };

  useLayoutEffect(() => {
    engine.stage = stage.current;
    engine.veil = veil.current;
    const measure = () => {
      const { clientWidth: w, clientHeight: h } = root.current!;
      const outer = stage.current!.getBoundingClientRect();
      const bar = header.current!.querySelector('.toolbar')!.getBoundingClientRect();
      const x = isRtl() ? outer.right - bar.right : bar.left - outer.left;
      const next = { w, h, area: { x, y: header.current!.offsetHeight, w: bar.width } };
      setSize((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
    };
    const watch = new ResizeObserver(measure);
    watch.observe(root.current!);
    watch.observe(header.current!);
    measure();
    return () => watch.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (view !== 'archive') return;
    const watch = new ResizeObserver(() => setLead(above.current?.offsetHeight ?? 0));
    if (above.current) watch.observe(above.current);
    setLead(above.current?.offsetHeight ?? 0);
    return () => watch.disconnect();
  }, [view, archived.length > 0]);
  // Where the selection lies in its pile, which is where a comparison takes it from, and where the basket stands.
  useLayoutEffect(() => {
    const outer = stage.current!.getBoundingClientRect();
    const place = (element: HTMLElement): Rect => {
      const { left, right, top, width: w, height: h } = element.getBoundingClientRect();
      return { x: rtl ? outer.right - right : left - outer.left, y: top - outer.top, w, h };
    };
    if (pile.current) engine.pile = place(pile.current);
    if (basket.current) engine.basket = place(basket.current);
  });
  useLayoutEffect(() => {
    if (!size.w) return;
    const wide = Math.max(0, Math.min(1, (innerWidth - 1280) / 1280));
    engine.lay = lay.current;
    // Another window, layout or number of candidates is not a move.
    const place = JSON.stringify([size, phone, rtl, comparison.id, comparison.candidates.length]);
    const stand = [place, lead, view, row, chosen, view === 'overview' && front, phase, line, ledge];
    const all = JSON.stringify([...stand, archived, picked, view === 'details' && at, !!drag]);
    if (all === known.current.all) return;
    engine.change(
      () => {
        const told = { chosen, front, phase, raised: phase && front, ahead: line, ledge, about: engine.layout.about };
        engine.layout = { ...size, ...told, lead, view, phone, rtl, wide, row, archived, compared: picked, at };
        // It begins where the chosen one is going to be.
        if (phase === 'plain') stage.current!.scrollTop = 0;
        if (!drag) engine.held = null;
        root.current!.style.setProperty('--lead', `${engine.foot.w}px`);
        engine.layout.about = about();
        for (const [name, value] of Object.entries(engine.foot)) stage.current!.style.setProperty(`--foot-${name}`, `${value}px`);
        if (view === 'overview' || view === 'archive') reach();
        stage.current!.style.setProperty('--leaf', `${engine.leaf - LABEL}px`);
        root.current!.style.setProperty('--pager', `${engine.pager}px`);
        if (known.current.view !== view) {
          stage.current!.scrollLeft = 0;
          if (view === 'archive') stage.current!.scrollTop = 0;
          else if (known.current.view === 'archive') stage.current!.scrollTop = engine.saved;
        }
      },
      quick.current ? QUICK : undefined,
    );
    // A card that was moved by key stays in sight.
    if (quick.current && view === 'overview' && known.current.view === view)
      engine.reveal(document.activeElement?.closest<HTMLElement>('.card')?.dataset.id ?? '');
    quick.current = false;
    if (known.current.place !== place || show.cut.current) {
      show.cut.current = false;
      engine.offsets.clear();
      engine.draw();
    }
    known.current = { all, place, view };
    if (arrived || view !== 'overview' || !row.length) return;
    arrived = true;
    if (!phase) engine.arrive();
  });
  // Somebody scored, or a window or font made other lines of it.
  const stands = view === 'overview' && !early && chosen.join();
  useLayoutEffect(() => {
    if (!stands) return;
    const watch = new ResizeObserver(() => {
      if (about() === engine.layout.about) return;
      engine.change(() => {
        engine.layout.about = about();
        reach();
      });
      stage.current!.style.setProperty('--foot-y', `${engine.foot.y}px`);
    });
    for (const element of abouts()) watch.observe(element);
    return () => watch.disconnect();
  }, [stands]);
  // Said once, when it is opened or has just been chosen. Emptied first, or the same words would not be read out for the next one.
  useEffect(() => {
    if (phase || asked !== comparison.id) return;
    setSpoken('');
    const timer = window.setTimeout(() => setSpoken(latest.current.said()), 100);
    return () => window.clearTimeout(timer);
  }, [phase, comparison.id]);
  celebrate.current = async (of) => {
    // Another one may have opened since.
    if (of !== comparison.id) return;
    latest.current.present();
    setSpoken('');
    await show.play();
    setSpoken(latest.current.said());
  };
  // The cards of a comparison are as long as what is written on them.
  useLayoutEffect(() => {
    if (view !== 'compare') return;
    const watch = new ResizeObserver(() => engine.change(() => engine.fit()));
    watch.observe(lay.current!.firstElementChild!);
    return () => watch.disconnect();
  }, [view, rows]);
  // The focus follows the open candidate, and moves on when what had it is gone from this view.
  useEffect(() => {
    const focused = document.activeElement!;
    const held = focused.closest<HTMLElement>('.card')?.dataset.id;
    const here = { overview: board.faces, details: [at], compare: picked, archive: archived }[view];
    if (held ? here.includes(held) : focused !== document.body) return;
    const next =
      view === 'compare'
        ? lay.current
        : view === 'archive'
          ? root.current!.querySelector<HTMLElement>('.bar button')
          : cardButton(at ?? front);
    next?.focus({ preventScroll: true });
  }, [view, at, front, row.length]);

  const act = useRef<Act>(null!);
  act.current ??= {
    register: (id, element) => void (element ? engine.elements.set(id, element) : engine.elements.delete(id)),
    open: (id) => latest.current.open(id),
    bring: (id) => latest.current.bring(id),
    leave: (id) => latest.current.leave(id),
    pick: (id) => latest.current.pick(id),
    archive: (id) => void latest.current.archive([id]),
    restore: (id) => void latest.current.restore([id]),
    remove: (id) => void latest.current.remove(id),
    explain: (id, reason) => void latest.current.explain(id, reason),
    look,
    zoom: setZoomed,
    move: (id, by) => latest.current.move(id, latest.current.placeOf(id) + by),
  };

  // From the inline start, as the engine counts.
  const spot = ({ clientX, clientY }: { clientX: number; clientY: number }) => {
    const box = stage.current!.getBoundingClientRect();
    const x = clientX - box.left;
    return [rtl ? size.w - x : x, clientY - box.top] as const;
  };
  function start(event: React.PointerEvent) {
    touched.current = event.pointerType !== 'mouse';
    delete root.current!.dataset.keys;
    swallow.current = false;
    const target = event.target as Element;
    const card = target.closest<HTMLElement>('.card');
    // With words selected or a menu open, a press beside them only puts those away.
    blank.current = null;
    // What is written about the compared ones is not beside them.
    if (view !== 'overview' && !target.closest('.card, [role="cell"], .groups > *') && stage.current!.contains(target)) {
      const words = getSelection()!;
      if (words.isCollapsed && !document.querySelector('.menu')) blank.current = { x: event.clientX, y: event.clientY };
      // The browser keeps them when the press is on something that cannot be selected itself.
      words.removeAllRanges();
    }
    // Only the face of a card is a handle: buttons, fields and the score keep their own touch.
    if (press.current || !card || !target.closest('.hit, .spots') || event.button || !event.isPrimary) return;
    const id = card.dataset.id!;
    if (!canEdit && (view === 'archive' || (view === 'overview' && movable.length < 2 && !turns(id)))) return;
    // Otherwise the arrow keys would still belong to a score or a field left behind.
    cardButton(id)?.focus({ preventScroll: true });
    const [x, y] = spot(event);
    const held: Press = {
      id,
      pointer: event.pointerId,
      touch: touched.current,
      x,
      y,
      slides:
        view === 'details' && id === at && !!target.closest('.zoom, .spots') && (named(id)?.pictures.length ?? 0) > 1,
      phase: 'wait',
      from: 0,
      speed: new Speed(),
      timer: 0,
    };
    held.speed.add(event.timeStamp, x, y);
    press.current = held;
    // A finger scrolls the page, or turns the stack, until it has rested on a card.
    if (takes(held) && (held.touch || view === 'details'))
      held.timer = window.setTimeout(
        () => press.current === held && held.phase === 'wait' && lift(held, held.x, held.y),
        350,
      );
  }
  // Whether a hand on this card turns the stack it is in, which the other way takes it along.
  const turns = (id: string) => view === 'details' || (view === 'overview' && several && chosen.includes(id));
  const upright = phone && view === 'details';
  const takes = ({ id }: Press) =>
    view === 'details' ? files && id === at : view !== 'overview' || movable.includes(id) || (canEdit && id === front);
  function grab(held: Press) {
    root.current!.setPointerCapture?.(held.pointer);
    swallow.current = true;
  }
  function lift(held: Press, x: number, y: number) {
    const box = engine.shown().get(held.id)!;
    const share = (value: number) => Math.max(0.05, Math.min(0.95, value));
    window.clearTimeout(held.timer);
    held.phase = 'lift';
    const ids = [
      held.id,
      ...(view === 'overview' && picked.includes(held.id) ? picked.filter((id) => id !== held.id) : []),
    ];
    engine.change(() => {
      engine.held = {
        ids,
        px: x,
        py: y,
        gx: share((held.x + engine.left - box.x) / box.w),
        gy: share((held.y + engine.top - box.y) / box.h),
        slot: view === 'compare' ? picked.indexOf(held.id) : null,
      };
    });
    grab(held);
    setDrag({ ids, over: false, slot: null });
  }
  function move(event: React.PointerEvent) {
    const held = press.current;
    if (!held || held.pointer !== event.pointerId) return;
    const [x, y] = spot(event);
    held.speed.add(event.timeStamp, x, y);
    const [dx, dy] = [x - held.x, y - held.y];
    // Sideways the mouse turns the stack; towards the basket, which is further down, it takes the open card along.
    const falls = turns(held.id) && !upright && !held.touch && takes(held) && dy > Math.abs(dx) / 2;
    if (held.phase === 'wait') {
      if (Math.hypot(dx, dy) < (held.touch ? SLACK : 6)) return;
      window.clearTimeout(held.timer);
      if (falls) lift(held, x, y);
      // Sideways on its picture a finger goes through the pictures; everywhere else, and with a mouse, through the candidates.
      else if (held.slides && held.touch && Math.abs(dx) > Math.abs(dy)) {
        held.phase = 'slide';
        Object.assign(held, { x, y });
        grab(held);
      } else if (!turns(held.id)) {
        if (!held.touch && takes(held)) lift(held, x, y);
        else press.current = null;
      } else if (Math.abs(upright ? dy : dx) < Math.abs(upright ? dx : dy)) press.current = null;
      else {
        held.phase = 'turn';
        // Whatever was crossed to tell the directions apart is not part of the move.
        Object.assign(held, { x, y, from: engine.turn.d });
        engine.turnTo(held.from);
        grab(held);
      }
      return;
    }
    if (held.phase === 'slide') return strip(held, dx);
    // The basket may be straight beside the chosen ones.
    const into = view === 'overview' && !held.touch && takes(held) && inside(engine.zone, x, y);
    if (held.phase === 'turn' && ((falls && dy > 48) || into)) lift(held, x, y);
    if (held.phase === 'turn') return engine.turnTo(held.from - (upright ? dy : dx) / engine.stride);
    aim(x, y);
  }
  function aim(x: number, y: number) {
    const { ids } = engine.held!;
    // Whoever may not archive has nothing to put into the basket.
    const over = (canEdit || view === 'compare') && inside(engine.zone, x, y);
    const moves = view === 'overview' && !over && ids.some((id) => movable.includes(id));
    const slot = view === 'compare' ? engine.slotAt(x) : moves ? engine.placeAt(x, y) : null;
    // The others make room where the card would land.
    if (slot !== engine.held!.slot) engine.change(() => (engine.held!.slot = slot));
    Object.assign(engine.held!, { px: x, py: y });
    engine.run();
    setDrag((old) => (old && (old.over !== over || old.slot !== slot) ? { ...old, over, slot } : old));
  }
  // Near the upper or lower edge a held card takes the page along, but not on its way into the basket.
  useEffect(() => {
    if (!drag || view !== 'overview') return;
    let frame = requestAnimationFrame(function pull() {
      frame = requestAnimationFrame(pull);
      const { held } = engine;
      if (!held || inside(engine.zone, held.px, held.py)) return;
      const [above, below] = [EDGE - held.py, held.py - (size.h - ledge - EDGE)];
      const by = Math.round(((below > 0 ? Math.min(below, EDGE) : -Math.max(0, Math.min(above, EDGE))) / EDGE) * PULL);
      const { top } = engine;
      stage.current!.scrollTop = top + by;
      if (engine.top !== top) aim(held.px, held.py);
    });
    return () => cancelAnimationFrame(frame);
  }, [!!drag, view, size, ledge]);
  // Takes the pictures of the open one along; past the first and the last they give way a little.
  function strip({ id }: Press, dx: number | null) {
    const photo = root.current!.querySelector<HTMLElement>(`[data-id="${id}"] .photo`)!;
    if (dx === null) delete photo.dataset.sliding;
    else photo.dataset.sliding = '';
    const candidate = named(id)!;
    const next = candidate.pictures[placeIn(candidate, lookOf(candidate)) + ahead(dx ?? 0)];
    photo.style.setProperty('--slide', `${(dx ?? 0) * (next ? 1 : 0.25) * (rtl ? -1 : 1)}px`);
    return photo.clientWidth;
  }
  function finish(event: React.PointerEvent | null) {
    const held = press.current;
    if (!held || (event && held.pointer !== event.pointerId)) return;
    press.current = null;
    window.clearTimeout(held.timer);
    // The browser's own click comes at once or not at all; a later one is a real one.
    window.setTimeout(() => (swallow.current = false));
    if (held.phase === 'wait') return;
    const { x: vx, y: vy } = event ? held.speed.get(event.timeStamp) : { x: 0, y: 0 };
    if (held.phase === 'slide') {
      const width = strip(held, null);
      const dx = event ? spot(event)[0] - held.x + project(vx) : 0;
      return Math.abs(dx) > width / 3 ? slide(held.id, ahead(dx)) : undefined;
    }
    if (held.phase === 'turn') {
      const steps = engine.release(upright ? vy : vx);
      return event && steps ? board.step(steps) : undefined;
    }
    const [x, y] = event ? spot(event) : [0, 0];
    // A thrown card lands where it was heading, not where the hand let go of it.
    const heading = [Math.min(size.w - 20, x + project(vx)), Math.min(size.h - 20, y + project(vy))] as const;
    const lands = event && (inside(engine.zone, x, y) || inside(engine.zone, ...heading));
    engine.thrown = { id: held.id, x: vx, y: vy };
    const { ids, slot } = engine.held!;
    setDrag(null);
    if (view === 'compare') return lands ? board.leave(held.id) : event ? board.move(held.id, slot!) : undefined;
    if (lands && canEdit) void (view === 'archive' ? board.restore(ids) : board.archive(ids));
    else if (event && view === 'overview' && slot !== null) board.place(ids, slot);
  }
  function leaveBlank({ clientX, clientY }: React.MouseEvent) {
    const from = blank.current;
    blank.current = null;
    if (!from || Math.hypot(clientX - from.x, clientY - from.y) > SLACK) return;
    // A reason being written is saved as its field loses the focus.
    (document.activeElement as HTMLElement | null)?.blur();
    board.back();
  }
  useShortcuts(board, {
    canEdit,
    rtl,
    onHelp,
    edit: (id) => props.onEdit(named(id)!),
    slide: (by) => slide(at, by),
    cancel: () => {
      if (!press.current || press.current.phase === 'wait') return false;
      finish(null);
      return true;
    },
  });

  useEffect(() => {
    const element = root.current!;
    // Said on every move, before the browser starts to scroll while a card is dragged.
    const claim = (event: TouchEvent) => {
      if (press.current && press.current.phase !== 'wait' && event.cancelable) event.preventDefault();
    };
    const menu = (event: Event) => {
      if (press.current?.phase === 'lift') finish(null);
      if (touched.current || swallow.current) event.preventDefault();
    };
    const leave = () => finish(null);
    const key = () => {
      element.dataset.keys = '';
      quick.current = true;
      window.setTimeout(() => (quick.current = false), 50);
    };
    element.addEventListener('touchmove', claim, { passive: false });
    element.addEventListener('contextmenu', menu);
    addEventListener('blur', leave);
    addEventListener('keydown', key, true);
    return () => {
      element.removeEventListener('touchmove', claim);
      element.removeEventListener('contextmenu', menu);
      removeEventListener('blur', leave);
      removeEventListener('keydown', key, true);
    };
  });
  // Two fingers sideways on a trackpad turn the stack along with them; it settles once they, and their momentum, have stopped.
  useEffect(() => {
    if (!(view === 'details' || several) || phone) return;
    const element = root.current!;
    let idle = 0;
    const wheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY) || goesOn(event.target as Element)) return;
      if (view !== 'details' && !(event.target as Element).closest('[data-lead]')) return;
      event.preventDefault();
      window.clearTimeout(idle);
      if (press.current?.phase === 'turn') return;
      engine.turnTo(engine.turn.d + (event.deltaX * (isRtl() ? -1 : 1)) / engine.stride);
      idle = window.setTimeout(stop, 90);
    };
    const stop = () => {
      const steps = engine.release(0);
      if (steps) latest.current.step(steps);
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => {
      window.clearTimeout(idle);
      element.removeEventListener('wheel', wheel);
    };
  }, [view, phone, several]);

  const price = comparison.criteria.find(({ type }) => type === 'money');
  const compared = useMemo(() => picked.flatMap((id) => named(id) ?? []), [comparison.candidates, picked]);
  const verdicts =
    price && judge(price, view === 'compare' ? { ...comparison, candidates: compared } : comparison, props.rates);
  const behind = (id: string) => {
    const far = Math.abs(row.indexOf(id) - row.indexOf(at!));
    return Math.min(far, goesRound(row.length) ? row.length - far : far) <= REACH;
  };
  const shapeOf = (id: string): Shape => {
    if (!row.includes(id)) return 'archived';
    if (view === 'details' && id === at) return 'open';
    if (view === 'compare' && picked.includes(id)) return rows ? 'tile' : 'head';
    // The rest keep the shape they have in the overview, so a change of view leaves them alone.
    return view === 'details' && behind(id) ? 'stack' : 'grid';
  };
  const faces: [string, string][] = [
    ['', t('封面', 'Covers')],
    ...labels.map((one): [string, string] => [one, pictureName(one)]),
  ];
  const face = (next: string) => setLooks({ of: view, ids: {}, label: next });
  const bar = view !== 'overview' && (
    <div className="bar">
      <HomeButton onClick={board.back} />
      {view === 'details' && (
        <>
          <span className="grow" />
          {picked.length > 1 && <CompareButton count={picked.length} onClick={() => board.compare()} />}
        </>
      )}
      {view === 'compare' && (
        <>
          <span className="grow" />
          {!phone && <BasisSwitch comparison={comparison} basis={props.basis} onBasis={props.onBasis} />}
          {!rows && labels.length > 0 && (
            <Menu
              label={t('选择要对比的图片', 'Which pictures to compare')}
              icon="picture"
              text={label ? pictureName(label) : t('封面', 'Covers')}
              items={faces.map(([id, text]) => ({
                label: text,
                icon: id === label ? 'check' : 'picture',
                run: () => face(id),
              }))}
            />
          )}
          {active.length > unarchived(compared).length && (
            <Menu
              label={t('添加候选到对比', 'Add a candidate to the comparison')}
              icon="plus"
              text={phone ? undefined : tFor('to compare', '添加候选到对比', 'Add to comparison')}
              items={active
                .filter(({ id }) => !picked.includes(id))
                .map(({ id, name }) => ({ label: name, run: () => board.pick(id) }))}
            />
          )}
          {canEdit && <SettingsButton onClick={() => props.onSettings()} />}
          <button type="button" className="tool quiet" onClick={board.clear}>
            <Icon name="close" />
            {t('取消选择', 'Clear selection')}
          </button>
        </>
      )}
      {view === 'archive' && (
        <b>{tFor('place', '归档', 'Archive')}</b>
      )}
    </div>
  );
  // Where the held ones would be put down, all of them where there are several.
  const gaps = drag && drag.slot !== null ? engine.gaps() : [];
  const loose = picked.filter((id) => movable.includes(id));
  const order = sorts && view === 'overview' && <SortMenu sorting={sorting} stale={stale} />;
  const advance = () => (picked.length > 1 ? board.compare() : board.open(picked[0]));
  const rect = ({ x, y, w, h }: Rect): CSSProperties => ({ insetInlineStart: x, top: y, width: w, height: h });
  return (
    <div
      ref={root}
      className="board"
      style={{ '--bar': `${BAR}px`, '--label': `${LABEL}px`, '--name': `${NAME}px` } as CSSProperties}
      data-view={view}
      data-rows={rows || undefined}
      data-dragging={drag ? '' : undefined}
      data-show={phase ?? undefined}
      data-picked={view === 'overview' && picked.length ? '' : undefined}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={finish}
      onPointerCancel={() => finish(null)}
      onMouseDown={(event) => {
        // A drag never selects the text around the cards.
        if (blank.current || (event.target as Element).closest('.hit')) event.preventDefault();
      }}
      onClickCapture={(event) => {
        if (swallow.current) event.stopPropagation();
        swallow.current = false;
      }}
    >
      {bar}
      <div
        ref={stage}
        className="stage"
        onClick={leaveBlank}
        onScroll={({ currentTarget }) => {
          if (view === 'overview') engine.saved = currentTarget.scrollTop;
          // Moving the focus must not scroll what stands still.
          else if (view !== 'archive') {
            currentTarget.scrollTop = engine.saved;
            if (view === 'details') currentTarget.scrollLeft = 0;
          }
        }}
      >
        <i ref={veil} className="veil" />
        <div ref={header} className="intro" inert={view !== 'overview'}>
          {intro}
        </div>
        {view === 'overview' && empty}
        <div ref={extent} />
        {line > 0 && (
          <div
            className="ahead"
            style={{ insetInlineStart: size.area.x, top: size.area.y, width: size.area.w }}
            inert={view !== 'overview'}
          >
            <h2
              className="won"
              data-seen={phase ? undefined : ''}
              data-middle={(!!title && active.length === 1) || undefined}
              {...cut(title)}
            >
              {title && (
                <>
                  <Icon name="check" />
                  <span>{title}</span>
                </>
              )}
            </h2>
            {!phone && order}
          </div>
        )}
        {gaps.map((gap, index) => (
          <i key={index} className="gap" style={rect(gap)} />
        ))}
        {/* In the order they are seen, which is how keys and screen readers go through them. */}
        {[...board.row, ...archived].map((id) => {
          const candidate = named(id)!;
          return (
            <Card
              key={id}
              candidate={candidate}
              props={props}
              shape={shapeOf(id)}
              price={price}
              lead={phase === 'plain' || !board.chosen.includes(id) ? undefined : id !== front ? 'behind' : early ? 'up' : 'set'}
              best={!!verdicts?.get(id)?.best}
              reason={verdicts?.get(id)?.reasons[0]}
              picked={picked.includes(id)}
              first={picked[0] === id}
              last={picked.at(-1) === id}
              look={lookOf(candidate)}
              lacks={label}
              sharp={view === 'details' || picked.length <= FEW}
              carried={drag?.ids[0] === id ? drag.ids.length : 0}
              held={drag?.ids.includes(id) ? (drag.ids[0] === id ? 'first' : 'along') : undefined}
              act={act.current}
            />
          );
        })}
        {view === 'overview' && several && !phase && (
          <Pager ids={chosen} at={front!} name={named(front)!.name} onStep={board.step} />
        )}
        {view === 'compare' && (
          <div ref={lay} className="lay" tabIndex={0} role="region" aria-label={t('对比', 'Comparison')}>
            {rows ? (
              <CompareRows
                shown={compared}
                props={props}
                act={act.current}
                lookOf={lookOf}
                faces={
                  labels.length > 0 && (
                    <Segmented
                      label={t('选择要对比的图片', 'Which pictures to compare')}
                      options={faces}
                      value={label}
                      onChange={face}
                    />
                  )
                }
              />
            ) : (
              <CompareTable shown={compared} props={props} />
            )}
          </div>
        )}
        {view === 'archive' && archived.length > 0 && (
          <div ref={above} className="atop">
            <h2>
              {t('这个对比里归档的候选', 'Archived candidates of this comparison')} <Count of={archived.length} />
            </h2>
          </div>
        )}
        {view === 'archive' && !archived.length && (
          <div className="nothing">
            <h2>{t('还没有归档的候选', 'No archived candidates')}</h2>
            <p className="sub">
              {t('归档的候选会保留在这里，可随时恢复。', 'Archived candidates stay here and can be restored at any time.')}
            </p>
          </div>
        )}
      </div>
      {view === 'details' && <Pager ids={row} at={at!} onStep={board.step} />}
      {ledge > 0 && view === 'overview' && <div className="ledge">{phone && order}</div>}
      {show.burst && <Confetti from={engine.boxes().get(front ?? '') ?? engine.basket} w={size.w} h={size.h} />}
      <p className="hide" role="status">
        {spoken}
      </p>
      <p className="hide" role="status">
        {board.told}
      </p>
      {view === 'overview' && picked.length > 0 && (
        <div className="selection" role="group" aria-label={t('已选候选的操作', 'Actions for the selection')}>
          <button
            ref={pile}
            type="button"
            className="pile"
            aria-hidden="true"
            tabIndex={-1}
            style={{ '--of': Math.min(picked.length, 4) } as CSSProperties}
            onClick={advance}
          >
            <Thumbs of={picked.map((id) => named(id)!)} trip={props.trip} />
          </button>
          <span className="grow" role="status">
            <span className={phone ? 'hide' : undefined}>{t('已选 {n} 个', '{n} selected', { n: picked.length })}</span>
          </span>
          {picked.length < row.length && !phone && (
            <button type="button" className="tool" onClick={board.pickAll}>
              <Icon name="check" />
              {t('全选', 'Select all')}
            </button>
          )}
          <button
            type="button"
            className={phone ? 'round quiet' : 'tool quiet'}
            aria-label={t('取消选择', 'Clear selection')}
            onClick={board.clear}
          >
            <Icon name="close" />
            {!phone && t('取消选择', 'Clear selection')}
          </button>
          {loose.length > 0 && loose.length < movable.length && (
            <Menu
              label={t('调整顺序', 'Change the order')}
              icon="move"
              items={[
                { label: t('移到最前', 'Move to the front'), icon: 'first', run: () => board.shift(loose, -Infinity) },
                { label: t('向前移动', 'Move earlier'), icon: 'back', run: () => board.shift(loose, -1) },
                { label: t('向后移动', 'Move later'), icon: 'next', run: () => board.shift(loose, 1) },
                { label: t('移到最后', 'Move to the end'), icon: 'last', run: () => board.shift(loose, Infinity) },
              ]}
            />
          )}
          {canEdit && (
            <button
              type="button"
              className={phone ? 'round file' : 'tool file'}
              aria-label={t('归档', 'Archive')}
              {...tip(t('归档', 'Archive'), 'a')}
              onClick={() => void board.archive(picked)}
            >
              <Icon name="archive" />
              {!phone && t('归档', 'Archive')}
            </button>
          )}
          {picked.length > 1 ? (
            <CompareButton count={picked.length} onClick={advance} />
          ) : (
            <button
              type="button"
              className="trek-btn trek-btn--primary"
              {...tip(t('查看详情', 'View details'), '2')}
              onClick={advance}
            >
              <Icon name="expand" />
              {t('查看详情', 'View details')}
            </button>
          )}
        </div>
      )}
      {(view === 'overview' || view === 'details') && comparison.candidates.length > 0 && (
        <button
          ref={basket}
          type="button"
          className="basket"
          data-over={drag?.over || undefined}
          aria-label={t(
            '打开归档，{n} 个候选',
            'Open the archive, {n, plural, one {# candidate} other {# candidates}}',
            { n: archived.length },
          )}
          {...tip(t('打开归档的候选', 'Open the archived candidates'), 's')}
          onClick={board.browse}
        >
          {drag && canEdit && <span className="hint">{t('归档', 'Archive')}</span>}
          <span className="bin" data-full={archived.length ? '' : undefined}>
            <Basket />
            {archived.length > 0 && <b>{archived.length}</b>}
          </span>
        </button>
      )}
      {drag && (view === 'archive' || view === 'compare') && (
        <div className="zone" data-over={drag.over || undefined} style={rect(engine.zone)}>
          <span>{view === 'archive' ? t('恢复', 'Restore') : t('移出对比', 'Remove from comparison')}</span>
        </div>
      )}
      <Notices />
      <Presence>
        {named(zoomed) && (
          <Viewer
            trip={props.trip}
            candidate={named(zoomed)!}
            first={lookOf(named(zoomed)!)}
            onClose={(picture) => {
              if (picture) look(zoomed!, picture);
              setZoomed(null);
            }}
          />
        )}
      </Presence>
    </div>
  );
}

// The first few of them, one behind the other.
function Thumbs({ of, trip }: { of: Candidate[]; trip: string }) {
  return of
    .slice(0, 4)
    .map((candidate, index) => (
      <Cover key={candidate.id} trip={trip} candidate={candidate} style={{ '--index': index } as CSSProperties} />
    ));
}

// Pulled towards the start of a line, the next picture comes in.
const ahead = (dx: number) => -Math.sign(dx);

// Which of the candidates is in front, between the buttons for the ones beside it. With a `name` it is about those that were chosen.
function Pager({ ids, at, name, onStep }: { ids: string[]; at: string; name?: string; onStep: (by: number) => void }) {
  const place = ids.indexOf(at);
  const [previous, next] = name
    ? [t('上一个已选定的候选', 'Previous chosen candidate'), t('下一个已选定的候选', 'Next chosen candidate')]
    : [t('上一个候选', 'Previous candidate'), t('下一个候选', 'Next candidate')];
  const turn = (label: string, by: number, icon: 'back' | 'next') => (
    <button
      type="button"
      className="round"
      aria-label={label}
      {...tip(label, arrowOf(by))}
      disabled={!goesRound(ids.length) && !ids[place + by]}
      onClick={() => onStep(by)}
    >
      <Icon name={icon} />
    </button>
  );
  return (
    <div className="pager">
      {turn(previous, -1, 'back')}
      <span className="at sub" role="status">
        <span aria-hidden={!!name}>
          {place + 1} / {ids.length}
        </span>
        {name && (
          <span className="hide">
            {t('已选定 {n} 个，第 {at} 个：{name}', 'Chosen {at} of {n}: {name}', { n: ids.length, at: place + 1, name })}
          </span>
        )}
      </span>
      {turn(next, 1, 'next')}
    </div>
  );
}

const HomeButton = ({ onClick }: { onClick: () => void }) => (
  <button
    type="button"
    className="round home"
    aria-label={t('返回总览', 'Back to overview')}
    {...tip(t('返回总览', 'Back to overview'), '1')}
    onClick={onClick}
  >
    <Icon name="overview" />
  </button>
);

export const SettingsButton = ({ onClick }: { onClick: () => void }) => (
  <button
    type="button"
    className="round"
    aria-label={t('编辑对比', 'Edit comparison')}
    {...tip(t('编辑对比', 'Edit comparison'))}
    onClick={onClick}
  >
    <Icon name="settings" />
  </button>
);

const CompareButton = ({ count, onClick }: { count: number; onClick: () => void }) => (
  <button
    type="button"
    className="trek-btn trek-btn--primary"
    aria-label={t('对比 {n} 个候选', 'Compare {n, plural, one {# candidate} other {# candidates}}', { n: count })}
    {...tip(t('对比选中的候选', 'Compare selected candidates'), '3')}
    onClick={onClick}
  >
    <Icon name="compare" />
    {t('对比', 'Compare')}
    <Count of={count} />
  </button>
);
