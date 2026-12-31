import { useMemo, useRef } from 'react';
import { Calendar, Dates, Fields, Icon, Listed, Menu, Opened, Sheet, Tick, tip, today, useOpened, type Option } from './ui';
import { datesOf, filterText, findable, isOn, NO_FILTER, recent, search, typesOf } from './comparisons';
import type { Filter, Found } from './comparisons';
import { Strip } from './strip';
import { said, TypeIcon } from './booking-type';
import { BOOKING_TYPES, bookingType, type BookingType } from '../shared/booking-types.cjs';
import { memberName } from './derive';
import { clauses, notedOn, t, tFor } from './i18n';
import type { Member, TripState } from './api';
import type { ShelfState } from './use-shelf';

// Which days and types to show. It holds at once.
function Sift({ shelf, trip, phone }: { shelf: ShelfState; trip: TripState['trip']; phone: boolean }) {
  const { filter, narrow, fits } = shelf;
  const { from, to, undated } = filter;
  const all = shelf.half;
  const types = typesOf(all, filter);
  // The first day may take the last one along within one press.
  const now = useRef(filter);
  now.current = filter;
  const change = (part: Partial<Filter>) => narrow((now.current = { ...now.current, ...part }));
  // One day, and with a second one all that lie between.
  const pick = (day: string) => {
    if (!from || from !== to || day === from) change({ from: day, to: day });
    else change(day > from ? { to: day } : { from: day });
  };
  return (
    <div className="sift">
      {types.length > 1 && (
        <Fields label={t('类型', 'Type')}>
          {types.map((type) => (
            <Tick
              key={type.id}
              icon={<TypeIcon type={type} />}
              label={said(type.name, 'type')}
              checked={filter.types.includes(type.id)}
              onChange={(on) => change({ types: on ? [...filter.types, type.id] : filter.types.filter((id) => id !== type.id) })}
            />
          ))}
        </Fields>
      )}
      <Fields label={t('日期', 'Date')}>
        {phone ? (
          <Dates
            near={trip.start ?? undefined}
            ends={[
              { label: t('从', 'From'), value: from, onChange: (day) => change({ from: day }) },
              { label: t('到', 'To'), value: to, onChange: (day) => change({ to: day }) },
            ]}
          />
        ) : (
          <Calendar
            value={from}
            span={[from, to]}
            near={trip.start ?? all.find(({ date_from: day }) => day)?.date_from ?? today()}
            onPick={pick}
            onClear={() => change({ from: '', to: '' })}
          />
        )}
        {(undated || all.some((one) => !datesOf(one))) && (
          <Tick label={t('没有日期的对比', 'Comparisons without a date')} checked={undated} onChange={(on) => change({ undated: on })} />
        )}
      </Fields>
      <div className="under">
        <span className="sub" role="status">
          {isOn(filter) && t('符合的对比：{n} 个', '{n, plural, one {# comparison} other {# comparisons}} found', { n: fits.length })}
        </span>
        <button type="button" className="link" disabled={!isOn(filter)} onClick={() => narrow(NO_FILTER)}>
          {t('取消筛选', 'Clear filter')}
        </button>
      </div>
    </div>
  );
}

function FilterButton({ shelf, trip, phone }: { shelf: ShelfState; trip: TripState['trip']; phone: boolean }) {
  const { from, toggle, ...opened } = useOpened<HTMLButtonElement>();
  const on = isOn(shelf.filter);
  const label = on ? t('筛选：{filter}', 'Filter: {filter}', { filter: filterText(shelf.filter) }) : t('筛选对比', 'Filter comparisons');
  return (
    <>
      <button
        type="button"
        ref={from}
        className="round"
        data-on={on || undefined}
        aria-label={label}
        {...tip(label)}
        aria-haspopup="dialog"
        aria-expanded={opened.open}
        onClick={toggle}
      >
        <Icon name="filter" />
      </button>
      <Opened {...opened} from={from} title={t('筛选对比', 'Filter comparisons')}>
        <Sift {...{ shelf, trip, phone }} />
      </Opened>
    </>
  );
}

type Seeks = { shelf: ShelfState; onFind: () => void };
// How to find comparisons and narrow them down.
export function Finds({ shelf, trip, phone, onFind }: Seeks & { trip: TripState['trip']; phone: boolean }) {
  const find = t('搜索对比', 'Search comparisons');
  return (
    <>
      <button type="button" className={phone ? 'seek' : 'round'} aria-label={find} {...(!phone && tip(find, '/'))} onClick={onFind}>
        <Icon name="search" />
        {phone && tFor('comparisons', '搜索对比', 'Search')}
      </button>
      <FilterButton {...{ shelf, trip, phone }} />
      {isOn(shelf.filter) && (
        <button type="button" className="tool" aria-label={t('取消筛选', 'Clear filter')} onClick={() => shelf.narrow(NO_FILTER)}>
          <Icon name="close" />
          {tFor('filter', '取消筛选', 'Clear')}
        </button>
      )}
    </>
  );
}

export const NewMenu = ({ onNew }: { onNew: (type: BookingType) => void }) => (
  <Menu
    label={t('新建对比', 'New comparison')}
    icon="plus"
    items={BOOKING_TYPES.map((type) => ({ label: said(type.name, 'type'), icon: <TypeIcon type={type} />, run: () => onNew(type) }))}
  />
);

// Why there is none to see.
export function nothing({ part, half }: ShelfState) {
  if (half.length) return t('没有符合筛选的对比', 'No comparison matches the filter');
  return part === 'filed' ? t('还没有归档的对比', 'No archived comparisons') : t('所有对比都已归档', 'All comparisons are archived');
}

// The comparisons to switch to, and how to find, narrow down and add some. It is the same whether one is open or not.
export function Shelf({ shelf, state, onFind, onNew }: Seeks & { state: TripState; onNew: (type: BookingType) => void }) {
  const { lost, shown, at, open, part, turn } = shelf;
  const archive = t('已归档的对比', 'Archived comparisons');
  const away = part === 'filed';
  return (
    <div className="tabs">
      {away && (
        <b className="half">
          <Icon name="shelve" />
          {t('已归档', 'Archived')}
        </b>
      )}
      <Strip
        key={part}
        label={away ? archive : tFor('switch', '切换对比', 'Comparisons')}
        list={shown}
        at={lost ? null : at}
        empty={nothing(shelf)}
        onPick={(id) => void open(id)}
      />
      <div className="finds">
        <Finds {...{ shelf, onFind }} trip={state.trip} phone={false} />
        {state.can_edit && <NewMenu onNew={onNew} />}
        <button
          type="button"
          className="round"
          data-on={away || undefined}
          aria-pressed={away}
          aria-label={archive}
          {...tip(archive)}
          onClick={() => void turn()}
        >
          <Icon name="shelve" />
        </button>
      </div>
    </div>
  );
}

// On a phone, the open one and how many there are. All of them are behind it.
export function DeckButton({ shelf, state, onOpen }: { shelf: ShelfState; state: TripState; onOpen: () => void }) {
  const { lost, shown, filter, part } = shelf;
  const one = lost ? null : state.comparison;
  const narrowed = isOn(filter);
  const name = one?.title ?? nothing(shelf);
  const count =
    part === 'filed'
      ? t('{n} 个已归档的对比', '{n, plural, one {# archived comparison} other {# archived comparisons}}', { n: shown.length })
      : t('{n} 个对比', '{n, plural, one {# comparison} other {# comparisons}}', { n: shown.length });
  const sifted = narrowed && t('筛选：{filter}', 'Filter: {filter}', { filter: filterText(filter) });
  const label = clauses([name, count, sifted]);
  return (
    <button type="button" className="deck-button" aria-haspopup="dialog" aria-label={label} onClick={onOpen}>
      {one && <TypeIcon type={bookingType(one.type)} />}
      <span className="grow">{name}</span>
      <b data-on={narrowed || undefined}>{shown.length}</b>
    </button>
  );
}

const optionOf = ({ id, title, type, hit, who, filed_at: gone, ...dates }: Found, head: string): Option => ({
  id,
  text: title,
  icon: <TypeIcon type={bookingType(type)} />,
  also: datesOf(dates) ?? undefined,
  under: [hit && t('候选：{name}', 'Candidate: {name}', { name: hit }), who && t('出行人：{who}', 'Travelers: {who}', { who })]
    .filter(Boolean)
    .join(' · '),
  head: gone ? t('已归档', 'Archived') : head,
});
// Goes through all comparisons, whatever the filter hides.
type SpotProps = { shelf: ShelfState; members: Member[]; onPick: (id: string) => void; onClose: () => void };
export function Spot({ shelf, members, onPick, onClose }: SpotProps) {
  const { all, opened, at } = shelf;
  const found = useMemo(() => findable(all, members), [all, members]);
  const label = t('搜索对比', 'Search comparisons');
  return (
    <Sheet title={label} className="spot" onClose={onClose}>
      <Listed
        search
        label={label}
        hint={
          members.length > 1
            ? t('搜索对比、候选、出行人、类型或日期', 'Comparison, candidate, traveler, type or date')
            : t('搜索对比、候选、类型或日期', 'Comparison, candidate, type or date')
        }
        options={recent(found, opened, at ?? undefined).map((one) => optionOf(one, t('最近', 'Recent')))}
        find={(typed) => search(found, typed).map((one) => optionOf(one, t('对比', 'Comparisons')))}
        onPick={(id) => {
          onClose();
          onPick(id);
        }}
      />
    </Sheet>
  );
}

// Says that the open comparison is archived, by whom and since when.
export function FiledNote({ state, shelf, onRestore }: { state: TripState; shelf: ShelfState; onRestore: () => void }) {
  const { id, filed_at: at, filed_by: by } = state.comparison!;
  if (!at || id === shelf.leaving) return null;
  const who = memberName(state.members, by);
  return (
    <p className="taken" role="status">
      <span className="grow">
        {t('这个对比已归档（{who}，{date}）', 'This comparison is archived ({who}, {date})', { who, date: notedOn(at) })}
      </span>
      {state.can_edit && (
        <button type="button" className="tool file" onClick={onRestore}>
          <Icon name="restore" />
          {t('恢复对比', 'Restore comparison')}
        </button>
      )}
    </p>
  );
}
