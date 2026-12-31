import { useEffect, useRef, type ReactNode } from 'react';
import { composing, Dialog, Icon, keyText, MAC } from './ui';
import { t } from './i18n';
import { goesOn } from './sideways';
import { arrowOf } from './gallery';
import manifest from '../trek-plugin.json';
import type { BoardState } from './use-board';

export const cardButton = (id: string | null) => document.querySelector<HTMLElement>(`[data-id="${id}"] .hit`);

// Letters stay where they are on the keyboard when another alphabet is set, and so does the key with `/` and `?`.
const keyOf = ({ key, code, shiftKey }: KeyboardEvent) =>
  /^[^\x00-\x7f]$/.test(key)
    ? (/^Key([A-Z])$/.exec(code)?.[1] ?? (code === 'Slash' ? (shiftKey ? '?' : '/') : key)).toLowerCase()
    : key.length === 1
      ? key.toLowerCase()
      : key;

// An input method takes Enter, Space and letters while it composes, and what is open over the page has the keys to itself.
const taken = (event: KeyboardEvent) =>
  composing(event) || event.altKey || event.defaultPrevented || !!document.querySelector('dialog[open], .menu');
// Typing and the score's slider keep every key to themselves.
const typing = (target: Element) => !!target.closest('input, textarea, select, [contenteditable]');
function useKeys(press: (event: KeyboardEvent) => void) {
  const latest = useRef(press);
  latest.current = press;
  useEffect(() => {
    const down = (event: KeyboardEvent) => latest.current(event);
    addEventListener('keydown', down);
    return () => removeEventListener('keydown', down);
  }, []);
}
// Those that work whether a comparison is open or not.
export function usePageKeys(does: Record<string, false | (() => void)>) {
  useKeys((event) => {
    const run = does[keyOf(event)];
    if (!run || taken(event) || typing(event.target as Element) || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    if (!event.repeat) run();
  });
}

export function useShortcuts(
  board: BoardState,
  {
    canEdit,
    rtl,
    onHelp,
    edit,
    slide,
    cancel,
  }: {
    canEdit: boolean;
    rtl: boolean;
    onHelp: () => void;
    edit: (id: string) => void;
    slide: (by: number) => void;
    cancel: () => boolean;
  },
) {
  useKeys((event) => {
    const target = event.target as Element;
    if (taken(event)) return;
    if (event.key === 'Escape' && cancel()) return event.preventDefault();
    if (typing(target)) return;
    const key = keyOf(event);
    if (/^Arrow(Left|Right)$/.test(key) && goesOn(target)) return;
    const { view, at, picked, row, faces, front, chosen, archived } = board;
    // A key that is held down does its work once; only the arrows go on.
    const once = event.repeat && !key.startsWith('Arrow');
    if (event.metaKey || event.ctrlKey) {
      if (!canEdit || key !== 'z' || event.shiftKey || !(MAC ? event.metaKey : event.ctrlKey)) return;
      event.preventDefault();
      return once ? undefined : board.undo();
    }
    const focused = document.activeElement?.closest<HTMLElement>('.card')?.dataset.id ?? null;
    const laid = view === 'overview' || view === 'archive';
    const cards = view === 'archive' ? archived : { overview: faces, details: row, compare: picked }[view];
    // The one that was open last, unless it has left the overview since.
    const last = view === 'overview' && faces.includes(at!) ? at : null;
    const current = view === 'details' ? at : (focused ?? last);
    const index = cards.indexOf(current ?? '');
    const focus = (to: number) =>
      cardButton(cards[Math.max(0, Math.min(cards.length - 1, to))])?.focus({ preventScroll: !laid });
    // As many as stand beside each other in the first row.
    const across = (of = cards) => {
      const tops = of.map((id) => cardButton(id)!.getBoundingClientRect().top);
      return tops.filter((top) => Math.abs(top - tops[0]) < 1).length;
    };
    const forward = rtl ? -1 : 1;
    const turn = (by: number) => {
      if (view === 'details') return event.shiftKey ? slide(by) : board.step(by);
      if (view === 'compare' && event.shiftKey) return focused ? board.move(focused, index + by) : undefined;
      if (view === 'overview' && event.shiftKey) return focused ? board.shift([focused], by) : undefined;
      if (view === 'overview' && chosen.length > 1 && current === front) return board.step(by);
      focus(index < 0 ? 0 : index + by);
    };
    // To the nearest one in the row above or below. What is chosen stands apart, so rows are told by where the cards are.
    const rise = (by: number) => {
      if (view === 'overview' && event.shiftKey) return focused ? board.shift([focused], by * across(board.movable)) : undefined;
      if (index < 0) return focus(0);
      const boxes = cards.map((id) => cardButton(id)!.getBoundingClientRect());
      const [from, middle] = [boxes[index], ({ left, width }: DOMRect) => left + width / 2];
      const far = ({ top }: DOMRect) => (top - from.top) * by;
      const next = boxes
        .map((box, to) => ({ to, row: far(box), aside: Math.abs(middle(box) - middle(from)) }))
        .filter(({ row, aside }) => row > from.height || (row > 1 && aside <= from.width / 2))
        .sort((a, b) => a.row - b.row || a.aside - b.aside)[0];
      focus(next ? next.to : index + by * across());
    };
    // A button that has the focus keeps Enter and Space; a card passes them on.
    const free = !target.closest('button, a') || !!target.closest('.hit:not(.zoom)');
    const reading = !!target.closest('.lay, .leaf');
    const does: Record<string, false | (() => void)> = {
      1: board.back,
      2: () => {
        const id = view === 'archive' ? (picked[0] ?? row[0]) : (current ?? picked[0] ?? row[0]);
        if (id) board.open(id);
      },
      3: () => board.compare(current),
      ArrowLeft: () => turn(-forward),
      ArrowRight: () => turn(forward),
      ArrowUp: laid
        ? () => rise(-1)
        : view === 'details' && !reading && (() => picked.includes(at!) || board.pick(at!)),
      ArrowDown: laid
        ? () => rise(1)
        : !reading && (() => (view === 'details' ? board.back() : focused && board.leave(focused))),
      Home: laid && (() => focus(0)),
      End: laid && (() => focus(cards.length - 1)),
      Enter: free && view !== 'archive' && (() => (view === 'details' ? board.back() : current && board.open(current))),
      ' ': free && view !== 'archive' && view !== 'compare' && (() => current && board.pick(current)),
      a:
        canEdit &&
        (() => {
          if (view === 'archive') return void (focused && board.restore([focused]));
          const ids = view === 'overview' && picked.length ? picked : [view === 'details' ? at : focused];
          if (ids[0]) void board.archive(ids as string[]);
        }),
      e: canEdit && view !== 'archive' && !!current && (() => edit(current)),
      s: () => (view === 'archive' ? board.back() : board.browse()),
      z: canEdit && board.undo,
      '?': onHelp,
      Escape: view === 'overview' ? picked.length > 0 && board.clear : board.back,
    };
    const run = does[key];
    if (!run) return;
    event.preventDefault();
    if (!once) run();
  });
}

export function Shortcuts({ phone, canEdit, onClose }: { phone: boolean; canEdit: boolean; onClose: () => void }) {
  const keys: [string[], string, boolean?][] = [
    [['1'], t('总览', 'Overview')],
    [['2'], t('当前候选的详情', 'Details of the current candidate')],
    [['3'], t('对比选中的候选', 'Compare the selected candidates')],
    [[-1, 1].map((by) => keyText(arrowOf(by))), t('上一个、下一个', 'Previous, next')],
    [
      [-1, 1].map((by) => keyText(`Shift+${arrowOf(by)}`)),
      t('在详情中切换图片；在总览和对比中调整顺序', 'In details, turn the pictures; in the overview and a comparison, change the order'),
    ],
    [['Shift+ArrowUp', 'Shift+ArrowDown'].map(keyText), t('在总览中移动一行', 'In the overview, move a row up or down')],
    [['Enter'], t('查看详情；在详情中返回总览', 'View details; in details, back to overview')],
    [[t('空格', 'Space')], t('选择或取消选择', 'Select or deselect')],
    [['↑'], t('在详情中加入对比', 'In details, add to comparison')],
    [['↓'], t('在详情中返回总览；在对比中移出', 'In details, back to overview; in a comparison, remove')],
    [['E'], t('编辑', 'Edit'), true],
    [['A'], t('归档候选；在归档中恢复', 'Archive a candidate; in the archive, restore it'), true],
    [['/'], t('搜索对比', 'Search comparisons')],
    [['S'], t('打开或关闭归档的候选', 'Open or close the archived candidates')],
    [['Z', MAC ? '⌘ Z' : 'Ctrl Z'], t('撤销归档或恢复', 'Undo archiving or restoring'), true],
    [['Esc'], t('取消拖动、取消选择或返回', 'Cancel a drag, clear the selection, or go back')],
    [['?'], t('显示快捷键', 'Show shortcuts')],
  ];
  const gestures: [string, string, boolean?][] = phone
    ? [
        [
          t('点击顶部的对比名称', 'Tap the name of the comparison at the top'),
          t('切换、搜索或新建对比', 'Switch, search or add comparisons'),
        ],
        [t('点击一个候选', 'Tap a candidate'), t('查看详情', 'View details')],
        [t('在总览中按住候选再拖动', 'In the overview, hold a candidate, then drag it'), t('调整自己看到的顺序', 'Change the order you see')],
        [
          t('选定了几个时，左右滑动最上面的卡片', 'With several chosen, swipe the card at the top sideways'),
          t('翻看其他已选定的候选', 'See the other chosen candidates'),
        ],
        [t('点击卡片以外的空白处', 'Tap outside the cards'), t('返回总览', 'Back to overview')],
        [t('在详情中上下拖动图片', 'In details, drag the picture up or down'), t('下一个、上一个候选', 'Next, previous candidate')],
        [t('在详情中左右滑动图片', 'In details, swipe the picture sideways'), t('切换图片', 'Turn the pictures')],
        [t('在详情中点击图片', 'In details, tap the picture'), t('放大图片', 'Enlarge it')],
        [t('点击后面露出的候选', 'Tap a candidate behind the open one'), t('切换到该候选', 'Switch to that candidate')],
        [t('在对比中按住图片再左右拖动', 'In a comparison, hold a picture, then drag it sideways'), t('调整顺序', 'Change the order')],
        [
          t('在对比中按住图片再拖到底部', 'In a comparison, hold a picture, then drag it to the bottom'),
          t('移出对比', 'Remove from comparison'),
        ],
        [
          t('按住候选再拖到左下角的废纸篓', 'Hold a candidate, then drag it to the trash in the lower left corner'),
          t('归档这个候选', 'Archive it'),
          true,
        ],
      ]
    : [
        [t('在总览中拖动候选', 'In the overview, drag a candidate'), t('调整自己看到的顺序', 'Change the order you see')],
        [
          t('选定了几个时，左右拖动最前面的卡片', 'With several chosen, drag the card in front sideways'),
          t('翻看其他已选定的候选', 'See the other chosen candidates'),
        ],
        [t('点击卡片以外的空白处', 'Click outside the cards'), t('返回总览', 'Back to overview')],
        [
          t('在详情中左右拖动图片，或用触控板横向滑动', 'In details, drag the picture or swipe sideways'),
          t('上一个、下一个候选', 'Previous, next candidate'),
        ],
        [t('在详情中点击图片', 'In details, click the picture'), t('放大图片', 'Enlarge it')],
        [t('在对比中左右拖动图片', 'In a comparison, drag a picture sideways'), t('调整顺序', 'Change the order')],
        [t('在对比中将图片拖到底部', 'In a comparison, drag a picture to the bottom'), t('移出对比', 'Remove from comparison')],
        [t('将候选拖到左下角的废纸篓', 'Drag a candidate to the trash in the lower left corner'), t('归档这个候选', 'Archive it'), true],
      ];
  const list = (lines: { how: ReactNode; does: string; edits?: boolean }[], kind: string) => (
    <dl className={kind}>
      {lines
        .filter(({ edits }) => canEdit || !edits)
        .map(({ how, does }) => (
          <div key={does}>
            <dt>{how}</dt>
            <dd>{does}</dd>
          </div>
        ))}
    </dl>
  );
  return (
    <Dialog
      wide
      does={phone ? t('操作说明', 'Gestures') : t('快捷键与操作', 'Shortcuts and gestures')}
      about={manifest.name}
      tile={<Icon name="help" />}
      extra={!phone && t('输入文字和拖动分数时，快捷键不生效。', 'Shortcuts pause while you type or set a score.')}
      onClose={onClose}
    >
      <p className="sub">
        {t(
          '归档对所有成员生效，归档的候选不参与最低价、排序和打分统计。对比时，最低价只在所选候选中标出。',
          'Archiving applies to everyone. An archived candidate no longer counts for the lowest price, the order or the scores. In a comparison, the lowest price is marked among the selected candidates only.',
        )}
      </p>
      {!phone &&
        list(
          keys.map(([names, does, edits]) => ({ how: names.map((name) => <kbd key={name}>{name}</kbd>), does, edits })),
          'keys',
        )}
      {list(gestures.map(([how, does, edits]) => ({ how, does, edits })), 'gestures')}
    </Dialog>
  );
}
