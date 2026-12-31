import { useRef, useState, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { CriterionIcon } from './booking-type';
import { apart, joined, placed, widened, type Lined } from './lines';
import { Menu, tip } from './ui';
import { useCarrying } from './sorting';
import { runsOf } from './derive';
import { quoted, quotedList, t } from './i18n';
import { AUTO, isShared, WHOLE } from '../shared/lines.cjs';
import type { Candidate } from './api';

// Where one that is carried would land: on the line `run`, as the one at `at`, or without that on a line of its own in front of it.
type Spot = { run: number; at?: number };

// The side of the one at `index` on which something put at `to` would stand; after the last there is none to stand before.
const sideOf = (index: number, to: number, count: number) => (to === index ? 'before' : to === count && index === count - 1 ? 'after' : undefined);

type Props<T> = { rows: T[]; candidates: Candidate[]; onChange: (rows: T[]) => void };

// The criteria on the lines they have in the form, to be put on one line or on lines of their own. What they are is changed in the list.
export function LayoutField<T extends Lined>({ rows, candidates, onChange }: Props<T>) {
  const [spot, setSpot] = useState<Spot | null>(null);
  const [said, setSaid] = useState('');
  const aim = useRef<Spot | null>(null);
  const runs = runsOf(rows, candidates);
  const keysOf = (run: number) => runs[run]?.criteria.map(({ key }) => key) ?? [];
  const lineOf = (key: string, all = runs) => all.findIndex(({ criteria }) => criteria.some((one) => one.key === key));
  const nameOf = ({ label }: Lined) => label.trim() || t('未命名', 'Unnamed');
  const namesOf = (all: Lined[]) => quotedList(all.map(nameOf));
  const beside = (key: string, all = runs) => all[lineOf(key, all)].criteria.filter((one) => one.key !== key);

  // What it became is said, and the keyboard stays on it, although it may now be in another line.
  function change(key: string, next: T[]) {
    flushSync(() => onChange(next));
    list.ref.current!.querySelector<HTMLElement>(`[data-key="${key}"] button`)?.focus();
    const all = runsOf(next, candidates);
    const row = next.find((one) => one.key === key)!;
    const others = beside(key, all);
    const run = lineOf(key, all);
    const place = { name: nameOf(row), line: run + 1, lines: all.length };
    // Without its number a move within the line would be said in the same words, and so not at all.
    const at = all[run].criteria.findIndex((one) => one.key === key) + 1;
    setSaid(
      others.length
        ? t(
            '“{name}”与{others}同一行，第 {line} 行，共 {lines} 行，第 {at} 项',
            '“{name}” shares a line with {others}, line {line} of {lines}, item {at}',
            { ...place, others: namesOf(others), at },
          )
        : t('“{name}”单独一行，第 {line} 行，共 {lines} 行', '“{name}” has a line of its own, line {line} of {lines}', place),
    );
  }
  const join = (key: string, run: number, at: number) => change(key, joined(rows, key, keysOf(run).filter((one) => one !== key), at));
  // How many criteria stand above a line, apart from the one that moves.
  const above = (key: string, run: number) => runs.slice(0, run).flatMap((one) => one.criteria).filter((one) => one.key !== key).length;
  const leave = (key: string, run: number) => change(key, apart(rows, candidates, key, above(key, run)));

  const { held, items, list } = useCarrying<HTMLOListElement>('.slot', {
    track(key, { x, y }) {
      const found = spotAt(key, x, y);
      aim.current = found;
      setSpot((old) => (old?.run === found?.run && old?.at === found?.at ? old : found));
    },
    drop(key) {
      const to = aim.current;
      settle();
      if (to) (to.at === undefined ? leave(key, to.run) : join(key, to.run, to.at));
    },
    cancel: settle,
  });
  function settle() {
    aim.current = null;
    setSpot(null);
  }
  // The upper and the lower quarter of a line are the way between two lines, all the rest of it leads onto the line. Nowhere, if it is
  // there already or the pointer has left the list.
  function spotAt(key: string, x: number, y: number): Spot | null {
    const all = [...list.ref.current!.querySelectorAll<HTMLElement>(':scope > li')];
    const own = lineOf(key);
    const last = all.at(-1)!;
    const edge = all[0].offsetHeight;
    if (x < -edge || x > list.ref.current!.clientWidth + edge || y < -edge || y > last.offsetTop + last.offsetHeight + edge) return null;
    const alone = keysOf(own).length === 1;
    const between = (run: number) => (alone && (run === own || run === own + 1) ? null : { run });
    const run = all.findIndex((line) => y < line.offsetTop + line.offsetHeight);
    if (run < 0) return between(all.length);
    const { offsetTop: top, offsetHeight: height } = all[run];
    // One line high at most: the parts of a tall one are no further apart.
    const quarter = Math.min(height, edge) / 4;
    if (y < top + quarter) return between(run);
    if (y > top + height - quarter) return between(run + 1);
    if (run === own && alone) return null;
    const rtl = getComputedStyle(list.ref.current!).direction === 'rtl';
    const mates = keysOf(run).filter((one) => one !== key);
    const boxes = items().filter(({ dataset }) => mates.includes(dataset.key!));
    const at = boxes.filter(({ offsetLeft: left, offsetTop, offsetWidth: width, offsetHeight }) => {
      if (y > offsetTop + offsetHeight) return true;
      return y > offsetTop && (rtl ? x < left + width / 2 : x > left + width / 2);
    }).length;
    return run === own && at === keysOf(own).indexOf(key) ? null : { run, at };
  }

  // To the left and to the right along the lines, up and down to a line of its own.
  function keys(event: KeyboardEvent<HTMLElement>, key: string) {
    if (event.defaultPrevented || !(event.target as Element).closest('.slot')) return;
    const run = lineOf(key);
    const at = keysOf(run).indexOf(key);
    const shares = keysOf(run).length > 1;
    const way = getComputedStyle(event.currentTarget).direction === 'rtl' ? -1 : 1;
    const by = { ArrowLeft: -way, ArrowRight: way }[event.key];
    const up = { ArrowUp: true, ArrowDown: false }[event.key];
    if (by === undefined && up === undefined) return;
    event.preventDefault();
    if (by !== undefined) {
      if (keysOf(run)[at + by]) change(key, placed(rows, key, rows.findIndex((row) => row.key === key) + by));
      else if (runs[run + by]) join(key, run + by, by < 0 ? keysOf(run - 1).length : 0);
    } else if (shares) leave(key, up ? run : run + 1);
    else if (runs[up ? run - 1 : run + 1]) leave(key, up ? run - 1 : run + 2);
  }

  function menu(row: T) {
    const { key, line } = row;
    const run = lineOf(key);
    const others = beside(key);
    const shared = isShared(line);
    const onto = (to: number, at: number, label: (names: { names: string }) => string) =>
      runs[to] ? [{ label: label({ names: namesOf(runs[to].criteria) }), on: false, run: () => join(key, to, at) }] : [];
    return [
      { label: t('自动', 'Automatic'), on: line === AUTO, run: () => change(key, widened(rows, key, AUTO)) },
      ...(shared ? [{ label: t('并排：与{names}', 'Side by side with {names}', { names: namesOf(others) }), on: true, run: () => {} }] : []),
      ...onto(run - 1, keysOf(run - 1).length, (names) => t('并排：与上一行的{names}', 'Side by side with the line above: {names}', names)),
      ...onto(run + 1, 0, (names) => t('并排：与下一行的{names}', 'Side by side with the line below: {names}', names)),
      { label: t('整行', 'Full line'), on: line === WHOLE, run: () => change(key, widened(rows, key, WHOLE)) },
    ];
  }
  const stateOf = (line: string) => (line === AUTO ? t('自动', 'Auto') : line === WHOLE ? t('整行', 'Full') : t('并排', 'Shared'));
  const layoutOf = (row: T, others: Lined[]) => {
    const now = { name: nameOf(row), state: stateOf(row.line) };
    return others.length
      ? t('“{name}”的排版：{state}，与{names}同一行', 'Layout of “{name}”: {state}, on a line with {names}', { ...now, names: namesOf(others) })
      : t('“{name}”的排版：{state}', 'Layout of “{name}”: {state}', now);
  };
  // What letting go would do, said where the eye is not covered by the hand.
  const outcome = () => {
    if (!spot) return t('松开后位置不变', 'Let go to leave it where it was');
    if (spot.at === undefined) return t('松开后单独一行', 'Let go for a line of its own');
    const mates = runs[spot.run].criteria.filter(({ key }) => key !== held?.key);
    const more = mates.length - 1;
    return more > 1
      ? t('松开后与{name}等 {n} 项同一行', 'Let go to share the line with {name} and {more} more', {
          name: quoted(nameOf(mates[0])),
          n: mates.length,
          more,
        })
      : t('松开后与{names}同一行', 'Let go to share the line with {names}', { names: namesOf(mates) });
  };
  return (
    <>
      {/* Said in the place of the first text, which keeps its height: nothing may move under the hand. */}
      <p className="sub aim">
        <span>
          {t(
            '拖到同一行即可并排，拖到两行之间则单独一行。点击可从菜单选择。窄屏会自动折行。',
            'Drag onto a line to share it, or between two lines for a line of its own. Press to choose from a menu. On a narrow screen, lines wrap.',
          )}
        </span>
        {held && <strong>{outcome()}</strong>}
      </p>
      <ol className="lines" {...list}>
        {runs.map(({ criteria, line }, run) => {
          const mates = criteria.filter(({ key }) => key !== held?.key);
          return (
            <li
              key={criteria[0].key}
              data-shared={isShared(line) ? '' : undefined}
              data-onto={spot?.run === run && spot.at !== undefined ? '' : undefined}
              data-gap={spot && spot.at === undefined ? sideOf(run, spot.run, runs.length) : undefined}
            >
              <div className="slots">
                {criteria.map((row) => {
                  const { key } = row;
                  const at = held?.key === key ? held : null;
                  const others = beside(key);
                  const mate = mates.indexOf(row);
                  const mark = spot?.run === run && spot.at !== undefined && mate >= 0 ? sideOf(mate, spot.at, mates.length) : undefined;
                  return (
                    <span
                      key={key}
                      className="slot"
                      data-key={key}
                      data-held={at ? '' : undefined}
                      data-mark={mark}
                      onKeyDown={(event) => keys(event, key)}
                    >
                      {/* No wider than its words while it is carried, to leave the line below in sight, and still under the hand. */}
                      <span style={at ? { translate: `calc(${at.x + at.grab}px - ${(at.grab / at.width) * 100}%) ${at.y}px` } : undefined}>
                        <Menu
                          label={layoutOf(row, others)}
                          hint={tip(t('点击设置，拖动排版', 'Press to set, drag to arrange'), 'ArrowLeft ArrowRight ArrowUp ArrowDown')}
                          face={
                            <>
                              <CriterionIcon criterion={row} typed />
                              <span>{nameOf(row)}</span>
                            </>
                          }
                          items={menu(row)}
                        />
                      </span>
                    </span>
                  );
                })}
              </div>
              <span className="sub" aria-hidden="true">{stateOf(line)}</span>
            </li>
          );
        })}
      </ol>
      <p className="hide" role="status">{said}</p>
    </>
  );
}
