import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createRoot } from 'react-dom/client';
import './fonts.css';
import './style.css';
import { Avatar, Icon, Menu, Notices, notify, Phone, Presence, Segmented, tip, Tips } from './ui';
import { Board, SettingsButton } from './board';
import { useBoard } from './use-board';
import { Shortcuts } from './shortcuts';
import { CandidateForm } from './candidate-form';
import { ComparisonDialog, SelectDialog } from './dialogs';
import { ranked, waiting } from './derive';
import { BasisSwitch, guestsText } from './values';
import { said, Stack, TypeIcon, TypePicker } from './booking-type';
import { BOOKING_TYPES, bookingType, type BookingType } from '../shared/booking-types.cjs';
import manifest from '../trek-plugin.json';
import { dateRange, date, setLocale, t } from './i18n';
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

type Open =
  | { kind: 'new'; type: BookingType }
  | { kind: 'settings'; at?: string }
  | { kind: 'candidate'; candidate: Candidate | null; part?: string }
  | { kind: 'select'; candidate: Candidate }
  | { kind: 'shortcuts' };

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
        <p>{t('共同比较候选，选定下一站。', 'Compare together, then pick the next stop.')}</p>
      </div>
    </header>
  );
}

function Start({ onPick }: { onPick?: (type: BookingType) => void }) {
  if (!onPick)
    return (
      <div className="start">
        <Stack />
        <h2>{t('这次旅行还没有对比', 'No comparisons in this trip yet')}</h2>
        <p className="sub">
          {t(
            '有编辑权限的成员新建对比后，你可以在这里查看并打分。',
            'Once a member who can edit the trip creates one, you can view and score it here.',
          )}
        </p>
      </div>
    );
  return (
    <div className="start">
      <h2>{t('新建对比', 'New comparison')}</h2>
      <p className="sub">
        {t(
          '选择类型，添加候选，共同打分后加入行程。',
          'Choose a type, add candidates, score them together, and add the one you choose to the trip.',
        )}
      </p>
      <TypePicker onPick={onPick} />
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
  const comparison = state?.comparison ?? null;

  // One load at a time: whatever asks meanwhile shares the one that follows, so a burst of changes costs two loads, not ten.
  const running = useRef<Promise<void> | null>(null);
  const following = useRef<Promise<void> | null>(null);
  const load = useCallback(
    (wanted?: string): Promise<void> => {
      if (wanted) chosen.current = wanted;
      if (running.current)
        return (following.current ??= running.current.then(() => {
          following.current = null;
          return load();
        }));
      running.current = (async () => {
        try {
          const next = await get<TripState>('state', trip, chosen.current ? { id: chosen.current } : {});
          setState(next);
          setError('');
          // Someone may have picked another comparison while this one was on its way.
          if (!following.current) chosen.current = next.comparison?.id ?? null;
          if (chosen.current)
            void window.trek.session?.set('comparison', chosen.current, { scope: 'trip' }).catch(() => {});
        } catch (failure) {
          setError((failure as Error).message);
        }
        running.current = null;
      })();
      return running.current;
    },
    [trip],
  );

  useEffect(() => {
    void (async () => {
      chosen.current =
        ((await window.trek.session?.get('comparison', { scope: 'trip' }).catch(() => null)) as string | null) ?? null;
      await load();
    })();
    // Our own changes, and the trip rows that decide whether a choice is still in the trip.
    let timer = 0;
    const stop = window.trek.onEvent((event) => {
      if (!/^plugin:|^(place|accommodation|reservation|member|trip):/.test(event)) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void load(), 250);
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
          onOpen={setOpen}
          archive={archive}
        />
      ) : (
        <div className="page trek-scroll">
          {title}
          <div className="trek-card panel">
            <Start onPick={state.can_edit ? (type) => setOpen({ kind: 'new', type }) : undefined} />
          </div>
          <Notices />
        </div>
      )}
      <Presence>{dialog()}</Presence>
    </>
  );

  function dialog() {
    if (!open || !state) return null;
    const base = { trip, onClose: close, onSaved: load };
    if (open.kind === 'shortcuts') return <Shortcuts phone={phone} canEdit={state.can_edit} onClose={close} />;
    if (open.kind === 'new') return <ComparisonDialog key="new" {...base} state={state} type={open.type} />;
    if (!comparison) return null;
    if (open.kind === 'settings')
      return <ComparisonDialog key="settings" {...base} state={state} comparison={comparison} at={open.at} onDeleted={load} />;
    if (open.kind === 'select')
      return <SelectDialog {...base} comparison={comparison} candidate={open.candidate} members={state.members} />;
    const { candidate } = open;
    const filed = comparison.candidates.find(({ id }) => id === candidate?.id)?.archived_at;
    return (
      <CandidateForm
        key={candidate?.id ?? 'new'}
        {...base}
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
  comparison: stored,
  rates,
  title,
  error,
  load,
  onOpen,
  archive,
}: {
  trip: string;
  phone: boolean;
  state: TripState;
  comparison: Comparison;
  rates: Rates;
  title: ReactNode;
  error: string;
  load: (id?: string) => Promise<void>;
  onOpen: (open: Open) => void;
  archive: RefObject<(id: string) => void>;
}) {
  const { members, me, can_edit: canEdit } = state;
  // The order is settled when a comparison is opened or on request, so nothing moves under a hand that just scored.
  const [order, setOrder] = useState<{ of: string; ids: string[] } | null>(null);
  const best = useMemo(() => ranked(stored.candidates, members).map(({ id }) => id), [stored, members]);
  if (order?.of !== stored.id) setOrder({ of: stored.id, ids: best });
  const [wanted, setWanted] = useState<{ of: string; basis: Basis } | null>(null);
  const basis = wanted?.of === stored.id ? wanted.basis : null;
  const board = useBoard({ trip, comparison: stored, order: order?.ids ?? best, members, me, canEdit, load });
  const { comparison, active } = board;
  archive.current = (id) => void board.archive([id]);
  const settled = active.map(({ id }) => id).join() === best.filter((id) => active.some((one) => one.id === id)).join();
  const late = waiting(comparison.candidates, members).map(({ name }) => name);

  const props = useMemo<BoardProps>(
    () => ({
      trip,
      comparison,
      members,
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
    [comparison, members, me, canEdit, rates.base, rates.rates, basis, stored.id, trip, load, onOpen],
  );
  const prices = <BasisSwitch comparison={comparison} basis={basis} onBasis={props.onBasis} />;
  const add = canEdit && (
    <button
      type="button"
      className="trek-btn trek-btn--primary"
      onClick={() => onOpen({ kind: 'candidate', candidate: null })}
    >
      <Icon name="plus" />
      {t('添加候选', phone ? 'Add' : 'Add candidate')}
    </button>
  );
  const intro = (
    <>
      {title}
      <section className="trek-card toolbar" aria-label={stored.title}>
        <div className="tabs">
          {state.comparisons.length > 1 ? (
            <Segmented
              label={t('切换对比', 'Comparisons')}
              options={state.comparisons.map(({ id, title, type }) => [
                id,
                title,
                <TypeIcon type={bookingType(type)} />,
              ])}
              value={stored.id}
              onChange={(id) => void load(id)}
            />
          ) : (
            <h2>
              <TypeIcon type={bookingType(stored.type)} />
              {stored.title}
            </h2>
          )}
          {canEdit && (
            <Menu
              label={t('新建对比', 'New comparison')}
              icon="plus"
              items={BOOKING_TYPES.map((type) => ({
                label: said(type.name),
                icon: <TypeIcon type={type} />,
                run: () => onOpen({ kind: 'new', type }),
              }))}
            />
          )}
        </div>
        <div className="toolfacts sub">
          {stored.date_from && (
            <span>{stored.date_to ? dateRange(stored.date_from, stored.date_to) : date(stored.date_from)}</span>
          )}
          {stored.guests && <span>{guestsText(stored.guests)}</span>}
          <span className="people">
            {members.map((member) => (
              <Avatar key={member.id} member={member} members={members} />
            ))}
          </span>
          {active.length > 0 && (
            <span>
              {late.length
                ? t(`${late.join('、')} 尚未完成打分`, `Still scoring: ${late.join(', ')}`)
                : t('所有成员均已打分', 'Everyone has scored')}
            </span>
          )}
          {!phone && prices}
          {!settled && (
            <button type="button" className="link sort" onClick={() => setOrder({ of: stored.id, ids: best })}>
              {t('按最新分数排序', 'Sort by latest scores')}
            </button>
          )}
        </div>
        <div className="actions">
          {phone && prices}
          <button
            type="button"
            className="round"
            aria-label={phone ? t('操作说明', 'Gestures') : t('快捷键与操作', 'Shortcuts and gestures')}
            {...(phone ? tip(t('操作说明', 'Gestures')) : tip(t('快捷键与操作', 'Shortcuts and gestures'), '?'))}
            onClick={() => onOpen({ kind: 'shortcuts' })}
          >
            <Icon name="help" />
          </button>
          {canEdit && <SettingsButton onClick={() => props.onSettings()} />}
          {add}
        </div>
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
      {comparison.candidates.length ? (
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
              ? t('粘贴链接或手动填写，添加两个以上即可对比。', 'Paste a link or fill it in. Two or more can be compared.')
              : t('添加候选后，你可以在这里查看并打分。', 'Once there are some, you can view and score them here.')}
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
      onHelp={() => onOpen({ kind: 'shortcuts' })}
    />
  );
}

function Root() {
  const [context, setContext] = useState<Context | null>(null);
  useEffect(
    () =>
      window.trek.onContext((next) => {
        setLocale(next.locale);
        document.documentElement.lang = next.locale || 'en';
        setContext(next);
      }),
    [],
  );
  if (!context?.tripId) return null;
  const phone = context.viewport?.formFactor === 'phone';
  return (
    <Phone.Provider value={phone}>
      <App key={context.tripId} trip={context.tripId} phone={phone} />
      <Tips />
    </Phone.Provider>
  );
}

createRoot(document.getElementById('root')!).render(<Root />);
