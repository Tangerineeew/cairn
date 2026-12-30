import { useEffect, useMemo, useRef, useState } from 'react';
import { notify } from './ui';
import { archiver } from './card';
import { unarchived } from './derive';
import { post, type Candidate, type Comparison, type Filing, type Member } from './api';
import { many, t } from './i18n';
import { goesRound, moved, type View } from './engine';

type Screen = { of: string; view: View; at: string | null; picked: string[] };
type Step = { action: 'archive' | 'restore'; ids: string[]; before: Screen; reasons: Record<string, string | null>; undoing?: boolean };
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
}: {
  trip: string;
  comparison: Comparison;
  order: string[];
  members: Member[];
  me: number;
  canEdit: boolean;
  load: () => Promise<void>;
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
  const row = useMemo(
    () => candidates.filter(({ id, archived_at }) => !archived_at || shown.includes(id)).map(({ id }) => id),
    [candidates, shown.join()],
  );
  const archived = useMemo(
    () =>
      candidates
        .filter(({ id, archived_at }) => archived_at && !shown.includes(id))
        .sort((a, b) => b.archived_at!.localeCompare(a.archived_at!))
        .map(({ id }) => id),
    [candidates, shown.join()],
  );

  const several = (ids: string[]) =>
    ids.length > 1
      ? t(` ${ids.length} 个候选`, many(ids.length, 'candidate'))
      : t(`“${find(ids[0])?.name}”`, `“${find(ids[0])?.name}”`);
  const by = (id: string) => archiver(find(id)!, { members });
  function tellArchived(ids: string[]) {
    notify(
      'success',
      t(`${by(ids[0])}已归档${several(ids)}`, `${by(ids[0])} archived ${several(ids)}`),
      canEdit ? { label: t('恢复', 'Restore'), run: () => latest.current.restore(ids) } : undefined,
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
  const undoable = { label: t('撤销', 'Undo'), run: () => latest.current.undo() };

  async function archive(ids: string[]) {
    if (!canEdit || !ids.length) return;
    const mine = ids.filter((id) => !find(id)!.archived_at);
    // The next candidate takes the place of the archived one, so many can be gone through one after another.
    const gone = view === 'details' ? !!at && ids.includes(at) : view === 'overview';
    const index = row.indexOf(view === 'details' ? at! : ids[ids.length - 1]);
    const next =
      row.slice(index + 1).find((id) => !ids.includes(id)) ??
      row
        .slice(0, Math.max(0, index))
        .reverse()
        .find((id) => !ids.includes(id));
    setScreen({ ...now, picked: without(picked, ids), at: gone ? (next ?? null) : at });
    if (!mine.length) return tellArchived(ids);
    const step: Step = { action: 'archive', ids: mine, before: now, reasons: {} };
    history.current.push(step);
    const safe = mine.some((id) => find(id)!.in_trip !== 'none');
    notify(
      'success',
      t(
        `已归档${several(mine)}${safe ? '，行程中的内容不受影响' : ''}`,
        `Archived ${several(mine)}${safe ? '. What is in the trip stays' : ''}`,
      ),
      undoable,
    );
    const answer = await sendArchive(mine);
    if (!answer) return forget(mine, (other) => other === step);
    // Somebody else was first: their record stands, and it is not mine to undo.
    const theirs = answer.filter(({ archived_by }) => archived_by !== me).map(({ id }) => id);
    if (!theirs.length) return;
    forget(theirs, (other) => other === step);
    latest.current.tellArchived(theirs);
  }
  async function restore(ids: string[]) {
    const back = ids.filter((id) => find(id)?.archived_at);
    if (!canEdit || !back.length) return;
    const reasons = Object.fromEntries(back.map((id) => [id, find(id)!.archive_reason]));
    const step: Step = { action: 'restore', ids: back, before: now, reasons };
    history.current.push(step);
    notify(
      'success',
      t(
        `已恢复${several(back)}，分数和理由均已保留`,
        `Restored ${several(back)} with ${back.length > 1 ? 'their' : 'its'} scores and reasons`,
      ),
      undoable,
    );
    if (!(await sendRestore(back))) forget(back, (other) => other === step);
  }
  // Only the candidates of that step go back; whatever else changed meanwhile, by anyone, stays.
  async function undo() {
    if (!canEdit) return;
    // What is deleted can be neither archived nor restored any more.
    const step = history.current.filter((one) => !one.undoing && one.ids.some((id) => find(id))).at(-1);
    if (!step) return notify('success', t('没有可撤销的操作', 'Nothing to undo'));
    const { action, before, reasons } = step;
    const ids = step.ids.filter((id) => find(id));
    // It keeps its place until TREK has answered, so that a failed one can be tried again in its turn.
    step.undoing = true;
    if (action === 'archive' && before.of === stored.id && (before.view === view || view === 'overview'))
      setScreen({ ...before, view });
    notify('success', t(`已撤销：${several(ids).trim()}`, `Undone: ${several(ids)}`));
    const undone = await (action === 'archive' ? sendRestore(ids) : sendArchive(ids, reasons));
    if (undone) history.current = history.current.filter((other) => other !== step);
    else step.undoing = false;
  }
  const removed = useRef(new Set<string>());
  async function remove(id: string) {
    const { name, in_trip: inTrip } = find(id)!;
    const sure = await window.trek.confirm({
      title: t(`永久删除“${name}”？`, `Delete “${name}” permanently?`),
      message: t(
        `所有成员对它的分数和理由也会删除，无法恢复。${inTrip === 'none' ? '' : '行程中的内容会保留。'}`,
        `Everyone's scores and reasons for it go too. This cannot be undone.${inTrip === 'none' ? '' : ' What is in the trip stays.'}`,
      ),
      confirmLabel: t('永久删除', 'Delete permanently'),
      cancelLabel: t('取消', 'Cancel'),
      danger: true,
    });
    if (!sure) return;
    try {
      removed.current.add(id);
      await post('delete-candidate', trip, { id });
      notify('success', t(`已永久删除“${name}”`, `Deleted “${name}” permanently`));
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
          `“${deleted.join('”、“')}”已被永久删除`,
          `“${deleted.join('”, “')}” ${deleted.length > 1 ? 'were' : 'was'} deleted permanently`,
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

  const actions = {
    open: (id: string) => go({ view: 'details', at: id }),
    // The selection stays, so the same comparison is one step away.
    back: () => go({ view: 'overview' }),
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
      if (to >= 0 && to < picked.length) go({ picked: moved(picked, id, to) });
    },
    browse: () => go({ view: 'archive' }),
    step(by: number) {
      const index = row.indexOf(at!) + by;
      const id = goesRound(row.length) ? row.at(index % row.length) : row[index];
      if (id) go({ at: id });
    },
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
  return { ...actions, latest, comparison, view, at, picked, row, archived, active: unarchived(candidates) };
}
export type BoardState = ReturnType<typeof useBoard>;
