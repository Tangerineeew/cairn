import { useEffect, useMemo, useRef, useState } from 'react';
import { notify } from './ui';
import { HALVES, halfOf, isOn, NO_FILTER, passes, type Filter, type Half } from './comparisons';
import { memberName } from './derive';
import { post, Refusal, type Filed, type Listing, type TripState } from './api';
import { sentences, stopped, t } from './i18n';

// What TREK keeps for as long as somebody stays signed in, for each of them and for each trip.
const recall = (key: string) => window.trek.session?.get(key, { scope: 'trip' }).catch(() => null) ?? null;
const keep = (key: string, value: unknown) => void window.trek.session?.set(key, value, { scope: 'trip' }).catch(() => {});

// Something that can be undone, and when it was done.
export type Undoable = { at: number; undo: () => void; undoing?: boolean };
// `back` says whether it worked. It is asked once at a time, and again only after it failed.
function undoableBy(back: () => Promise<boolean>) {
  const step: Undoable = {
    at: Date.now(),
    async undo() {
      if (step.undoing) return;
      step.undoing = true;
      step.undoing = await back();
    },
  };
  return step;
}
// A candidate that was just added to the trip, and what was said about that.
type Added = { name: string; text: string };
const NONE: Listing[] = [];

// Which comparisons are offered, which one is open, and which are archived. The filter is only for whoever set it.
export function useShelf({
  trip,
  state,
  load,
}: {
  trip: string;
  state: TripState | null;
  // null asks for whichever comes first.
  load: (wanted?: string | null) => Promise<TripState | null>;
}) {
  const { comparisons: all = NONE, comparison = null, members = [], me } = state ?? {};
  const at = comparison?.id ?? null;
  const [filter, setFilter] = useState(NO_FILTER);
  // Which half of them is looked at.
  const [part, look] = useState<Half>('shelved');
  // There was nothing to see when it was looked for.
  const [none, setNone] = useState(false);
  // The one opened last comes first.
  const [opened, setOpened] = useState<string[]>([]);
  // The one somebody has just asked for. One that opens because another went away was not.
  const [asked, setAsked] = useState<string | null>(null);
  // The one that was archived along with choosing a candidate, for as long as that is still being shown.
  const [leaving, setLeaving] = useState<string | null>(null);
  const step = useRef<Undoable | null>(null);
  const beaten = useRef(new Set<string>());
  // Those that go by what is done here, which needs no telling.
  const dropped = useRef(new Set<string>());
  const find = (id: string) => all.find((one) => one.id === id);
  const half = useMemo(() => HALVES[part](all), [all, part]);
  const fits = useMemo(() => half.filter((one) => passes(filter, one)), [half, filter]);
  const lost = none && !fits.length;
  // What somebody else changes meanwhile does not take the open one away.
  const shown = lost ? fits : half.filter((one) => one.id === at || fits.includes(one));

  // The server answers for one that is hidden as for one that is gone, so it may be either.
  const lostSight = (title: string) =>
    members.length > 1
      ? t(
        '“{title}”已被删除，或者你已不在它的出行人里。',
        '“{title}” was deleted, or you are no longer one of its travelers.',
        { title },
      )
      : t('“{title}”已被删除。', '“{title}” was deleted.', { title });

  function put(next: Filter) {
    setFilter(next);
    keep('filter', next);
    setNone(!half.length);
  }
  function go(id: string, wanted = false) {
    setNone(false);
    setAsked(wanted ? id : null);
    return load(id);
  }
  // A phone can look through the half that the open one is not in, which stays as it is meanwhile.
  function settle(next: Filter, { comparisons, comparison: open }: TripState, of: Half) {
    if (!isOn(next) || (open && halfOf(open) !== of)) return;
    const left = HALVES[of](comparisons).filter((one) => passes(next, one));
    setNone(!left.length);
    if (left.length && !left.some(({ id }) => id === open?.id)) void go(left[0].id);
  }
  function narrow(next: Filter) {
    put(next);
    settle(next, state!, part);
  }
  // To the other half: the archive opens at what was archived last, and the others at the one that was open before.
  // Not `asked` for where it only follows from the last one of a half going away.
  async function turn(wanted = true) {
    const to = part === 'filed' ? 'shelved' : 'filed';
    const own = HALVES[to](all);
    const left = own.filter((one) => passes(filter, one));
    const before = to === 'shelved' && opened.find((id) => left.some((one) => one.id === id));
    const next = before || (left[0] ?? own[0])?.id;
    look(to);
    setNone(!left.length);
    setAsked((wanted && next) || null);
    if (next || to === 'shelved') await load(next ?? null);
  }
  // Whatever is asked for can be seen, so a filter that hides it goes.
  async function open(id: string) {
    const known = find(id);
    if (known) look(halfOf(known));
    const next = await go(id, true);
    const one = next?.comparisons.find((other) => other.id === id);
    // Either gone, or another one has been asked for since.
    if (!one || next?.comparison?.id !== id) return;
    look(halfOf(one));
    if (passes(latest.current.filter, one)) return;
    put(NO_FILTER);
    notify('success', t('已取消筛选，以便显示“{title}”', 'The filter was cleared to show “{title}”', { title: one.title }));
  }
  // From one that is gone to the one beside it.
  async function leave(id: string) {
    if (id !== at) return void (await load());
    const index = shown.findIndex((one) => one.id === id);
    const next = shown[index + 1] ?? shown[index - 1];
    if (!next && part === 'filed') return turn(false);
    setNone(!next && isOn(filter));
    setAsked(null);
    await load(next?.id ?? null);
  }

  // The same for one that was deleted here, or that whoever is looking took themselves out of.
  function drop(id: string) {
    dropped.current.add(id);
    return leave(id);
  }

  // What can be undone next. Taking something back is no step of its own, and leaves one alone that was made meanwhile.
  function follow(next: Undoable | null, back: boolean) {
    if (!back) step.current = next;
    else if (step.current?.undoing) step.current = null;
  }
  // `again` takes back a restoring.
  // `shown` is over once a chosen candidate has been shown, which comes before the next comparison.
  async function archive(id: string, added?: Added, again = false, shown?: Promise<void>): Promise<boolean> {
    const title = find(id)?.title ?? '';
    const said = added?.text ?? '';
    let by: number | null;
    try {
      if (shown) setLeaving(id);
      by = (await post<Filed>('archive-comparison', trip, { id })).filed_by;
      await shown;
    } catch (failure) {
      setLeaving(null);
      const why = (failure as Error).message;
      // Out of sight by now, so there is nothing to try again, and what was added is said along with it.
      if (added && title && failure instanceof Refusal && failure.code === 'gone') {
        if (seen.current.all.some((one) => one.id === id)) dropped.current.add(id);
        await load();
        notify('success', sentences([stopped(said), lostSight(title)]));
        return false;
      }
      const unfiled = t(
        '{added}，但对比“{title}”没有归档：{why}',
        '{added}, but the comparison “{title}” was not archived: {why}',
        { added: said, title, why },
      );
      notify('error', added ? unfiled : why, {
        label: t('再试归档', 'Retry archiving'),
        run: () => void latest.current.archive(id, added, again),
      });
      await load();
      return false;
    }
    const mine = by === me;
    if (!mine) beaten.current.add(id);
    const own = undoableBy(() => latest.current.restore(id, { added }));
    follow(mine ? own : null, again);
    await latest.current.leave(id);
    setLeaving(null);
    const who = memberName(members, by);
    notify(
      'success',
      mine
        ? t('已归档“{title}”', 'Archived “{title}”', { title })
        : t('{who}已先归档“{title}”', '{who} had already archived “{title}”', { who, title }),
      { label: mine ? t('撤销', 'Undo') : t('恢复', 'Restore'), run: own.undo },
    );
    return true;
  }
  // `undoing` goes back to it. Taking back the archiving leaves the trip alone, which has to be said.
  async function restore(id: string, undoing?: { added?: Added }): Promise<boolean> {
    const one = find(id);
    try {
      await post('restore-comparison', trip, { id });
    } catch (failure) {
      notify('error', (failure as Error).message);
      await load();
      return false;
    }
    const hidden = !!one && !passes(filter, one);
    if (hidden) put(NO_FILTER);
    const own = undoableBy(() => latest.current.archive(id, undefined, true));
    follow(own, !!undoing);
    // One that is open, or was, is gone along with.
    if (undoing || id === seen.current.at) {
      look('shelved');
      await go(id);
    } else await load();
    const also = [
      undoing?.added && t('“{name}”仍在行程里。', '“{name}” is still in the trip.', { name: undoing.added.name }),
      hidden && t('筛选已取消。', 'The filter was cleared.'),
    ];
    notify(
      'success',
      sentences([t('已恢复对比“{title}”。', 'The comparison “{title}” was restored.', { title: one?.title ?? '' }), ...also]),
      undoing ? undefined : { label: t('撤销', 'Undo'), run: own.undo },
    );
    return true;
  }

  // What others archived meanwhile. The open one stays open, and says so itself as well.
  const seen = useRef({ all, at });
  useEffect(() => {
    const { all: before, at: was } = seen.current;
    seen.current = { all, at };
    if (before === all) return;
    const left = before.find(({ id }) => id === was && !find(id));
    // From the archive that leads back to the others, as none of it opens unless it is asked for.
    if (left && comparison && part !== halfOf(comparison)) look(halfOf(comparison));
    if (left && !dropped.current.delete(left.id)) return notify('success', lostSight(left.title));
    const gone = all.filter(
      ({ id, filed_at, filed_by }) =>
        filed_at && filed_by !== me && before.some((one) => one.id === id && !one.filed_at) && !beaten.current.delete(id),
    );
    const one = gone.find(({ id }) => id === at) ?? gone[0];
    if (!one) return;
    const who = memberName(members, one.filed_by);
    notify(
      'success',
      t('{who}已归档“{title}”', '{who} archived “{title}”', { who, title: one.title }),
      state!.can_edit ? { label: t('恢复', 'Restore'), run: () => void latest.current.restore(one.id) } : undefined,
    );
  });
  useEffect(() => {
    if (!at) return;
    const next = [at, ...opened.filter((id) => id !== at)];
    setOpened(next);
    keep('opened', next);
  }, [at]);

  // The first of them to arrive decides what is looked at, whichever try that is. Until then `begins` has the filter to go by.
  const begins = useRef<Filter | null>(null);
  async function start() {
    const [ids, last] = await Promise.all([recall('opened'), recall('filter')]);
    const [before, narrowed] = [(ids as string[] | null) ?? [], { ...NO_FILTER, ...(last as Filter | null) }];
    setOpened(before);
    setFilter(narrowed);
    begins.current = narrowed;
    void load(before[0]);
  }
  useEffect(() => {
    const narrowed = begins.current;
    if (!state || !narrowed) return;
    begins.current = null;
    if (!comparison) return;
    setAsked(comparison.id);
    look(halfOf(comparison));
    settle(narrowed, state, halfOf(comparison));
  }, [state]);

  const actions = { filter, archive, restore, leave };
  // Notices hold on to these, and reach the latest state through them.
  const latest = useRef(actions);
  latest.current = actions;
  return { ...actions, all, at, opened, part, half, fits, lost, shown, step, look, turn, narrow, open, drop, start, asked, leaving };
}
export type ShelfState = ReturnType<typeof useShelf>;
