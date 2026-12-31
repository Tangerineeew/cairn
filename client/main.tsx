import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createRoot } from 'react-dom/client';
import './fonts.css';
import './style.css';
import { cut, Icon, Notices, notify, Phone, Presence, tip, Tips } from './ui';
import { Board, SettingsButton } from './board';
import { useBoard } from './use-board';
import { useShelf, type ShelfState } from './use-shelf';
import { DeckButton, FiledNote, nothing, Shelf, Spot } from './shelf';
import { turnWheel } from './sideways';
import { TOOLS } from './strip';
import { Deck } from './deck';
import { datesOf, halfOf, NO_FILTER, type Half } from './comparisons';
import { People, scorers, Stranded } from './travelers';
import { Shortcuts, usePageKeys } from './shortcuts';
import { CandidateForm } from './candidate-form';
import { ComparisonDialog } from './dialogs';
import { SelectDialog } from './choose';
import { waiting } from './derive';
import { useSort } from './use-sort';
import { BasisSwitch, guestsText } from './values';
import { Stack, TypePicker } from './booking-type';
import { bookingType, type BookingType } from '../shared/booking-types.cjs';
import manifest from '../trek-plugin.json';
import { language, list, loadMessages, setLocale, t } from './i18n';
import type { BoardProps } from './context';
import {
  get,
  post,
  type Basis,
  type Candidate,
  type Comparison,
  type Context,
  type Rates,
  type TripState,
} from './api';

// `of` is the comparison it was opened for: it closes as soon as another one is open, such as when that one is gone.
type Open = { of?: string } & (
  | { kind: 'new'; type: BookingType }
  | { kind: 'settings'; at?: string }
  | { kind: 'candidate'; candidate: Candidate | null; part?: string }
  | { kind: 'select'; candidate: Candidate }
  | { kind: 'find' }
  | { kind: 'shortcuts' }
);

function Header({ trip }: { trip: string }) {
  return (
    <header className="hero">
      <span className="symbol" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <div>
        <span className="eyebrow">{trip}</span>
        <h1>{manifest.name}</h1>
        <p>{t('想去哪儿，一起挑。', 'Pick the next stop, together.')}</p>
      </div>
    </header>
  );
}

// Without a comparison to open: the trip has none, or all of them are archived.
function Start({ onPick, archived }: { onPick?: (type: BookingType) => void; archived: false | (() => void) }) {
  const words = onPick
    ? t('选择类型，添加候选，共同打分后加入行程。', 'Choose a type, add candidates, score them together, and add the one you choose to the trip.')
    : t(
        '有编辑权限的成员新建对比后，你可以在这里查看并打分。',
        'Once a member who can edit the trip creates one, you can view and score it here.',
      );
  return (
    <div className="start">
      {!onPick && <Stack />}
      <h2>
        {archived
          ? t('所有对比都已归档', 'All comparisons are archived')
          : onPick
            ? t('新建对比', 'New comparison')
            : t('这次旅行还没有对比', 'No comparisons in this trip yet')}
      </h2>
      {archived ? (
        <>
          <button type="button" className="trek-btn trek-btn--secondary" onClick={archived}>
            <Icon name="shelve" />
            {t('打开归档', 'Open the archive')}
          </button>
          {onPick && <h3>{t('新建对比', 'New comparison')}</h3>}
        </>
      ) : (
        <p className="sub">{words}</p>
      )}
      {onPick && <TypePicker onPick={onPick} />}
    </div>
  );
}

function App({ trip, phone }: { trip: string; phone: boolean }) {
  const [state, setState] = useState<TripState | null>(null);
  const [error, setError] = useState('');
  const [rates, setRates] = useState<Rates | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const chosen = useRef<string | null>(null);
  // The board knows what is archived, and how to undo it.
  const archive = useRef<(id: string) => void>(() => {});
  // Shows what was just chosen, and is done when that is over.
  const celebrate = useRef<(of: string) => Promise<void>>(async () => {});
  // Whether a phone shows all comparisons.
  const [deck, setDeck] = useState(false);
  const wanted = useRef('');
  const comparison = state?.comparison ?? null;
  const at = comparison?.id;
  if (open?.of && open.of !== at) setOpen(null);
  const openHere = useCallback((next: Open) => setOpen({ ...next, of: at }), [at]);

  // One load at a time: whatever asks meanwhile shares the one that follows, so a burst of changes costs two loads, not ten.
  const running = useRef<Promise<TripState | null> | null>(null);
  const following = useRef<Promise<TripState | null> | null>(null);
  const load = useCallback(
    (wanted?: string | null): Promise<TripState | null> => {
      if (wanted !== undefined) chosen.current = wanted;
      if (running.current)
        return (following.current ??= running.current.then(() => {
          following.current = null;
          return load();
        }));
      running.current = (async () => {
        let next: TripState | null = null;
        try {
          next = await get<TripState>('state', trip, chosen.current ? { id: chosen.current } : {});
          setState(next);
          setError('');
          // Someone may have picked another comparison while this one was on its way.
          if (!following.current) chosen.current = next.comparison?.id ?? null;
        } catch (failure) {
          setError((failure as Error).message);
        }
        running.current = null;
        return next;
      })();
      return running.current;
    },
    [trip],
  );
  const shelf = useShelf({ trip, state, load });
  const closed = !comparison;
  usePageKeys({
    '/': !!state?.comparisons.length && (() => setOpen({ kind: 'find' })),
    ...(closed && {
      z: () => shelf.step.current?.undo(),
      '?': () => setOpen({ kind: 'shortcuts' }),
    }),
  });

  useEffect(() => {
    const begun = shelf.start();
    // Our own changes, and the trip rows that decide whether a choice is still in the trip.
    let timer = 0;
    const stop = window.trek.onEvent((event) => {
      if (!/^plugin:|^(place|accommodation|reservation|member|trip):/.test(event)) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void begun.then(() => load()), 250);
    });
    return () => {
      stop();
      window.clearTimeout(timer);
    };
  }, [trip, load]);
  const currency = state?.trip.currency;
  useEffect(() => {
    if (currency) get<Rates>('rates', trip).then(setRates, () => setRates(null));
  }, [trip, currency]);

  if (error && !state)
    return (
      <div className="start">
        <p>{error}</p>
        <button type="button" className="trek-btn trek-btn--secondary" onClick={() => void load()}>
          {t('重试', 'Try again')}
        </button>
      </div>
    );
  if (!state)
    return (
      <div className="page" aria-busy="true">
        <div className="trek-skeleton block" />
      </div>
    );

  const close = () => setOpen(null);
  // Those of another currency say nothing about this one.
  const knownRates = rates?.base === currency ? rates! : { base: state.trip.currency, rates: null };
  const title = <Header trip={state.trip.title} />;
  const make = (type: BookingType) => setOpen({ kind: 'new', type });
  const find = () => setOpen({ kind: 'find' });
  // What is asked for last is what all of them give way to.
  const show = async (id: string, again = false) => {
    wanted.current = id;
    // The one on screen is asked for again when another is already on its way.
    if (again || id !== shelf.at || id !== chosen.current || shelf.lost) await shelf.open(id);
    if (wanted.current === id) setDeck(false);
  };
  // It opens at the half that the open one is in, and leaves it at that.
  const halfOfOpen = comparison ? halfOf(comparison) : 'shelved';
  const unfold = (part: Half) => {
    shelf.look(part);
    setDeck(true);
  };
  const switcher = phone ? (
    <DeckButton {...{ shelf, state }} onOpen={() => unfold(halfOfOpen)} />
  ) : (
    <Shelf {...{ shelf, state }} onFind={find} onNew={make} />
  );

  return (
    <>
      {comparison ? (
        <Compared
          trip={trip}
          phone={phone}
          state={state}
          comparison={comparison}
          rates={knownRates}
          title={title}
          error={error}
          load={load}
          shelf={shelf}
          switcher={switcher}
          onOpen={openHere}
          archive={archive}
          celebrate={celebrate}
        />
      ) : (
        <div className="page trek-scroll">
          {title}
          {state.comparisons.length > 0 && <section className="trek-card toolbar">{switcher}</section>}
          <div className="trek-card panel">
            <Start
              onPick={state.can_edit ? make : undefined}
              archived={state.comparisons.length > 0 && (() => (phone ? unfold('filed') : void shelf.turn()))}
            />
          </div>
          <Notices />
        </div>
      )}
      {phone && (
        <Deck
          {...{ trip, shelf, state }}
          open={deck && state.comparisons.length > 0}
          onFind={find}
          onNew={make}
          onPick={(id) => void show(id)}
          onClose={() => {
            shelf.look(halfOfOpen);
            setDeck(false);
          }}
        />
      )}
      <Presence>{dialog()}</Presence>
    </>
  );

  function dialog() {
    if (!open || !state) return null;
    const base = { trip, onClose: close, onSaved: (id: string) => show(id, true) };
    if (open.kind === 'find') return <Spot shelf={shelf} members={state.members} onPick={(id) => void show(id)} onClose={close} />;
    if (open.kind === 'shortcuts') return <Shortcuts phone={phone} canEdit={state.can_edit} onClose={close} />;
    if (open.kind === 'new') return <ComparisonDialog key="new" {...base} state={state} type={open.type} />;
    if (!comparison) return null;
    if (open.kind === 'settings')
      return (
        <ComparisonDialog
          key="settings"
          {...base}
          state={state}
          comparison={comparison}
          at={open.at}
          onGone={() => shelf.drop(comparison.id)}
          onFile={async () => {
            if (comparison.filed_at) await shelf.restore(comparison.id);
            else if (!(await shelf.archive(comparison.id))) return;
            close();
          }}
        />
      );
    if (open.kind === 'select')
      return (
        <SelectDialog
          key={open.candidate.id}
          {...base}
          comparison={comparison}
          candidate={open.candidate}
          members={state.members}
          onSaved={() => load()}
          onChosen={() => celebrate.current(comparison.id)}
          onFile={(added, shown) => shelf.archive(comparison.id, added, false, shown)}
        />
      );
    const { candidate } = open;
    const filed = comparison.candidates.find(({ id }) => id === candidate?.id)?.archived_at;
    return (
      <CandidateForm
        key={candidate?.id ?? 'new'}
        {...base}
        onSaved={load}
        onArchive={
          candidate && !filed
            ? () => {
                close();
                archive.current(candidate.id);
              }
            : undefined
        }
        comparison={comparison}
        candidate={candidate}
        days={state.trip}
        at={open.part}
        rates={knownRates}
        phone={phone}
      />
    );
  }
}

function Compared({
  trip,
  phone,
  state,
  comparison: open,
  rates,
  title,
  error,
  load,
  shelf,
  switcher,
  onOpen,
  archive,
  celebrate,
}: {
  trip: string;
  phone: boolean;
  state: TripState;
  comparison: Comparison;
  rates: Rates;
  title: ReactNode;
  error: string;
  load: () => Promise<unknown>;
  shelf: ShelfState;
  switcher: ReactNode;
  onOpen: (open: Open) => void;
  archive: RefObject<(id: string) => void>;
  celebrate: RefObject<(of: string) => Promise<void>>;
}) {
  const { members: everyone, me, can_edit: canEdit } = state;
  // Every count, order and hint about scores goes by these.
  const members = useMemo(() => scorers(open, everyone), [open, everyone]);
  // While the filter lets nothing through, the open one stays out of sight, and everything around it stays where it is.
  const { lost } = shelf;
  const stored = useMemo(() => (lost ? { ...open, candidates: [] } : open), [open, lost]);
  const sorting = useSort({ trip, comparison: stored, members, rates });
  const { best } = sorting;
  const [wanted, setWanted] = useState<{ of: string; basis: Basis } | null>(null);
  const basis = wanted?.of === stored.id ? wanted.basis : null;
  const { order, arrange: onArrange } = sorting;
  const board = useBoard({ trip, comparison: stored, order, members: everyone, me, canEdit, load, other: shelf.step, onArrange });
  const { comparison, active } = board;
  archive.current = (id) => void board.archive([id]);
  const settled = active.map(({ id }) => id).join() === best.filter((id) => active.some((one) => one.id === id)).join();
  const late = waiting(comparison.candidates, members);
  const names = late.map(({ name }) => name);

  const scored = late.length
    ? t('{names} 尚未完成打分', 'Still scoring: {names}', { names: list(names) })
    : t('所有人都已打分', 'Everyone has scored');

  const props = useMemo<BoardProps>(
    () => ({
      trip,
      comparison,
      members,
      everyone,
      me,
      canEdit,
      rates,
      basis,
      onBasis: (next) => setWanted({ of: stored.id, basis: next }),
      onEdit: (candidate, part) => onOpen({ kind: 'candidate', candidate, part }),
      onSettings: (criterion) => onOpen({ kind: 'settings', at: criterion?.id }),
      onSelect: (candidate) => onOpen({ kind: 'select', candidate }),
      // Not behind a one-at-a-time guard: scoring several quickly must not lose a score.
      onOpinion: async (candidate, change) => {
        try {
          await post('opinion', trip, { candidate_id: candidate.id, ...change });
          await load();
          return true;
        } catch (failure) {
          notify('error', (failure as Error).message);
          return false;
        }
      },
    }),
    [comparison, members, everyone, me, canEdit, rates.base, rates.rates, basis, stored.id, trip, load, onOpen],
  );
  const pickPeople = () => onOpen({ kind: 'settings', at: 'travelers' });
  const prices = <BasisSwitch comparison={comparison} basis={basis} onBasis={props.onBasis} />;
  const add = canEdit && (
    <button
      type="button"
      className="trek-btn trek-btn--primary"
      onClick={() => onOpen({ kind: 'candidate', candidate: null })}
    >
      <Icon name="plus" />
      {t('添加候选', 'Add candidate')}
    </button>
  );
  const missing = active.length > 0 ? late : [];
  const people = <People comparison={open} members={everyone} late={missing} onEdit={canEdit ? pickPeople : undefined} />;
  const help = phone ? t('操作说明', 'Gestures') : t('快捷键与操作', 'Shortcuts and gestures');
  // A phone has these beside the name, a computer beside the button that adds.
  const about = !lost && (
    <>
      <button
        type="button"
        className="round"
        aria-label={help}
        {...tip(help, phone ? undefined : '?')}
        onClick={() => onOpen({ kind: 'shortcuts' })}
      >
        <Icon name="help" />
      </button>
      {canEdit && <SettingsButton onClick={() => props.onSettings()} />}
    </>
  );
  const intro = (
    <>
      {title}
      <section className="trek-card toolbar">
        {switcher}
        {phone && about}
        {!lost && (
          <div id={TOOLS} className="tools" role={phone ? 'group' : 'tabpanel'} aria-label={stored.title}>
            <div className="toolfacts sub">
              {datesOf(stored) && <span>{datesOf(stored)}</span>}
              {stored.guests && <span>{guestsText(stored.guests)}</span>}
              {people}
              {active.length > 0 && members.length > 0 && (
                <span className="late" {...cut(scored)}>
                  {scored}
                </span>
              )}
            </div>
            <div className="actions">
              {prices}
              {!phone && about}
              {add}
            </div>
          </div>
        )}
        {!lost && !members.length && <Stranded onEdit={pickPeople} />}
        {!lost && <FiledNote state={state} shelf={shelf} onRestore={() => void shelf.restore(stored.id)} />}
        {error && (
          <p className="failure" role="alert">
            {error}
          </p>
        )}
      </section>
    </>
  );
  const empty = !active.length && (
    <div className="start">
      {lost ? (
        <>
          <h2>{nothing(shelf)}</h2>
          <button
            type="button"
            className="trek-btn trek-btn--secondary"
            onClick={() => (shelf.half.length ? shelf.narrow(NO_FILTER) : void shelf.turn())}
          >
            {shelf.half.length ? t('取消筛选', 'Clear filter') : t('返回对比', 'Back to comparisons')}
          </button>
        </>
      ) : comparison.candidates.length ? (
        <>
          <h2>{t('全部候选均已归档', 'All candidates are archived')}</h2>
          <button type="button" className="trek-btn trek-btn--secondary" onClick={board.browse}>
            {t('打开归档', 'Open the archive')}
          </button>
        </>
      ) : (
        <>
          <Stack type={bookingType(stored.type)} />
          <h2>{t('还没有候选', 'No candidates yet')}</h2>
          <p className="sub">
            {canEdit
              ? t('粘贴链接或手动填写，添加两个以上即可对比。', 'Paste a link or fill in the form. Once there are two or more, you can compare them.')
              : t('添加候选后，你可以在这里查看并打分。', 'Once candidates are added, you can view and score them here.')}
          </p>
        </>
      )}
    </div>
  );
  return (
    <Board
      props={props}
      board={board}
      phone={phone}
      intro={intro}
      empty={empty}
      sorting={sorting}
      stale={!settled}
      asked={shelf.asked}
      celebrate={celebrate}
      onHelp={() => onOpen({ kind: 'shortcuts' })}
    />
  );
}

function Root() {
  const [context, setContext] = useState<Context | null>(null);
  useEffect(() => {
    let last: Context;
    return window.trek.onContext(async (next) => {
      last = next;
      const messages = await loadMessages(next.locale);
      // The language may have changed again meanwhile.
      if (last !== next) return;
      setLocale(next.locale, messages);
      document.documentElement.lang = language();
      setContext(next);
    });
  }, []);
  useEffect(turnWheel, []);
  if (!context?.tripId) return null;
  const phone = context.viewport?.formFactor === 'phone';
  return (
    <Phone.Provider value={phone}>
      {/* Begins anew in another language, as cards and forms keep words of the one they were drawn in. */}
      <App key={`${context.tripId} ${language()}`} trip={context.tripId} phone={phone} />
      <Tips />
    </Phone.Provider>
  );
}

createRoot(document.getElementById('root')!).render(<Root />);
