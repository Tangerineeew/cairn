import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { notify } from './ui';
import { memberName, unarchived } from './derive';
import { post, type Candidate, type Comparison, type Filing, type Member } from './api';
import { list, quoted, sentences, t } from './i18n';
import { goesRound, moved, type View } from './engine';
import { chosenText } from './chosen';
import type { Undoable } from './use-shelf';

type Screen = { of: string; view: View; at: string | null; picked: string[] };
type Step = {
  at: number;
  // The comparison as it was then: a notice can outlast it on screen.
  of: Comparison;
  action: 'archive' | 'restore';
  ids: string[];
  before: Screen;
  reasons: Record<string, string | null>;
  undoing?: boolean;
};
type Pending = Map<string, { turn: number; filing: Filing }>;

const RESTORED: Filing = { archived_at: null, archived_by: null, archive_reason: null };
const without = (ids: string[], gone: string[]) => ids.filter((id) => !gone.includes(id));

// Which candidates are looked at, selected and archived. Everything starts from the overview, and what is open or compared follows
// from the cards chosen there.
export function useBoard({
  trip,
  comparison: stored,
  order,
  members,
  me,
  canEdit,
  load,
  other,
  onArrange,
}: {
  trip: string;
  comparison: Comparison;
  order: string[];
  members: Member[];
  me: number;
  canEdit: boolean;
  load: () => Promise<unknown>;
  // The last thing done to a whole comparison, which is taken back in its turn.
  other: RefObject<Undoable | null>;
  // All of them, in the order somebody has just made.
  onArrange: (ids: string[]) => void;
}) {
  const [screen, setScreen] = useState<Screen>({ of: stored.id, view: 'overview', at: null, picked: [] });
  // My own archiving shows at once and stays on top of what is loaded until the server has answered.
  const [pending, setPending] = useState<Pending>(new Map());
  const comparison = useMemo(() => {
    const place = ({ id }: Candidate) => order.indexOf(id) + 1 || Infinity;
    return {
      ...stored,
      candidates: stored.candidates
        .map((candidate) =>
          pending.has(candidate.id) ? { ...candidate, ...pending.get(candidate.id)!.filing } : candidate,
        )
        .sort((a, b) => place(a) - place(b) || a.position - b.position),
    };
  }, [stored, order, pending]);
  const { candidates } = comparison;
  const find = (id: string) => candidates.find((candidate) => candidate.id === id);

  // What was archived by someone else stays while it is looked at; what was deleted cannot.
  function settle({ of, view, at, picked }: Screen): Screen {
    if (of !== stored.id) return { of: stored.id, view: 'overview', at: null, picked: [] };
    const left = picked.filter((id) => find(id) && (view === 'compare' || !find(id)!.archived_at));
    const fits = view === 'details' ? at && find(at) : view !== 'compare' || left.length > 1;
    return { of, view: fits ? view : 'overview', at, picked: left.length === picked.length ? picked : left };
  }
  const now = settle(screen);
  if (now.of !== screen.of || now.view !== screen.view || now.picked !== screen.picked) setScreen(now);
  const { view, at, picked } = now;
  const visible = ({ view, at, picked }: Screen) => (view === 'details' ? [at!] : view === 'compare' ? picked : []);
  const shown = visible(now);
  // Those that were chosen come first, the latest of them on top. `plain` is the order without that.
  const { plain, chosen } = useMemo(() => {
    const live = candidates.filter(({ id, archived_at }) => !archived_at || shown.includes(id));
    const added = live
      .filter((one) => !one.archived_at && one.chosen)
      .sort((a, b) => (b.added_at ?? '').localeCompare(a.added_at ?? ''));
    return { plain: live.map(({ id }) => id), chosen: added.map(({ id }) => id) };
  }, [candidates, shown.join()]);
  const movable = useMemo(() => without(plain, chosen), [plain, chosen]);
  const row = useMemo(() => [...chosen, ...movable], [chosen, movable]);
  // The chosen one that was looked at last stays in front of the others, which lie behind it.
  const front = chosen.find((id) => id === at) ?? chosen[0] ?? null;
  const faces = useMemo(() => [...(front ? [front] : []), ...movable], [front, movable]);
  const archived = useMemo(
    () =>
      candidates
        .filter(({ id, archived_at }) => archived_at && !shown.includes(id))
        .sort((a, b) => b.archived_at!.localeCompare(a.archived_at!))
        .map(({ id }) => id),
    [candidates, shown.join()],
  );

  // Those of a comparison as they are now, or as they were `then` when it is no longer open or the filter hides it.
  const among = (then: Comparison, ids: string[]) =>
    (then.id === stored.id && candidates.length ? candidates : then.candidates).filter(({ id }) => ids.includes(id));
  function tellArchived(ids: string[], then = comparison) {
    const all = among(then, ids);
    if (!all.length) return;
    const who = memberName(members, all[0].archived_by);
    notify(
      'success',
      all.length > 1
        ? t('{who}已归档 {n} 个候选', '{who} archived {n, plural, one {# candidate} other {# candidates}}', { who, n: all.length })
        : t('{who}已归档“{name}”', '{who} archived “{name}”', { who, name: all[0].name }),
      canEdit ? { label: t('恢复', 'Restore'), run: () => latest.current.restore(ids, then) } : undefined,
    );
  }
  function go(change: Partial<Screen>) {
    const next = { ...now, ...change };
    const put = without(shown, visible(next)).filter((id) => find(id)?.archived_at);
    if (put.length) tellArchived(put);
    setScreen(next);
  }

  // One request after another, so an undo never overtakes what it undoes.
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const turns = useRef(0);
  async function send<T>(ids: string[], filing: (id: string) => Filing, action: string, body: object) {
    const turn = ++turns.current;
    setPending((old) => new Map([...old, ...ids.map((id) => [id, { turn, filing: filing(id) }] as const)]));
    const sent = line.current.then(() => post<T>(action, trip, body));
    line.current = sent.catch(() => {});
    const answer = await sent.catch((failure: Error) => {
      notify('error', failure.message);
      return null;
    });
    await load();
    setPending((old) => new Map([...old].filter(([, { turn: other }]) => other !== turn)));
    return answer;
  }
  const history = useRef<Step[]>([]);
  const forget = (ids: string[], from: (step: Step) => boolean = () => true) => {
    for (const step of history.current) if (from(step)) step.ids = without(step.ids, ids);
    history.current = history.current.filter((step) => step.ids.length);
  };
  const sendArchive = (ids: string[], reasons: Step['reasons'] = {}) =>
    send<(Filing & { id: string })[]>(
      ids,
      (id) => ({ archived_at: new Date().toISOString(), archived_by: me, archive_reason: reasons[id] ?? null }),
      'archive',
      { ids, reasons },
    );
  const sendRestore = (ids: string[]) => send(ids, () => RESTORED, 'restore', { ids });
  const undoable = (step: Step) => ({ label: t('撤销', 'Undo'), run: () => latest.current.undo(step) });

  async function archive(ids: string[]) {
    if (!canEdit || !ids.length) return;
    const mine = ids.filter((id) => !find(id)!.archived_at);
    // The next candidate takes the place of the archived one, so many can be gone through one after another.
    const gone = view === 'details' ? !!at && ids.includes(at) : view === 'overview';
    const from = view === 'details' ? at! : ids[ids.length - 1];
    const line = view === 'overview' && movable.includes(from) ? faces : row;
    const index = line.indexOf(from);
    const next =
      line.slice(index + 1).find((id) => !ids.includes(id)) ??
      line
        .slice(0, Math.max(0, index))
        .reverse()
        .find((id) => !ids.includes(id));
    setScreen({ ...now, picked: without(picked, ids), at: gone ? (next ?? null) : at });
    if (!mine.length) return tellArchived(ids);
    const step: Step = { at: Date.now(), of: comparison, action: 'archive', ids: mine, before: now, reasons: {} };
    history.current.push(step);
    const told = among(comparison, mine);
    const text =
      told.length > 1
        ? t('已归档 {n} 个候选', 'Archived {n, plural, one {# candidate} other {# candidates}}', { n: told.length })
        : t('已归档“{name}”', 'Archived “{name}”', { name: told[0].name });
    notify('success', text, undoable(step));
    const answer = await sendArchive(mine);
    if (!answer) return forget(mine, (other) => other === step);
    // Somebody else was first: their record stands, and it is not mine to undo.
    const theirs = answer.filter(({ archived_by }) => archived_by !== me).map(({ id }) => id);
    if (!theirs.length) return;
    forget(theirs, (other) => other === step);
    const filings = new Map(answer.map((one) => [one.id, one]));
    latest.current.tellArchived(theirs, { ...comparison, candidates: candidates.map((one) => ({ ...one, ...filings.get(one.id) })) });
  }
  async function restore(ids: string[], then = comparison) {
    const gone = among(then, ids).filter(({ archived_at }) => archived_at);
    if (!canEdit || !gone.length) return;
    const back = gone.map(({ id }) => id);
    const reasons = Object.fromEntries(gone.map(({ id, archive_reason }) => [id, archive_reason]));
    const step: Step = { at: Date.now(), of: then, action: 'restore', ids: back, before: now, reasons };
    history.current.push(step);
    notify(
      'success',
      gone.length > 1
        ? t(
            '已恢复 {n} 个候选，分数和理由均已保留',
            'Restored {n, plural, one {# candidate} other {# candidates}} with their scores and reasons',
            { n: gone.length },
          )
        : t('已恢复“{name}”，分数和理由均已保留', 'Restored “{name}” with its scores and reasons', { name: gone[0].name }),
      undoable(step),
    );
    if (!(await sendRestore(back))) forget(back, (other) => other === step);
  }
  // Only the candidates of that step go back; whatever else changed meanwhile, by anyone, stays. A notice names its own step, and
  // otherwise it is the last one that is not on its way back already.
  async function undo(own?: Step) {
    if (!canEdit || own?.undoing) return;
    // What is deleted can be neither archived nor restored any more.
    const left = (one: Step) => among(one.of, one.ids);
    const step = own ?? history.current.filter((one) => !one.undoing && left(one).length).at(-1);
    const whole = other.current;
    if (!own && whole && !whole.undoing && whole.at > (step?.at ?? 0)) return whole.undo();
    const all = step ? left(step) : [];
    if (!step || !all.length) return notify('success', t('没有可撤销的操作', 'Nothing to undo'));
    const { action, before, reasons } = step;
    const ids = all.map(({ id }) => id);
    // It keeps its place until TREK has answered, so that a failed one can be tried again in its turn.
    step.undoing = true;
    if (action === 'archive' && before.of === stored.id && (before.view === view || view === 'overview'))
      setScreen({ ...before, view });
    const undid =
      all.length > 1
        ? t('已撤销：{n} 个候选', 'Undone: {n, plural, one {# candidate} other {# candidates}}', { n: all.length })
        : t('已撤销：“{name}”', 'Undone: “{name}”', { name: all[0].name });
    notify('success', undid);
    const undone = await (action === 'archive' ? sendRestore(ids) : sendArchive(ids, reasons));
    if (undone) history.current = history.current.filter((other) => other !== step);
    else step.undoing = false;
  }
  const removed = useRef(new Set<string>());
  async function remove(id: string) {
    const { name, in_trip: inTrip } = find(id)!;
    const sure = await window.trek.confirm({
      title: t('永久删除“{name}”？', 'Delete “{name}” permanently?', { name }),
      message: sentences([
        t('所有成员对它的分数和理由也会删除，无法恢复。', 'Everyone\'s scores and reasons for it are deleted too. This cannot be undone.'),
        inTrip !== 'none' && t('行程中的内容会保留。', 'Anything already in the trip stays.'),
      ]),
      confirmLabel: t('永久删除', 'Delete permanently'),
      cancelLabel: t('取消', 'Cancel'),
      danger: true,
    });
    if (!sure) return;
    try {
      removed.current.add(id);
      await post('delete-candidate', trip, { id });
      notify('success', t('已永久删除“{name}”', 'Deleted “{name}” permanently', { name }));
    } catch (failure) {
      removed.current.delete(id);
      notify('error', (failure as Error).message);
    }
    await load();
  }
  // Only its filing, so what others change about it meanwhile shows at once.
  function explain(id: string, reason: string) {
    const { archived_at, archived_by } = find(id)!;
    return send([id], () => ({ archived_at, archived_by, archive_reason: reason || null }), 'archive-reason', { id, reason });
  }

  // What others did meanwhile. Something being looked at says so on its own card.
  const seen = useRef({ stored, shown });
  useEffect(() => {
    const { stored: old, shown: looked } = seen.current;
    seen.current = { stored, shown };
    if (old === stored) return;
    if (old.id !== stored.id) return void (history.current = []);
    const was = new Map(old.candidates.map((candidate) => [candidate.id, candidate]));
    const deleted = looked.filter((id) => !find(id) && !removed.current.has(id)).map((id) => was.get(id)!.name);
    if (deleted.length)
      notify(
        'success',
        t(
          '{names}已被永久删除',
          '{n, plural, one {{names} was deleted permanently} other {{names} were deleted permanently}}',
          { names: list(deleted.map(quoted)), n: deleted.length },
        ),
      );
    const taken = stored.candidates
      .filter(
        ({ id, archived_at, archived_by }) =>
          archived_at && archived_by !== me && was.has(id) && !was.get(id)!.archived_at,
      )
      .map(({ id }) => id)
      .filter((id) => !shown.includes(id) && !pending.has(id));
    if (taken.length) tellArchived(taken);
  });

  // Puts these behind so many of the others; those that are chosen have a place of their own.
  function place(ids: string[], to: number) {
    const next = moved(movable, movable.filter((id) => ids.includes(id)), to);
    if (next.join() === movable.join()) return;
    const left = [...next];
    onArrange(candidates.map(({ id }) => (movable.includes(id) ? left.shift()! : id)));
    return next;
  }
  // Where a card went by key or button, for whoever cannot see it.
  const [told, setTold] = useState('');

  const title = chosen.length ? chosenText() : '';
  const actions = {
    open: (id: string) => go({ view: 'details', at: id }),
    // The selection stays, so the same comparison is one step away.
    back: () => go({ view: 'overview' }),
    // With what was chosen last in front.
    present: () => go({ view: 'overview', at: null }),
    leave(id: string) {
      if (view !== 'compare') return go({ view: 'overview' });
      go({ picked: without(picked, [id]) });
      if (picked.length === 2 && !find(id)?.archived_at)
        notify(
          'success',
          t(
            '对比至少需要两个候选，已返回总览',
            'A comparison needs at least two candidates, so you are back in the overview',
          ),
        );
    },
    pick: (id: string) => go({ picked: picked.includes(id) ? without(picked, [id]) : [...picked, id] }),
    pickAll: () => go({ picked: row }),
    clear: () => go({ picked: [], view: view === 'compare' ? 'overview' : view }),
    compare(also: string | null = null) {
      const ids = row.filter((id) => picked.includes(id) || (picked.length < 2 && id === also));
      if (ids.length < 2) return notify('success', t('请至少选择两个候选', 'Select at least two candidates'));
      go({ view: 'compare', picked: ids });
    },
    placeOf: (id: string) => picked.indexOf(id),
    // To another place among the compared ones.
    move(id: string, to: number) {
      if (to >= 0 && to < picked.length) go({ picked: moved(picked, [id], to) });
    },
    place,
    // As many places on or back, or as far as it goes.
    shift(ids: string[], by: number) {
      const going = movable.filter((id) => ids.includes(id));
      const to = Math.max(0, Math.min(movable.length - going.length, movable.indexOf(going[0]) + by));
      const next = going.length ? place(going, to) : undefined;
      if (!next) return;
      const { name } = find(going[0])!;
      setTold(t('{name}：第 {at} 个，共 {n} 个', '{name}: {at} of {n}', { name, at: to + 1, n: next.length }));
    },
    // What is chosen by now, in words.
    said: () => title,
    browse: () => go({ view: 'archive' }),
    // To the next one of the open stack, or in the overview of the chosen ones.
    step(by: number) {
      const [ids, now] = view === 'overview' ? [chosen, front] : [row, at];
      const index = ids.indexOf(now!) + by;
      const id = goesRound(ids.length) ? ids.at(index % ids.length) : ids[index];
      if (id) go({ at: id });
    },
    bring: (id: string) => go({ at: id }),
    archive,
    restore,
    undo,
    remove,
    explain,
    tellArchived,
  };
  // Cards and notices hold on to one set of functions, which always reach the latest state.
  const latest = useRef(actions);
  latest.current = actions;
  const cards = { row, plain, chosen, front, faces, movable, archived, active: unarchived(candidates) };
  return { ...actions, ...cards, latest, comparison, view, at, picked, title, told };
}
export type BoardState = ReturnType<typeof useBoard>;
