import { useEffect, useRef, type ReactNode } from 'react';
import { composing, Dialog, Icon, keyText, MAC } from './ui';
import { isRtl, t } from './i18n';
import manifest from '../trek-plugin.json';
import type { BoardState } from './use-board';

export const cardButton = (id: string | null) => document.querySelector<HTMLElement>(`[data-id="${id}"] .hit`);

// Letters stay where they are on the keyboard when another alphabet is set.
const keyOf = ({ key, code }: KeyboardEvent) =>
  /^[^\x00-\x7f]$/.test(key)
    ? (/^Key([A-Z])$/.exec(code)?.[1] ?? (code === 'Slash' ? '?' : key)).toLowerCase()
    : key.length === 1
      ? key.toLowerCase()
      : key;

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
  function press(event: KeyboardEvent) {
    const target = event.target as Element;
    // An input method takes Enter, Space and letters while it composes.
    if (composing(event) || event.altKey || event.defaultPrevented) return;
    if (document.querySelector('dialog[open], .menu')) return;
    if (event.key === 'Escape' && cancel()) return event.preventDefault();
    // Typing and the score's slider keep every key to themselves.
    if (target.closest('input, textarea, select, [contenteditable]')) return;
    const key = keyOf(event);
    const { view, at, picked, row, archived } = board;
    // A key that is held down does its work once; only the arrows go on.
    const once = event.repeat && !key.startsWith('Arrow');
    if (event.metaKey || event.ctrlKey) {
      if (!canEdit || key !== 'z' || event.shiftKey || !(MAC ? event.metaKey : event.ctrlKey)) return;
      event.preventDefault();
      return once ? undefined : board.undo();
    }
    const focused = document.activeElement?.closest<HTMLElement>('.card')?.dataset.id ?? null;
    const laid = view === 'overview' || view === 'archive';
    const cards = view === 'archive' ? archived : view === 'compare' ? picked : row;
    // The one that was open last, unless it has left the overview since.
    const last = view === 'overview' && row.includes(at!) ? at : null;
    const current = view === 'details' ? at : (focused ?? last);
    const index = cards.indexOf(current ?? '');
    const focus = (to: number) =>
      cardButton(cards[Math.max(0, Math.min(cards.length - 1, to))])?.focus({ preventScroll: !laid });
    // As many as stand beside each other in the first row.
    const across = () => {
      const tops = cards.map((id) => cardButton(id)!.getBoundingClientRect().top);
      return tops.filter((top) => Math.abs(top - tops[0]) < 1).length;
    };
    const forward = rtl ? -1 : 1;
    const turn = (by: number) => {
      if (view === 'details') return event.shiftKey ? slide(by) : board.step(by);
      if (view === 'compare' && event.shiftKey) return focused ? board.move(focused, index + by) : undefined;
      focus(index < 0 ? 0 : index + by);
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
        ? () => focus(index - across())
        : view === 'details' && !reading && (() => picked.includes(at!) || board.pick(at!)),
      ArrowDown: laid
        ? () => focus(index < 0 ? 0 : index + across())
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
  }
  const latest = useRef(press);
  latest.current = press;
  useEffect(() => {
    const down = (event: KeyboardEvent) => latest.current(event);
    addEventListener('keydown', down);
    return () => removeEventListener('keydown', down);
  }, []);
}

export function Shortcuts({ phone, canEdit, onClose }: { phone: boolean; canEdit: boolean; onClose: () => void }) {
  const keys: [string[], string, boolean?][] = [
    [['1'], t('总览', 'Overview')],
    [['2'], t('当前候选的详情', 'Details of the current candidate')],
    [['3'], t('对比选中的候选', 'Compare the selected candidates')],
    [['←', '→'], t('上一个、下一个', 'Previous, next')],
    [
      ['Shift+ArrowLeft', 'Shift+ArrowRight'].map(keyText),
      t('在详情中切换图片；在对比中调整顺序', 'In details, turn the pictures; in a comparison, change the order'),
    ],
    [['Enter'], t('查看详情；在详情中返回总览', 'View details; in details, back to overview')],
    [[t('空格', 'Space')], t('选择或取消选择', 'Select or deselect')],
    [['↑'], t('在详情中加入对比', 'In details, add to comparison')],
    [['↓'], t('在详情中返回总览；在对比中移出', 'In details, back to overview; in a comparison, remove')],
    [['E'], t('编辑', 'Edit'), true],
    [['A'], t('归档；在归档中恢复', 'Archive; in the archive, restore'), true],
    [['S'], t('打开或关闭归档', 'Open or close the archive')],
    [['Z', MAC ? '⌘ Z' : 'Ctrl Z'], t('撤销归档或恢复', 'Undo archiving or restoring'), true],
    [['Esc'], t('取消拖动、取消选择或返回', 'Cancel a drag, clear the selection, or go back')],
    [['?'], t('显示快捷键', 'Show shortcuts')],
  ];
  const corner = isRtl() ? 'right' : 'left';
  const gestures: [string, string, boolean?][] = phone
    ? [
        [t('点一个候选', 'Tap a candidate'), t('查看详情', 'View details')],
        [t('点卡片以外的空白处', 'Tap beside the cards'), t('返回总览', 'Back to overview')],
        [t('在详情中上下拖动图片', 'In details, drag the picture up or down'), t('下一个、上一个候选', 'Next, previous candidate')],
        [t('在详情中左右滑动图片', 'In details, swipe the picture sideways'), t('切换图片', 'Turn the pictures')],
        [t('在详情中点图片', 'In details, tap the picture'), t('放大图片', 'Enlarge it')],
        [t('点后面露出的候选', 'Tap a candidate behind the open one'), t('切换到该候选', 'Switch to that candidate')],
        [t('在对比中按住图片再左右拖动', 'In a comparison, hold a picture, then drag it sideways'), t('调整顺序', 'Change the order')],
        [
          t('在对比中按住图片再拖到底部', 'In a comparison, hold a picture, then drag it to the bottom'),
          t('移出对比', 'Remove from comparison'),
        ],
        [
          t('按住候选再拖到左下角的废纸篓', `Hold a candidate, then drag it to the basket in the lower ${corner} corner`),
          t('归档', 'Archive'),
          true,
        ],
      ]
    : [
        [t('点击卡片以外的空白处', 'Click beside the cards'), t('返回总览', 'Back to overview')],
        [
          t('在详情中左右拖动图片，或用触控板横向滑动', 'In details, drag the picture or swipe sideways'),
          t('上一个、下一个候选', 'Previous, next candidate'),
        ],
        [t('在详情中点击图片', 'In details, click the picture'), t('放大图片', 'Enlarge it')],
        [t('在对比中左右拖动图片', 'In a comparison, drag a picture sideways'), t('调整顺序', 'Change the order')],
        [t('在对比中将图片拖到底部', 'In a comparison, drag a picture to the bottom'), t('移出对比', 'Remove from comparison')],
        [t('将候选拖到左下角的废纸篓', `Drag a candidate to the basket in the lower ${corner} corner`), t('归档', 'Archive'), true],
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
          'Archiving applies to everyone and leaves a candidate out of prices, order and scoring. In a comparison, the lowest price is among the selected candidates only.',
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
