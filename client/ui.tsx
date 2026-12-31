import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import {
  asNumber,
  count,
  dateRange,
  daysAfter,
  fullDate,
  isRtl,
  monthName,
  plain,
  readDate,
  readTime,
  t,
  weekdays,
  yearName,
} from './i18n';
import type { Member } from './api';

// Whether TREK shows its phone layout. The controls that differ between the two ask for it here.
export const Phone = createContext(false);

// Whether a key still belongs to the input method. Safari sends the Enter that takes its word after it has ended, as key 229.
export const composing = (event: ReactKeyboardEvent | KeyboardEvent) => {
  const { isComposing, keyCode } = 'nativeEvent' in event ? event.nativeEvent : event;
  return isComposing || keyCode === 229;
};

const COLOURS = ['#6d5bd0', '#0d7d55', '#b4532a', '#1d6fb8', '#a63d74', '#5f7327'];

export const colourOf = ({ place }: Pick<Member, 'place'>) => COLOURS[place % COLOURS.length];

// `bare` is one with the name beside it.
export function Avatar({ member, style, late, bare }: { member: Member; style?: CSSProperties; late?: boolean; bare?: boolean }) {
  const hint = late ? t('{name} 尚未完成打分', '{name} is still scoring', { name: member.name }) : member.name;
  return (
    <span
      className="avatar"
      data-late={late || undefined}
      {...(bare ? { 'aria-hidden': true } : tip(hint))}
      style={{ background: colourOf(member), ...style }}
    >
      {[...member.name][0]?.toUpperCase()}
    </span>
  );
}

// Lines on a 24px grid, drawn as in Fieldnotes and by its paths where it has the same icon. The stylesheet sets their weight.
// The basket for what is archived is in two parts, so its lid can open.
const LID = 'M5 7h14M10 4h4l1 3H9z';
const BIN = 'M7 7l.8 13h8.4L17 7M10 10v6M14 10v6';
const PATHS = {
  plus: 'M12 5v14M5 12h14',
  close: 'm6 6 12 12M18 6 6 18',
  more: [5, 12, 19].map((x) => `M${x - 2} 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0Z`).join(''),
  map: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11ZM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  open: 'M13.5 4.5h6v6M19.5 4.5 11 13M17.5 13.5v4.5a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V8A1.5 1.5 0 0 1 6 6.5h4.5',
  edit: 'm4 16.5-.8 4.3 4.3-.8L19 8.5a2.1 2.1 0 0 0-3-3zM14.5 7l2.5 2.5',
  back: 'm15 5-7 7 7 7',
  next: 'm9 5 7 7-7 7',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  archive: LID + BIN,
  // For a whole comparison, so that it is not taken for the basket of the candidates.
  shelve: 'M4 4h16a1 1 0 0 1 1 1v2.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM5 8.5V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8.5M10 12.5h4',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM9.4 9.4a2.7 2.7 0 1 1 3.9 2.4c-.8.4-1.3 1-1.3 2M12 16.8h.01',
  criteria: 'M4 6h16M4 12h9M4 18h9M18 14v6M15 17h6',
  settings: 'M4 7h8M18 7h2M4 17h2M12 17h8M15 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM9 20a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  delete: 'M5 7h14M10 4h4l1 3H9zM7 7l.8 13h8.4L17 7M10.3 11.5l3.4 4.5M13.7 11.5l-3.4 4.5',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  minus: 'M5 12h14',
  copy: 'M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2ZM4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2',
  expand: 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7',
  compare: 'M5 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z',
  filter: 'M4 7h16M7 12h10M10 17h4',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM15.3 15.3 20 20',
  down: 'm6 9 6 6 6-6',
  up: 'm6 15 6-6 6 6',
  descending: 'M4 6h9M4 12h7M4 18h5M17.5 5v14M14 15.5l3.5 3.5 3.5-3.5',
  ascending: 'M4 6h5M4 12h7M4 18h9M17.5 19V5M14 8.5 17.5 5 21 8.5',
  move: 'M8 19V5M4.5 8.5 8 5l3.5 3.5M16 5v14M12.5 15.5 16 19l3.5-3.5',
  first: 'm18 5-7 7 7 7M6 5v14',
  last: 'm6 5 7 7-7 7M18 5v14',
  overview: 'M4.5 4h5a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-.5.5h-5a.5.5 0 0 1-.5-.5v-6a.5.5 0 0 1 .5-.5ZM14.5 4h5a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-.5.5h-5a.5.5 0 0 1-.5-.5v-6a.5.5 0 0 1 .5-.5ZM4.5 14h5a.5.5 0 0 1 .5.5v5a.5.5 0 0 1-.5.5h-5a.5.5 0 0 1-.5-.5v-5a.5.5 0 0 1 .5-.5ZM14.5 14h5a.5.5 0 0 1 .5.5v5a.5.5 0 0 1-.5.5h-5a.5.5 0 0 1-.5-.5v-5a.5.5 0 0 1 .5-.5Z',
  restore: 'M4 12a8 8 0 1 0 2.35-5.65L4 8.5M4 4v4.5h4.5',
  link: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7L11.8 5.2M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7',
  picture: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM9 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM21 15l-3.1-3.1a2 2 0 0 0-2.8 0L6 21',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3 2',
  list: 'M10 6h11M10 12h11M10 18h11M3 6l1 1 2-2M3 12l1 1 2-2M3 18l1 1 2-2',
  bold: 'M6 4h7.5a4 4 0 0 1 0 8H6zM6 12h8.5a4 4 0 0 1 0 8H6z',
  italic: 'M19 4h-9M14 20H5M15 4 9 20',
  strike: 'M16.5 7A4.5 4.5 0 0 0 12 4c-3 0-5 1.6-5 4 0 1.7 1 3 3 4M4 12h16M14.5 12c1.7.9 2.5 2.2 2.5 3.8 0 2.5-2 4.2-5 4.2-2.7 0-4.6-1.2-5.3-3.4',
  code: 'm16 18 6-6-6-6M8 6l-6 6 6 6',
  bullets: 'M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01',
  numbers: 'M11 6h10M11 12h10M11 18h10M4 4.5 5.5 4v5M4 9h3M4 15.5a1.5 1.5 0 1 1 2.6 1L4 20h3',
  quote:
    'M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z' +
    'M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z',
  note: 'M15 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9ZM15 3v6h6M7 13h7M7 17h5',
  phone: 'M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z',
  mail: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM22 7l-9 5.7a2 2 0 0 1-2 0L2 7',
  calendar: 'M8 2v4M16 2v4M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM3 10h18',
};
export const Glyph = ({ path, name = '' }: { path: string; name?: string }) => (
  <svg className={`icon ${name}`} viewBox="0 0 24 24" aria-hidden="true">
    <path d={path} />
  </svg>
);
export type IconName = keyof typeof PATHS;
export const Icon = ({ name }: { name: IconName }) => <Glyph path={PATHS[name]} name={`icon-${name}`} />;

export const Basket = () => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d={BIN} />
    <path className="lid" d={LID} />
  </svg>
);

export const MAC = /Mac|iPhone|iPad/.test(navigator.platform);
const CAPS: Record<string, string> = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Escape: 'Esc' };
const capOf = (key: string) => {
  if (key === 'Space') return t('空格', 'Space');
  if (key === 'Shift') return MAC ? '⇧' : 'Shift';
  return CAPS[key] ?? key.replace(/^.$/, (letter) => letter.toUpperCase());
};
// `Shift+ArrowLeft` as it reads on the keys.
export const keyText = (keys: string) => keys.split('+').map(capOf).join(' ');
// What a control does, for the pointer that rests on it, and the key that does the same, as screen readers take it: `Shift+ArrowLeft`.
export const tip = (text: string, key?: string) => ({ 'data-tip': text, 'aria-keyshortcuts': key });
// Words that are cut off where they stand. As long as they are not, there is nothing to say.
export const cut = (text: string) => ({ 'data-tip': text, 'data-cut': '' });
const isCut = (element: Element) =>
  [element, ...element.querySelectorAll('*')].some((one) => one.scrollWidth > one.clientWidth + 1 && one.clientWidth > 0);

const TIP_MS = 500;
// The browser's own hints cannot tell a key from the words before it. In the top layer, so that no dialog covers it.
export function Tips() {
  const [now, setNow] = useState<{ text: string; keys?: string; box: DOMRect } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer = 0;
    let on: Element | null = null;
    // Whether the focus is being moved by the keyboard. Once a pointer is used, it goes where the program puts it.
    let keyed = false;
    const hide = () => {
      window.clearTimeout(timer);
      setNow(null);
    };
    const point = (target: EventTarget | null) => {
      const element = target instanceof Element ? target.closest<HTMLElement>('[data-tip]') : null;
      if (element === on) return;
      hide();
      on = element;
      if (!element) return;
      timer = window.setTimeout(() => {
        const { tip: text, cut } = element.dataset;
        if (!element.isConnected || (cut !== undefined && !isCut(element.closest('.rise') ?? element))) return;
        setNow({ text: text!, keys: element.getAttribute('aria-keyshortcuts') ?? undefined, box: element.getBoundingClientRect() });
      }, TIP_MS);
    };
    // Not `pointerover`, which also comes when something appears under a pointer that rests.
    const moved = (event: PointerEvent) => event.pointerType === 'mouse' && point(event.target);
    const focused = ({ target }: Event) => point(keyed && (target as Element).matches(':focus-visible') ? target : null);
    const away = [
      ['pointerdown', () => ((keyed = false), hide())],
      ['keydown', () => ((keyed = true), hide())],
      ['scroll', hide],
      ['wheel', hide],
    ] as const;
    // Of a Tab that led into the frame from outside, only the release arrives here.
    const entered = (event: KeyboardEvent) => {
      if (keyed || event.key !== 'Tab') return;
      keyed = true;
      focused(event);
    };
    document.addEventListener('pointermove', moved);
    document.addEventListener('focusin', focused);
    document.addEventListener('keyup', entered);
    for (const [name, run] of away) document.addEventListener(name, run, { capture: true, passive: true });
    return () => {
      hide();
      document.removeEventListener('pointermove', moved);
      document.removeEventListener('focusin', focused);
      document.removeEventListener('keyup', entered);
      for (const [name, run] of away) document.removeEventListener(name, run, { capture: true });
    };
  }, []);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!now || !element) return;
    element.showPopover?.();
    const { offsetWidth: wide, offsetHeight: high } = element;
    const { box } = now;
    const left = Math.max(8, Math.min(box.left + (box.width - wide) / 2, window.innerWidth - wide - 8));
    // Above it where there is no room below, and never beyond the window.
    const top = box.bottom + 6 + high > window.innerHeight ? Math.max(8, box.top - high - 6) : box.bottom + 6;
    Object.assign(element.style, { left: `${left}px`, top: `${top}px` });
  }, [now]);
  return (
    now && (
      <div ref={ref} popover="manual" className="tip" aria-hidden="true">
        {now.text}
        {now.keys?.split(' ').map((key) => (
          <kbd key={key}>{keyText(key)}</kbd>
        ))}
      </div>
    )
  );
}

// Short facts on one line, as in "2 guests · 1 room". Where the line breaks, the dot between them goes. `last` stays with the last one.
export const Dots = ({ text, last }: { text: string | ReactNode[]; last?: ReactNode }) => (
  <span className="dotted">
    <span>
      {(typeof text === 'string' ? text.split(' · ') : text).map((part, index, all) => (
        <span key={index}>
          {index > 0 && <i> · </i>}
          {part}
          {index === all.length - 1 && last}
        </span>
      ))}
    </span>
  </span>
);

// How many, after the words it belongs to. A bracket would carry its own space on one side only.
export const Count = ({ of }: { of: number }) => <b className="count">{of}</b>;

type Action = { label: string; run: () => void };
type Notice = { text: string; trouble: boolean; action?: Action };
let notice: Notice | null = null;
let fading = 0;
const watching = new Set<() => void>();
function show(next: Notice | null) {
  notice = next;
  watching.forEach((tell) => tell());
}
const fade = () => {
  window.clearTimeout(fading);
  // More than a few words take longer to read.
  const lasting = notice && (notice.trouble || notice.action || notice.text.length > 30);
  fading = window.setTimeout(() => show(null), lasting ? 8000 : 3000);
};
const hold = () => window.clearTimeout(fading);
export function notify(level: 'success' | 'error', text: string, action?: Action) {
  show({ text, trouble: level === 'error', action });
  fade();
}

// The older way: the frame TREK runs a plugin in has no right to the newer one. What is copied stands next to `beside` for a moment, as a
// dialog takes the focus back from anything outside it.
export function copyText(text: string, beside: HTMLElement) {
  const held = document.activeElement as HTMLElement | null;
  const area = document.createElement('textarea');
  area.value = text;
  beside.after(area);
  area.select();
  const copied = document.execCommand('copy');
  area.remove();
  held?.focus({ preventScroll: true });
  return copied;
}

// Something that can be undone stays while the pointer or the focus is on it.
const said = ({ text, trouble, action }: Notice) => (
  <p
    className={`notice${trouble ? ' bad' : ''}`}
    onPointerEnter={(event) => event.pointerType === 'mouse' && hold()}
    onPointerLeave={fade}
    onFocus={hold}
    onBlur={fade}
  >
    <span>{text}</span>
    {action && (
      <button
        type="button"
        onClick={() => {
          show(null);
          action.run();
        }}
      >
        {action.label}
      </button>
    )}
  </p>
);

// Rendered on the page and again in every open dialog, because a modal dialog covers and silences the page behind it.
export function Notices() {
  const now = useSyncExternalStore(
    (tell) => {
      watching.add(tell);
      return () => watching.delete(tell);
    },
    () => notice,
  );
  return (
    <div className="notices">
      <div role="status">{now && !now.trouble && said(now)}</div>
      <div role="alert">{now?.trouble && said(now)}</div>
    </div>
  );
}

export const LEAVE_MS = 160;
const Leaving = createContext(false);

// Keeps a closed dialog on screen just long enough to leave.
export function Presence({ children }: { children: ReactNode }) {
  const last = useRef<ReactNode>(null);
  const around = useContext(Leaving);
  const [, refresh] = useState(0);
  if (children) last.current = children;
  const leaving = !children && last.current !== null;
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => {
      last.current = null;
      refresh((count) => count + 1);
    }, LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [leaving]);
  return <Leaving.Provider value={leaving || around}>{last.current}</Leaving.Provider>;
}

// Marks what cannot be left empty. A screen reader hears it from the field.
export const Required = () => <i className="required" aria-hidden="true" />;

type Name = {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  max: number;
  error?: string;
  first?: boolean;
};

// Laid out as the editors in TREK: the name on top in the band that stays, what belongs together in sections, and the buttons below.
export function Dialog({
  does,
  about,
  title,
  name,
  tile,
  tint,
  wide,
  asks,
  at,
  guard,
  action,
  also,
  busy,
  saving,
  extra,
  aside,
  drawer,
  onSave,
  onClose,
  children,
}: {
  // What the dialog is for, and what it belongs to.
  does: string;
  about: string;
  title?: string;
  // In place of the title, where the dialog is what gives the name.
  name?: Name;
  tile: ReactNode;
  tint?: string;
  wide?: boolean;
  // It only asks something, so it is as small as that.
  asks?: boolean;
  // The part it is opened for, by its `data-part`.
  at?: string;
  // Everything entered. Once it differs from what it was first, closing asks.
  guard?: unknown;
  action?: string;
  // The other answer to it.
  also?: { label: string; run: () => void };
  // It cannot be saved yet, or what it holds is on its way and changes no more.
  busy?: boolean;
  saving?: boolean;
  extra?: ReactNode;
  // What else can be done with it, as a button of its own in the other corner. One that `leaves` first asks about what was entered.
  aside?: { label: string; icon: IconName; tone?: 'danger'; leaves?: boolean; run: () => void };
  // What is pulled up from the buttons. While it is open it covers the form, so it closes before the dialog, and for whatever takes the
  // focus below it.
  drawer?: { open: boolean; close: () => void; content: ReactNode };
  onSave?: () => void;
  onClose: () => void;
  // `leave` first asks about what was entered, as closing does.
  children: ReactNode | ((leave: (then: () => void) => void) => ReactNode);
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const leaving = useContext(Leaving);
  const asking = useRef(false);
  const entered = JSON.stringify(guard);
  const [before, setBefore] = useState(entered);
  if (before === undefined && entered !== undefined) setBefore(entered);
  async function close(then = onClose) {
    if (asking.current) return;
    asking.current = true;
    const sure =
      entered === before ||
      (await window.trek.confirm({
        message: t('放弃未保存的内容？', 'Discard unsaved changes?'),
        confirmLabel: t('放弃', 'Discard'),
        cancelLabel: t('继续填写', 'Keep editing'),
        danger: true,
      }));
    asking.current = false;
    if (sure) then();
  }
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    // Opening put the caret at the end of the name for a moment, and a long one stays scrolled there.
    dialog.querySelector('.title')?.scrollTo?.(0, 0);
    // A field that has the focus would raise the keyboard of a phone at the first touch of anything else.
    const first = !matchMedia('(pointer: coarse)').matches && dialog.querySelector<HTMLElement>('[data-first]');
    const part = !!at && dialog.querySelector(`[data-part="${at}"]`);
    const fields = 'input:not([hidden]), select, textarea, [role=combobox], [role=slider]';
    const wanted = part && (part.querySelector<HTMLElement>(fields) ?? part.querySelector('button'));
    if (part) part.scrollIntoView?.({ block: 'center' });
    (wanted || first || dialog).focus({ preventScroll: true });
    // Words that are there are continued, not preceded.
    if (wanted instanceof HTMLTextAreaElement) wanted.setSelectionRange(wanted.value.length, wanted.value.length);
    // Closing hands the focus back to whatever opened it.
    return () => dialog.close();
  }, []);
  // Whoever saves from a field finds it again if that was refused.
  useLayoutEffect(() => {
    if (!saving) return;
    const last = document.activeElement as HTMLElement | null;
    return () => last?.focus({ preventScroll: true });
  }, [saving]);
  // Goes to a field that keeps the form from being saved, with its name above it and what is said about it below.
  function show(field: HTMLElement) {
    // The drawer lies over the form, and one that has the focus already does not close it by getting it.
    drawer?.close();
    field.focus({ preventScroll: true });
    const told = field.closest(':has(> .error)') ?? field;
    (told.closest('.field') ?? told).scrollIntoView({ block: 'nearest' });
  }
  // The keyboard of a phone covers the lower half, so whatever is typed into moves above it.
  function reveal({ target }: { target: Element }) {
    if (!matchMedia('(pointer: coarse)').matches || !target.matches('.body :is(input:not([type="date"], [type="time"]), textarea)')) return;
    window.setTimeout(() => target.closest('.field, .tile, .criteria > li')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60);
  }
  // A press beside the dialog closes it, unless it began inside, as when words are selected.
  const outside = useRef(false);
  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      className={`${wide ? 'wider' : asks ? 'asks' : ''}${leaving ? ' leaving' : ''}`}
      inert={leaving}
      aria-label={title ? `${does} ${title}` : does}
      style={{ '--type': tint } as CSSProperties}
      onFocus={reveal}
      onPointerDown={(event) => (outside.current = event.target === ref.current)}
      onClick={(event) => {
        if (outside.current && event.target === ref.current) void close();
      }}
      onCancel={(event) => {
        if (event.target === ref.current) {
          event.preventDefault();
          if (drawer?.open) drawer.close();
          else void close();
        }
      }}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (busy || saving) return;
          // What a field could not read is not what it holds, so it is not saved around it.
          const unread = ([...event.currentTarget.elements] as HTMLInputElement[]).find((field) => field.validity?.customError);
          if (unread) {
            show(unread);
            return notify('error', unread.validationMessage);
          }
          onSave?.();
          window.setTimeout(() => {
            const wrong = ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
            if (wrong) show(wrong);
          });
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || composing(event)) return;
          event.preventDefault();
          event.currentTarget.requestSubmit();
        }}
      >
        <header>
          <span className="tile-icon" inert={saving}>{tile}</span>
          <div className="grow" inert={saving}>
            <span className="eyebrow"><Dots text={name || title ? `${does} · ${about}` : about} /></span>
            {name ? (
              <span className="titled">
                <input
                  className="title"
                  aria-label={t('名称', 'Name')}
                  aria-invalid={!!name.error}
                  aria-required
                  data-first={name.first || undefined}
                  autoComplete="off"
                  placeholder={name.placeholder}
                  maxLength={name.max}
                  value={name.value}
                  onChange={(event) => name.onChange(event.target.value)}
                />
                <Required />
              </span>
            ) : (
              <h2>{title ?? does}</h2>
            )}
            {name?.error && (
              <em className="error" role="alert">
                {name.error}
              </em>
            )}
          </div>
          <button
            type="button"
            className="round"
            aria-label={t('关闭', 'Close')}
            {...tip(t('关闭', 'Close'))}
            onClick={() => close()}
          >
            <Icon name="close" />
          </button>
        </header>
        <div className="body" inert={saving} onFocus={() => drawer?.open && drawer.close()}>
          {typeof children === 'function' ? children((then) => void close(then)) : children}
        </div>
        {drawer && <div className="pulls" inert={saving}>{drawer.content}</div>}
        <footer>
          {aside && (
            <button
              type="button"
              className={`round ${aside.tone ?? 'quiet'}`}
              aria-label={aside.label}
              {...tip(aside.label)}
              disabled={busy || saving}
              onClick={() => (aside.leaves ? void close(aside.run) : aside.run())}
            >
              <Icon name={aside.icon} />
            </button>
          )}
          <span className="grow sub" inert={saving}>{extra}</span>
          <button
            type="button"
            className="trek-btn trek-btn--secondary"
            data-first={action || name ? undefined : ''}
            onClick={() => close()}
          >
            {action ? t('取消', 'Cancel') : t('关闭', 'Close')}
          </button>
          {also && (
            <button type="button" className="trek-btn trek-btn--secondary" disabled={busy || saving} onClick={also.run}>
              {also.label}
            </button>
          )}
          {action && (
            <button type="submit" className="trek-btn trek-btn--primary" disabled={busy || saving}>
              {action}
            </button>
          )}
        </footer>
      </form>
      <Notices />
    </dialog>
  );
}

type SectionProps = { icon: IconName; title: string; part?: string; beside?: ReactNode; children: ReactNode };
export function Section({ icon, title, part, beside, children }: SectionProps) {
  return (
    <section className="part" aria-label={title} data-part={part}>
      <div className="head">
        <h3>
          <Icon name={icon} />
          {title}
        </h3>
        {beside}
      </div>
      {children}
    </section>
  );
}

// Fields that are seldom needed, behind the words for what they hold.
export function Fold({
  label,
  holds,
  open: forced,
  children,
}: {
  label: string;
  holds: string[];
  open?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="fold">
      <button type="button" aria-expanded={open || !!forced} onClick={() => setOpen(!open)}>
        {label}
        <span className="sub">
          <Dots text={holds} />
        </span>
        <Icon name="down" />
      </button>
      {(open || forced) && children}
    </div>
  );
}

export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly (readonly [T, string, ReactNode?])[];
  value: T;
  onChange: (value: T) => void;
}) {
  const index = options.findIndex(([id]) => id === value);
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const box = current.current?.closest('.segmented');
    if (box && box.scrollWidth > box.clientWidth) current.current!.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [value]);
  return (
    <div className="segmented" role="group" aria-label={label}>
      <div style={{ '--index': index, '--of': options.length } as CSSProperties}>
        {index >= 0 && <i />}
        {options.map(([id, text, icon]) => (
          <button
            type="button"
            key={id}
            ref={id === value ? current : null}
            {...cut(text)}
            aria-pressed={id === value}
            onClick={() => onChange(id)}
          >
            {icon}
            <span>{text}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

const EDGE = 8;
// What opens from a control. It lies outside the parts that scroll, so nothing cuts it off, but in the open dialog, which covers the rest.
// `onClose` says whether the focus goes back to that control. `focus` is what takes it first.
export function Hanging({
  from,
  focus,
  onClose,
  className,
  children,
  ...rest
}: Omit<HTMLAttributes<HTMLDivElement>, 'onClose'> & {
  from: RefObject<HTMLElement | null>;
  focus?: string;
  onClose: (back: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const placed = useRef(() => {});
  // Whatever it hangs from may move with what is chosen in it.
  useLayoutEffect(() => placed.current());
  useLayoutEffect(() => {
    const place = (placed.current = () => {
      const [box, own] = [from.current!.getBoundingClientRect(), ref.current!];
      const { innerWidth: w, innerHeight: h } = window;
      const up = box.bottom + own.offsetHeight + 12 > h && box.top > h - box.bottom;
      // For a list that gets longer while somebody types into what it hangs from, and is not to cover that.
      own.style.setProperty('--room', `${(up ? box.top : h - box.bottom) - 4 - EDGE}px`);
      // It hangs from whichever end of the control has more room, and never goes past the edge.
      const ends = box.left + box.right > w;
      const side = Math.max(EDGE, Math.min(ends ? w - box.right : box.left, w - own.offsetWidth - EDGE));
      const high = up ? h - box.top + 4 : box.bottom + 4;
      Object.assign(own.style, {
        ...{ left: 'auto', right: 'auto', top: 'auto', bottom: 'auto' },
        [ends ? 'right' : 'left']: `${side}px`,
        [up ? 'bottom' : 'top']: `${Math.max(EDGE, Math.min(high, h - own.offsetHeight - EDGE))}px`,
        transformOrigin: `${ends ? '100%' : '0'} ${up ? '100%' : '0'}`,
      });
    });
    ref.current!.style.setProperty('--from', `${from.current!.offsetWidth}px`);
    place();
    if (focus) ref.current!.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
    const within = (target: EventTarget | null) =>
      [ref, from].some(({ current }) => current?.contains(target as Node));
    const leave = ({ target }: Event) => !within(target) && close.current(false);
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || composing(event)) return;
      event.preventDefault();
      event.stopPropagation();
      close.current(true);
    };
    const scrolled = ({ target }: Event) => !ref.current?.contains(target as Node) && place();
    document.addEventListener('pointerdown', leave, true);
    document.addEventListener('focusin', leave);
    document.addEventListener('keydown', key, true);
    document.addEventListener('scroll', scrolled, true);
    window.addEventListener('resize', place);
    return () => {
      document.removeEventListener('pointerdown', leave, true);
      document.removeEventListener('focusin', leave);
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('scroll', scrolled, true);
      window.removeEventListener('resize', place);
    };
  }, []);
  return createPortal(
    <div ref={ref} className={`menu ${className ?? ''}`} {...rest}>
      {children}
    </div>,
    from.current!.closest('dialog') ?? document.body,
  );
}

type MenuItem = {
  label: string;
  // Said more quietly below it.
  under?: string;
  run: () => void;
  tone?: 'file' | 'danger';
  icon?: IconName | ReactElement;
  on?: boolean;
  // The first of a choice of its own, below a line.
  apart?: boolean;
};

export function Menu({
  label,
  icon,
  text,
  face,
  hint = tip(label),
  items,
}: {
  label: string;
  icon?: IconName;
  text?: string;
  // What the pointer that rests on it is told, if not its label.
  hint?: ReturnType<typeof tip>;
  // In place of an icon and a text.
  face?: ReactNode;
  // Where some are `on`, they are choices, and those are the ones that stand.
  items: MenuItem[];
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = (back: boolean) => {
    setOpen(false);
    if (back) button.current?.focus();
  };
  const choices = items.some(({ on }) => on);
  function keys(event: ReactKeyboardEvent<HTMLDivElement>) {
    const all = [...event.currentTarget.querySelectorAll('button')];
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[event.key];
    if (to === undefined && event.key !== 'Tab') return;
    event.preventDefault();
    if (to === undefined) close(true);
    else all.at(to % all.length)!.focus();
  }
  return (
    <>
      <button
        type="button"
        ref={button}
        className={face ? 'kind' : text ? 'link' : 'round'}
        aria-label={label}
        {...(!text && hint)}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(event) => {
          event.stopPropagation();
          setOpen(!open);
        }}
      >
        {face}
        {icon && <Icon name={icon} />}
        {text}
      </button>
      {open && (
        <Hanging
          role="menu"
          aria-label={label}
          from={button}
          focus={choices ? '[aria-checked="true"]' : 'button'}
          onClose={close}
          onKeyDown={keys}
        >
          {items.map((item) => (
            <button
              type="button"
              role={choices ? 'menuitemradio' : 'menuitem'}
              aria-checked={choices ? !!item.on : undefined}
              key={item.label}
              className={item.tone}
              data-apart={item.apart || undefined}
              onClick={() => {
                // A dialog opened from here returns the focus to the button, not to a menu that is gone.
                close(true);
                item.run();
              }}
            >
              {typeof item.icon === 'string' ? <Icon name={item.icon} /> : item.icon}
              <span>
                {item.label}
                {item.under && <small>{item.under}</small>}
              </span>
              {item.on && <Icon name="check" />}
            </button>
          ))}
        </Hanging>
      )}
    </>
  );
}

// What goes into a field decides how wide it is: the stylesheet has a width for each kind, and lets text have the whole line.
const KINDS = {
  text: {},
  link: { type: 'url' },
  phone: { type: 'tel' },
  email: { type: 'email' },
  date: { type: 'date' },
  time: { type: 'time' },
  // A price, a coordinate or a name of one or two words.
  short: {},
  // Half of a rating.
  score: { inputMode: 'decimal' },
  amount: { inputMode: 'decimal' },
  number: { inputMode: 'decimal' },
  count: { inputMode: 'numeric' },
  unit: {},
} as const;
type Kind = keyof typeof KINDS;
type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & {
  kind?: Kind;
  value: string;
  wrong?: boolean;
  onChange: (value: string) => void;
};

export function Input({ kind = 'text', value, wrong, onChange, onFocus, onBlur, ...rest }: InputProps) {
  const [held, setHeld] = useState(false);
  // Large numbers are read in groups of three, and typed without them.
  const number = !held && ['amount', 'count'].includes(kind) ? asNumber(value) : null;
  return (
    <input
      className={`trek-input is-${kind}`}
      {...KINDS[kind]}
      aria-invalid={!!wrong}
      value={number === null ? value : count(number, 20)}
      onChange={(event) => onChange(event.target.value)}
      onFocus={(event) => {
        setHeld(true);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        setHeld(false);
        onBlur?.(event);
      }}
      {...rest}
    />
  );
}

// Words may be longer than one line. They stay one paragraph, so Enter saves, as in every other field.
export function Words({ value, onChange, label, max }: { value: string; onChange: (value: string) => void; label?: string; max: number }) {
  return (
    <textarea
      className="trek-input words"
      rows={1}
      aria-label={label}
      maxLength={max}
      value={value}
      onChange={(event) => onChange(event.target.value.replace(/\s*\n\s*/g, ' '))}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || composing(event) || event.metaKey || event.ctrlKey) return;
        event.preventDefault();
        event.currentTarget.form!.requestSubmit();
      }}
    />
  );
}

type Labelled = { label: string; icon?: ReactNode; required?: boolean; hint?: string; error?: string; part?: string; children: ReactNode };
export const Foot = ({ hint, error }: Pick<Labelled, 'hint' | 'error'>) =>
  error ? (
    <em className="error" role="alert">
      {error}
    </em>
  ) : (
    hint && <em className="sub">{hint}</em>
  );

export function Field({ label, icon, required, hint, error, part, children }: Labelled) {
  return (
    <label className="field" data-part={part}>
      <span>
        {icon}
        {label}
        {required && <Required />}
      </span>
      {children}
      <Foot hint={hint} error={error} />
    </label>
  );
}

// A checkbox with its words behind it. `mixed` stands for several of which only some are ticked.
export const Tick = ({
  label,
  icon,
  part,
  checked,
  mixed = false,
  disabled,
  onChange,
}: {
  label: ReactNode;
  icon?: ReactNode;
  part?: string;
  checked: boolean;
  mixed?: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) => (
  <label className="tick" data-part={part}>
    <input
      type="checkbox"
      className="check"
      ref={(box) => {
        if (box) box.indeterminate = mixed;
      }}
      checked={checked}
      disabled={disabled}
      onChange={(event) => onChange(event.target.checked)}
    />
    <span>
      {icon}
      {label}
    </span>
  </label>
);

// Several inputs that make up one answer, under one name. What is wrong with one of several stands in a span with that one.
export function Fields({ label, icon, error, part, children }: Omit<Labelled, 'hint'>) {
  return (
    <div className="field" role="group" aria-label={label} data-part={part}>
      <span aria-hidden="true">
        {icon}
        {label}
      </span>
      <div className="row">{children}</div>
      <Foot error={error} />
    </div>
  );
}

// Something shown that can be pressed anywhere to change it. A selection of its words, and what it holds to press, are left alone.
export const pressed = (run?: () => void) =>
  run &&
  ((event: ReactMouseEvent) => {
    if (getSelection()!.isCollapsed && !(event.target as Element).closest('button, a')) run();
  });
// The same for the keyboard and for screen readers, and the sign that it can be done.
export const Mend = ({ label, run }: { label: string; run: () => void }) => (
  <button type="button" className="mend" aria-label={t('编辑{label}', 'Edit {label}', { label })} onClick={run}>
    <Icon name="edit" />
  </button>
);

// A number of people or rooms: one more, one less, or typed.
export function Stepper({
  label,
  value,
  wrong,
  onChange,
}: {
  label: string;
  value: string;
  wrong?: boolean;
  onChange: (value: string) => void;
}) {
  const now = asNumber(value);
  const step = (by: 1 | -1, name: string, icon: IconName) => (
    <button
      type="button"
      aria-label={name}
      disabled={by < 0 ? !now || now <= 1 : (now ?? 0) >= 99}
      onClick={() => onChange(String(Math.max(1, Math.min(99, Math.round(now ?? 0) + by))))}
    >
      <Icon name={icon} />
    </button>
  );
  // The input comes first, so the label it stands in belongs to it.
  return (
    <span className="stepper" data-wrong={wrong || undefined}>
      <Input kind="count" value={value} wrong={wrong} maxLength={2} onChange={onChange} />
      {step(-1, t('减少{label}', 'Fewer: {label}', { label }), 'minus')}
      {step(1, t('增加{label}', 'More: {label}', { label }), 'plus')}
    </span>
  );
}

export type Option<T extends string = string> = {
  id: T;
  text: string;
  // Said more quietly beside it, and what else it is found by.
  also?: string;
  finds?: string;
  // On a line of its own below it.
  under?: string;
  // The last one of those that come first.
  last?: boolean;
  icon?: ReactNode;
  // The heading it stands under, together with those before and after it that have the same.
  head?: string;
};

// What is found by all of the words, first what begins with them.
export function matching<T extends { text: string; also?: string; finds?: string }>(options: T[], wanted: string): T[] {
  const words = plain(wanted).split(/\s+/);
  const begins = ({ text }: T) => Number(plain(text).startsWith(words[0]));
  // `1月` is not part of `11月`.
  const known = (finds: string, word: string) =>
    plain(finds).split(word).slice(0, -1).some((before) => !/\d$/.test(before) || !/^\d/.test(word));
  return options
    .filter(({ text, also = '', finds = '' }) => words.every((word) => plain(`${text} ${also}`).includes(word) || known(finds, word)))
    .sort((a, b) => begins(b) - begins(a));
}

// Those under one heading together, each with the place of its first one in the whole list.
const headed = <T extends string>(options: Option<T>[]) =>
  options.reduce<{ head?: string; from: number; options: Option<T>[] }[]>((all, option, from) => {
    if (all.length && all.at(-1)!.head === option.head) all.at(-1)!.options.push(option);
    else all.push({ head: option.head, from, options: [option] });
    return all;
  }, []);

// A list to choose from. The focus stays on what `keys` and `drives` are given to: the list, or the field that narrows it.
export function useListing<T extends string>({
  options,
  value,
  label,
  open = true,
  first = null,
  onPick,
}: {
  options: Option<T>[];
  value?: T;
  // Marked before anything else is.
  first?: number | null;
  label?: string;
  open?: boolean;
  onPick: (id: T) => void;
}) {
  const id = useId();
  // The marked one: the one that is chosen, until another is marked while it is open.
  const [marked, setAt] = useState(first);
  if (!open && marked !== first) setAt(first);
  const at = marked ?? options.findIndex((option) => option.id === value);
  const list = useRef<HTMLDivElement>(null);
  const moved = useRef(true);
  useLayoutEffect(() => {
    if (!open) moved.current = true;
  }, [open]);
  useLayoutEffect(() => {
    if (moved.current) list.current?.querySelector(at ? '[data-at]' : ':scope > *')?.scrollIntoView?.({ block: 'nearest' });
    moved.current = false;
  }, [at]);
  const go = (to: number) => {
    moved.current = true;
    setAt((to + options.length) % options.length);
  };
  return {
    at,
    setAt,
    go,
    keys(event: ReactKeyboardEvent) {
      if (composing(event) || !options.length) return;
      const step = { ArrowDown: at + 1, ArrowUp: at < 0 ? -1 : at - 1 }[event.key];
      if (step !== undefined) go(step);
      else if (event.key !== 'Enter' || event.metaKey || event.ctrlKey || !options[at]) return;
      else onPick(options[at].id);
      event.preventDefault();
      event.stopPropagation();
    },
    drives: { 'aria-controls': id, 'aria-activedescendant': options[at] && `${id}-${at}` },
    list: (
      <div ref={list} role="listbox" id={id} aria-label={label} className="options">
        {headed(options).map(({ head, from, options }) => {
          const lines = options.map((option, place) => {
            const index = from + place;
            return (
              <div
                key={option.id}
                role="option"
                id={`${id}-${index}`}
                aria-selected={option.id === value}
                data-value={option.id}
                data-at={index === at ? '' : undefined}
                data-last={option.last ? '' : undefined}
                // The field keeps the focus, and with it the keyboard of a phone.
                onMouseDown={(event) => event.preventDefault()}
                onPointerMove={(event) => event.pointerType === 'mouse' && index !== at && setAt(index)}
                onClick={() => onPick(option.id)}
              >
                {option.icon}
                <span>
                  {option.text}
                  {option.under && <small>{option.under}</small>}
                </span>
                {option.also && <span className="sub">{option.also}</span>}
                {option.id === value && <Icon name="check" />}
              </div>
            );
          });
          return head ? (
            <div key={head} role="group" aria-label={head}>
              <p role="presentation">
                {head}
              </p>
              {lines}
            </div>
          ) : (
            lines
          );
        })}
      </div>
    ),
  };
}

export function Listed<T extends string>({
  search,
  options,
  among = options,
  own,
  find,
  hint = own ? t('搜索，或输入其他名称', 'Search, or type another name') : t('搜索', 'Search'),
  max,
  ...rest
}: {
  search?: boolean;
  options: Option<T>[];
  // What a search goes through, if that is more than what is listed at first.
  among?: Option<T>[];
  // What else is typed can be taken as it is.
  own?: (typed: string) => Option<T>;
  // For a list that is there to be searched: how it is, in place of by its words. Typing starts at once, and Enter takes the first one.
  find?: (typed: string) => Option<T>[];
  // What stands in the field.
  hint?: string;
  max?: number;
  value?: T;
  label?: string;
  onPick: (id: T) => void;
}) {
  const [wanted, setWanted] = useState('');
  const typed = wanted.trim();
  const found = !typed ? options : find ? find(typed) : matching(among, typed).map((option) => ({ ...option, last: false }));
  if (typed && own && !found.some(({ text }) => plain(text) === plain(typed))) found.push(own(typed));
  const { at, list, keys, drives, setAt, go } = useListing({ options: found, first: find ? 0 : null, ...rest });
  // Without a field to type in, Space takes the marked one too, and a letter leads to the next one that begins with it.
  const letter = (event: ReactKeyboardEvent) => {
    keys(event);
    if (event.defaultPrevented || event.key.length > 1 || event.metaKey || event.ctrlKey) return;
    if (event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      if (found[at]) rest.onPick(found[at].id);
      return;
    }
    const next = [...found.keys()]
      .map((index) => (at + 1 + index) % found.length)
      .find((index) => plain(found[index].text).startsWith(plain(event.key)));
    if (next !== undefined) go(next);
  };
  return search ? (
    <>
      <label className="search">
        <Icon name="search" />
        <input
          type="search"
          role="combobox"
          aria-expanded
          aria-label={t('搜索', 'Search')}
          placeholder={hint}
          data-first={find && ''}
          autoComplete="off"
          enterKeyHint={own ? 'done' : 'search'}
          maxLength={max}
          value={wanted}
          onChange={(event) => {
            setWanted(event.target.value);
            setAt(find || event.target.value.trim() ? 0 : -1);
          }}
          onKeyDown={keys}
          {...drives}
        />
      </label>
      {list}
      {!found.length && (
        <p className="sub none" role="status">
          {t('没有匹配的结果', 'No matches')}
        </p>
      )}
    </>
  ) : (
    <div className="typed-in" tabIndex={-1} onKeyDown={letter} {...drives}>
      {list}
    </div>
  );
}

// A phone shows a longer list from its lower edge, with the search at the top, where the keyboard does not reach.
type SheetProps = { title: string; className?: string; onClose: () => void; children: ReactNode };
export function Sheet({ title, className = '', onClose, children }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const leaving = useContext(Leaving);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    (dialog.querySelector<HTMLElement>('[data-first]') ?? dialog).focus({ preventScroll: true });
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      className={`sheet ${className}${leaving ? ' leaving' : ''}`}
      inert={leaving}
      aria-label={title}
      onKeyDown={(event) => {
        // The browser would only empty a search field first.
        if (event.key !== 'Escape' || composing(event)) return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      onClick={(event) => event.target === ref.current && onClose()}
    >
      <header>
        <h2>{title}</h2>
        <button type="button" className="round" aria-label={t('关闭', 'Close')} onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      {children}
    </dialog>
  );
}

// What opens from a button: beside it, or on a phone from the lower edge.
export function Opened({
  open,
  from,
  title,
  onClose,
  children,
}: {
  open: boolean;
  from: RefObject<HTMLElement | null>;
  title: string;
  onClose: (back?: boolean) => void;
  children: ReactNode;
}) {
  if (!useContext(Phone))
    return (
      open && (
        <Hanging role="dialog" aria-label={title} className="holds" from={from} focus="input:not(:disabled), button" onClose={onClose}>
          {children}
        </Hanging>
      )
    );
  const sheet = open && (
    <Sheet title={title} className="sifts" onClose={onClose}>
      {children}
    </Sheet>
  );
  return createPortal(<Presence>{sheet}</Presence>, from.current?.closest('dialog') ?? document.body);
}

// A button and what opens from it, which gives the focus back when it closes.
export function useOpened<T extends HTMLElement>() {
  const [open, setOpen] = useState(false);
  const from = useRef<T>(null);
  const onClose = (back = true) => {
    setOpen(false);
    if (back) from.current?.focus();
  };
  return { open, from, onClose, toggle: () => setOpen(!open) };
}

type SelectProps<T extends string> = {
  value: T;
  options: Option<T>[];
  onChange: (value: T) => void;
  label?: string;
  required?: boolean;
  wrong?: boolean;
  // For a list too long to look through.
  search?: boolean;
};

// Looks and works as the lists of TREK do.
function Picker<T extends string>({ value, options, onChange, label, required, wrong, search }: SelectProps<T>) {
  const phone = useContext(Phone);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = (back = true) => {
    setOpen(false);
    if (back) button.current?.focus();
  };
  const now = options.find(({ id }) => id === value);
  const list = (
    <Listed
      {...{ options, value, label, search }}
      onPick={(id) => {
        close();
        onChange(id);
      }}
    />
  );
  const parts = options.length < 60 ? [...new Set(options.map(({ text }) => text))] : [now?.text ?? ''];
  return (
    <span className="select">
      <button
        type="button"
        ref={button}
        role="combobox"
        className="trek-input"
        aria-label={label}
        aria-required={required}
        aria-invalid={!!wrong}
        aria-haspopup={phone ? 'dialog' : 'listbox'}
        aria-expanded={open}
        value={value}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (!['ArrowDown', 'ArrowUp'].includes(event.key) || open) return;
          event.preventDefault();
          setOpen(true);
        }}
      >
        <span>{now?.text}</span>
        {/* As wide as its longest line, so nothing beside it moves when another is chosen. */}
        {parts.map((text) => (
          <i key={text} data-text={text} aria-hidden="true" />
        ))}
      </button>
      <Icon name="down" />
      {phone
        ? createPortal(
            <Presence>
              {open && (
                <Sheet title={label ?? ''} onClose={close}>
                  {list}
                </Sheet>
              )}
            </Presence>,
            button.current?.closest('dialog') ?? document.body,
          )
        : open && (
            <Hanging className="listed" from={button} focus={search ? 'input' : '.typed-in'} onClose={close}>
              {list}
            </Hanging>
          )}
    </span>
  );
}

// On a phone the system has a list of its own that people know, so only one that needs a search is ours there.
export function Select<T extends string>(props: Omit<SelectProps<T>, 'options'> & { options: (Option<T> | [T, string])[] }) {
  const options = props.options.map((option) => (Array.isArray(option) ? { id: option[0], text: option[1] } : option));
  const { value, onChange, label, required, wrong, search } = props;
  if (!useContext(Phone) || search) return <Picker {...props} options={options} />;
  return (
    <span className="select">
      <i data-text={options.find(({ id }) => id === value)?.text} aria-hidden="true" />
      {/* The kit would swap a plain select for its own markup, which React does not know about. */}
      <select
        className="trek-input"
        data-trek-native
        aria-label={label}
        aria-required={required}
        aria-invalid={!!wrong}
        value={value}
        onChange={(event) => onChange(event.target.value as T)}
      >
        {options.map(({ id, text }) => (
          <option key={id} value={id}>
            {text}
          </option>
        ))}
      </select>
      <Icon name="down" />
    </span>
  );
}

// A field for any words, with some that are likely: in a list below it, or on a phone as buttons while it is empty.
export function Suggest({ options, value, onChange, ...rest }: InputProps & { options: string[] }) {
  const phone = useContext(Phone);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const typed = plain(value);
  const whole = options.some((option) => plain(option) === typed);
  const found = options.filter((option) => whole || plain(option).includes(typed));
  const pick = (text: string) => {
    onChange(text);
    setOpen(false);
  };
  const { list, keys, drives, setAt } = useListing({ options: found.map((text) => ({ id: text, text })), value, open, onPick: pick });
  const shown = open && found.length > 0;
  return (
    <span className="suggest" ref={box}>
      <Input
        autoComplete="off"
        {...(!phone && { role: 'combobox', 'aria-expanded': shown, 'aria-autocomplete': 'list', ...(shown && drives) })}
        {...rest}
        value={value}
        onChange={(text) => {
          setAt(-1);
          setOpen(true);
          onChange(text);
        }}
        onClick={() => setOpen(true)}
        onKeyDown={(event) => {
          if (!shown && ['ArrowDown', 'ArrowUp'].includes(event.key) && !composing(event)) setOpen(true);
          else if (shown && !phone) keys(event);
          if (!event.defaultPrevented) rest.onKeyDown?.(event);
        }}
      />
      {phone
        ? !value &&
          options.length > 0 && (
            <span className="offers">
              {options.map((text) => (
                <button key={text} type="button" className="unset" onClick={() => pick(text)}>
                  {text}
                </button>
              ))}
            </span>
          )
        : shown && (
            <Hanging className="listed" from={box} onClose={() => setOpen(false)}>
              {list}
            </Hanging>
          )}
    </span>
  );
}

// Takes one thing after another: one of those offered, or whatever is typed, with Enter.
export function Adding({
  label,
  max,
  options,
  value,
  onChange,
  onAdd,
}: {
  label: string;
  max: number;
  options: Option[];
  value: string;
  onChange: (value: string) => void;
  onAdd: (text: string) => void;
}) {
  const phone = useContext(Phone);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLLabelElement>(null);
  const typed = value.trim();
  const found: Option[] = options.filter(({ text }) => plain(text).includes(plain(typed)));
  if (typed && !found.some(({ text }) => plain(text) === plain(typed)))
    found.push({ id: typed, text: t('新建“{text}”', 'New: “{text}”', { text: typed }) });
  const pick = (text: string) => {
    setAt(-1);
    onAdd(text);
  };
  const { list, keys, drives, setAt } = useListing({ options: found, label, open, onPick: pick });
  const shown = !phone && open && found.length > 0;
  return (
    <>
      <label className="add" ref={box}>
        <Icon name="plus" />
        <input
          autoComplete="off"
          aria-label={label}
          placeholder={label}
          maxLength={max}
          enterKeyHint="enter"
          {...(!phone && { role: 'combobox', 'aria-expanded': shown, 'aria-autocomplete': 'list', ...(shown && drives) })}
          value={value}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(event) => {
            // What Enter would add is marked.
            setAt(event.target.value.trim() ? 0 : -1);
            setOpen(true);
            onChange(event.target.value);
          }}
          onKeyDown={(event) => {
            if (composing(event)) return;
            if (!shown && !phone && ['ArrowDown', 'ArrowUp'].includes(event.key)) return setOpen(true);
            if (shown) keys(event);
            if (event.defaultPrevented || event.key !== 'Enter' || event.metaKey || event.ctrlKey) return;
            event.preventDefault();
            if (typed) pick(typed);
          }}
        />
      </label>
      {phone && found.length > 0 && (
        <span className="offers">
          {found.map(({ id, text }) => (
            <button key={id} type="button" className="unset" onClick={() => pick(id)}>
              {text}
            </button>
          ))}
        </span>
      )}
      {shown && (
        <Hanging className="listed" from={box} onClose={() => setOpen(false)}>
          {list}
        </Hanging>
      )}
    </>
  );
}

// A date or a time on a computer: typed as people write it, or taken from what opens below it.
function Typed({
  kind,
  label,
  value,
  show,
  read,
  step,
  wrong,
  problem,
  icon,
  open,
  onOpen,
  onChange,
}: {
  kind: 'date' | 'time';
  // Where no words around it name it.
  label?: string;
  value: string;
  show: (value: string) => string;
  read: (text: string) => string | null;
  // What an arrow key makes of it. Without one it opens the rest.
  step?: (by: 1 | -1) => string;
  wrong?: boolean;
  problem: string;
  icon: IconName;
  open: boolean;
  onOpen: () => void;
  onChange: (value: string) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const [left, setLeft] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const unread = !!text?.trim() && read(text) === null;
  useLayoutEffect(() => ref.current!.setCustomValidity(unread ? problem : ''), [unread, problem]);
  // Whatever else gives it a value takes the place of what was typed.
  const mine = useRef(value);
  useLayoutEffect(() => {
    if (value !== mine.current) setText(null);
    mine.current = value;
  }, [value]);
  const put = (next: string) => {
    mine.current = next;
    onChange(next);
  };
  return (
    <span className={`typed is-${kind}`}>
      <input
        ref={ref}
        className="trek-input"
        autoComplete="off"
        role="combobox"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-invalid={!!wrong || (unread && left)}
        value={text ?? (value && show(value))}
        onFocus={(event) => {
          setLeft(false);
          event.target.select();
        }}
        onClick={(event) => {
          if (text === null) event.currentTarget.select();
          onOpen();
        }}
        onChange={(event) => {
          setText(event.target.value);
          const next = event.target.value.trim() ? read(event.target.value) : '';
          if (next !== null && next !== value) put(next);
        }}
        onBlur={() => {
          setLeft(true);
          if (!unread) setText(null);
        }}
        onKeyDown={(event) => {
          const by = { ArrowUp: 1, ArrowDown: -1 }[event.key] as 1 | -1 | undefined;
          if (!by || composing(event)) return;
          event.preventDefault();
          if (!step) return onOpen();
          setText(null);
          onChange(step(by));
        }}
      />
      <Icon name={icon} />
    </span>
  );
}

export const today = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};
const monthsAfter = (value: string, by: number) => {
  const [year, month] = value.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 + by, 1)).toISOString().slice(0, 10);
};

export function Calendar({
  value,
  span,
  near,
  min,
  max,
  bounds,
  onPick,
  onClear,
  note,
}: {
  value: string;
  // The first and the last day of what it belongs to.
  span?: [string, string];
  // Where to begin while there is no value.
  near: string;
  min?: string;
  max?: string;
  onPick: (day: string) => void;
  onClear: () => void;
  note?: string;
  // Why some days cannot be chosen.
  bounds?: string;
}) {
  const [wanted, setAt] = useState(value || near);
  const [years, setYears] = useState(false);
  // Never past the days that can be chosen, where nothing could take the focus.
  const within = (day: string) => (min && day < min ? min : max && day > max ? max : day);
  const at = within(wanted);
  const grid = useRef<HTMLDivElement>(null);
  const steered = useRef(false);
  useEffect(() => {
    if (value) setAt(value);
  }, [value]);
  useEffect(() => {
    if (steered.current) grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
    steered.current = false;
  }, [at, years]);
  const first = `${at.slice(0, 8)}01`;
  const { first: start, names } = weekdays();
  const before = (new Date(first).getUTCDay() - start + 7) % 7;
  const long = Number(daysAfter(monthsAfter(first, 1), -1).slice(8));
  const out = (day: string) => (!!min && day < min) || (!!max && day > max);
  // The same day of another month, or its last one.
  const month = (by: number) => {
    const next = monthsAfter(at, by);
    const last = daysAfter(monthsAfter(next, 1), -1);
    return last.slice(8) < at.slice(8) ? last : next.slice(0, 8) + at.slice(8);
  };
  const turn = (by: 1 | -1, label: string, icon: IconName) => {
    const next = within(month(years ? by * 12 : by));
    return (
      <button type="button" className="round" aria-label={label} disabled={next.slice(0, 7) === at.slice(0, 7)} onClick={() => setAt(next)}>
        <Icon name={icon} />
      </button>
    );
  };
  function keys(event: ReactKeyboardEvent) {
    const forward = isRtl() ? -1 : 1;
    const days = { ArrowLeft: -forward, ArrowRight: forward, ArrowUp: -7, ArrowDown: 7 }[event.key];
    const next = days
      ? years
        ? month(Math.abs(days) === 7 ? (days / 7) * 3 : days)
        : daysAfter(at, days)
      : { PageUp: month(years ? -12 : -1), PageDown: month(years ? 12 : 1) }[event.key];
    if (!next) return;
    event.preventDefault();
    steered.current = within(next) !== at;
    setAt(within(next));
  }
  return (
    <div className="calendar">
      <div className="turns">
        {turn(-1, years ? t('上一年', 'Previous year') : t('上个月', 'Previous month'), 'back')}
        <button type="button" className="tool" aria-expanded={years} onClick={() => setYears(!years)}>
          {years ? yearName(at) : monthName(first)}
          <Icon name="down" />
        </button>
        {turn(1, years ? t('下一年', 'Next year') : t('下个月', 'Next month'), 'next')}
      </div>
      <div ref={grid} className={years ? 'months' : 'days'} onKeyDown={keys}>
        {years
          ? Array.from({ length: 12 }, (_, index) => {
              const one = `${at.slice(0, 5)}${String(index + 1).padStart(2, '0')}-01`;
              const now = one.slice(0, 7) === at.slice(0, 7);
              return (
                <button
                  type="button"
                  key={index}
                  tabIndex={now ? 0 : -1}
                  disabled={within(one).slice(0, 7) !== one.slice(0, 7)}
                  aria-pressed={now}
                  onClick={() => {
                    steered.current = true;
                    setAt(month(index + 1 - Number(at.slice(5, 7))));
                    setYears(false);
                  }}
                >
                  {monthName(one, false)}
                </button>
              );
            })
          : [
              ...names.map((name, index) => (
                <span key={index} aria-hidden="true">
                  {name}
                </span>
              )),
              ...Array.from({ length: long }, (_, index) => {
                const day = daysAfter(first, index);
                const [from, to] = span ?? [value, value];
                return (
                  <button
                    type="button"
                    key={day}
                    style={index ? undefined : { gridColumnStart: before + 1 }}
                    tabIndex={day === at ? 0 : -1}
                    disabled={out(day)}
                    aria-label={fullDate(day)}
                    aria-pressed={day === from || day === to}
                    aria-current={day === today() ? 'date' : undefined}
                    data-within={
                      !!from && !!to && from !== to && day >= from && day <= to
                        ? day === from ? 'from' : day === to ? 'to' : ''
                        : undefined
                    }
                    onClick={() => onPick(day)}
                  >
                    {index + 1}
                  </button>
                );
              }),
            ]}
      </div>
      {bounds && <p className="sub bounds">{bounds}</p>}
      {(value || note) && (
        <div className="under">
          <span className="sub">{note}</span>
          {value && (
            <button type="button" className="link" onClick={onClear}>
              {t('清除', 'Clear')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// A booking in TREK can only be on a day of its trip, so the dates that become one keep to those.
export type Bounds = { start: string | null; end: string | null };
const boundsText = ({ start, end }: Bounds) =>
  start && end ? t('行程日期：{dates}', 'Trip dates: {dates}', { dates: dateRange(start, end) }) : undefined;
// The system's own choice of dates on a phone may offer others.
export const outside = (name: string, day: string, trip: Bounds): Record<string, string> =>
  day && trip.start && trip.end && (day < trip.start || day > trip.end)
    ? { [name]: t('须在行程日期内（{dates}）', 'Must be within the trip ({dates})', { dates: dateRange(trip.start, trip.end) }) }
    : {};

type End = { label: string; icon?: ReactNode; value: string; wrong?: string; onChange: (day: string) => void };

// One date, or the first and the last of a stay in one calendar. A phone has its own way to choose a date, one at a time.
export function Dates({
  ends,
  nights = false,
  trip,
  near,
}: {
  ends: [End] | [End, End];
  // The last day comes after the first, not on it.
  nights?: boolean;
  // For dates that become those of a booking.
  trip?: Bounds;
  near?: string;
}) {
  const [min, max] = trip?.start && trip.end ? [trip.start, trip.end] : [];
  const bounds = trip && boundsText(trip);
  const phone = useContext(Phone);
  const [open, setOpen] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [from, to] = ends;
  const earliest = (index: number) => (index && from.value ? daysAfter(from.value, nights ? 1 : 0) : min);
  const focus = (index: number) => box.current?.querySelectorAll('input')[index]?.focus();
  // Moving the first day takes the last one along, so the stay keeps its length.
  function put(index: number, day: string) {
    ends[index]!.onChange(day);
    if (index || !to?.value || !day || to.value >= daysAfter(day, nights ? 1 : 0)) return;
    const length = from.value ? (Date.parse(to.value) - Date.parse(from.value)) / 86_400_000 : 0;
    const moved = daysAfter(day, Math.max(nights ? 1 : 0, length));
    to.onChange(max && moved > max && max >= earliest(1)! ? max : moved);
  }
  function pick(day: string) {
    put(open!, day);
    const next = open === 0 && to ? 1 : null;
    setOpen(next);
    focus(next ?? open!);
  }
  const start = near || min || from.value || today();
  const stay = nights && from.value && to?.value ? (Date.parse(to.value) - Date.parse(from.value)) / 86_400_000 : 0;
  return (
    <div className="dates" ref={box} data-ends={ends.length} onFocus={() => {
      const index = [...box.current!.querySelectorAll('input')].indexOf(document.activeElement as HTMLInputElement);
      if (open !== null && index >= 0) setOpen(index);
    }}>
      {ends.map((end, index) => (
        <Field key={end.label} label={end.label} icon={end.icon}>
          {phone ? (
            <Input kind="date" min={earliest(index)} max={max} wrong={!!end.wrong} value={end.value} onChange={(day) => put(index, day)} />
          ) : (
            <Typed
              kind="date"
              icon="calendar"
              value={end.value}
              show={fullDate}
              read={(text) => readDate(text, (index && from.value) || start)}
              problem={t('无法识别“{label}”中的日期', 'Could not read the date in “{label}”', { label: end.label })}
              wrong={!!end.wrong}
              open={open === index}
              onOpen={() => setOpen(index)}
              onChange={end.onChange}
            />
          )}
        </Field>
      ))}
      <Foot error={from.wrong ?? to?.wrong} />
      {phone && bounds && <p className="sub bounds">{bounds}</p>}
      {open !== null && (
        <Hanging
          role="dialog"
          aria-label={ends[open]!.label}
          className="holds"
          from={box}
          onClose={(back) => {
            if (back) focus(open);
            setOpen(null);
          }}
        >
          <Calendar
            value={ends[open]!.value}
            span={to && [from.value, to.value]}
            near={(open && from.value) || start}
            min={earliest(open)}
            max={max}
            bounds={bounds}
            note={stay > 0 ? t('{n} 晚', '{n, plural, one {# night} other {# nights}}', { n: stay }) : undefined}
            onPick={pick}
            onClear={() => {
              ends[open]!.onChange('');
              setOpen(null);
              focus(open);
            }}
          />
        </Hanging>
      )}
    </div>
  );
}

const HOUR = 60;
// Five minutes at a time, as in TREK, and from noon where there is no time yet.
const clockAfter = (value: string, minutes: number) => {
  if (!value) return '12:00';
  const [hour, minute] = value.split(':').map(Number);
  const next = (hour * HOUR + minute + minutes + 24 * HOUR) % (24 * HOUR);
  return [Math.floor(next / HOUR), next % HOUR].map((part) => String(part).padStart(2, '0')).join(':');
};

export function Time({ label, value, wrong, onChange }: Omit<End, 'wrong'> & { wrong?: boolean }) {
  const phone = useContext(Phone);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  if (phone) return <Input kind="time" aria-label={label} value={value} wrong={wrong} onChange={onChange} />;
  const dial = (part: number, by: number, name: string, more: string, less: string) => {
    const turn = (way: 1 | -1, label: string, icon: IconName) => (
      <button type="button" className="round" aria-label={label} onClick={() => onChange(clockAfter(value, way * by))}>
        <Icon name={icon} />
      </button>
    );
    return (
      <div className="dial" role="group" aria-label={name}>
        {turn(1, more, 'up')}
        <b>{value ? value.split(':')[part] : '--'}</b>
        {turn(-1, less, 'down')}
      </div>
    );
  };
  return (
    <span ref={box}>
      <Typed
        kind="time"
        label={label}
        icon="clock"
        value={value}
        show={(time) => time}
        read={readTime}
        step={(by) => clockAfter(value, by * 5)}
        problem={t('无法识别“{label}”中的时间', 'Could not read the time in “{label}”', { label })}
        wrong={wrong}
        open={open}
        onOpen={() => setOpen(true)}
        onChange={onChange}
      />
      {open && (
        <Hanging
          role="dialog"
          aria-label={label}
          className="holds"
          from={box}
          onClose={(back) => {
            if (back) box.current?.querySelector('input')?.focus();
            setOpen(false);
          }}
        >
          <div className="clock" dir="ltr">
            {dial(0, HOUR, t('小时', 'Hour'), t('增加小时', 'Hour up'), t('减少小时', 'Hour down'))}
            <b>:</b>
            {dial(1, 5, t('分钟', 'Minute'), t('增加分钟', 'Minute up'), t('减少分钟', 'Minute down'))}
            {value && (
              <button type="button" className="link" onClick={() => onChange('')}>
                {t('清除', 'Clear')}
              </button>
            )}
          </div>
        </Hanging>
      )}
    </span>
  );
}

// Runs one request at a time and tells the person when it is refused.
export function useTask() {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  async function run(task: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await task();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : String(error));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return { busy, run };
}
