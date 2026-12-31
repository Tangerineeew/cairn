import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { composing, Icon, LEAVE_MS, Notices, Segmented } from './ui';
import { Flight } from './zoom';
import { calm } from './motion';
import { Finds, NewMenu, nothing } from './shelf';
import { TypeIcon } from './booking-type';
import { datesOf, isOn, NO_FILTER } from './comparisons';
import { bookingType, type BookingType } from '../shared/booking-types.cjs';
import { usePicture } from './pictures';
import { t } from './i18n';
import type { Listing, TripState } from './api';
import type { ShelfState } from './use-shelf';

// Its picture is only asked for once it is about to be seen.
type TileProps = { trip: string; one: Listing; current: boolean; onOpen: (card: HTMLElement) => void; onRestore?: () => void };
function Tile({ trip, one, current, onOpen, onRestore }: TileProps) {
  const card = useRef<HTMLLIElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const watch = new IntersectionObserver(
      (entries) => {
        if (!entries.some(({ isIntersecting: seen }) => seen)) return;
        setNear(true);
        watch.disconnect();
      },
      { root: card.current!.parentElement, rootMargin: '50% 0px' },
    );
    watch.observe(card.current!);
    return () => watch.disconnect();
  }, []);
  const cover = usePicture(trip, one.cover ?? undefined, 'thumb', near ? 0 : null);
  const type = bookingType(one.type);
  return (
    <li ref={card} data-id={one.id}>
      <button type="button" aria-current={current || undefined} onClick={() => onOpen(card.current!)}>
        <span className="cover">{cover ? <img src={cover} alt="" draggable={false} /> : !one.cover && <TypeIcon type={type} />}</span>
        <span className="card-text">
          <TypeIcon type={type} />
          <strong>{one.title}</strong>
          <span className="sub">{datesOf(one)}</span>
        </span>
      </button>
      {onRestore && (
        <button
          type="button"
          className="tool file"
          aria-label={t('恢复对比“{title}”', 'Restore comparison “{title}”', { title: one.title })}
          onClick={onRestore}
        >
          <Icon name="restore" />
          {t('恢复', 'Restore')}
        </button>
      )}
    </li>
  );
}

// All comparisons at once on a phone, as its browser shows the pages that are open: the open page shrinks into its card, and the one that
// is chosen grows out of its own. `open` is off while it leaves.
export function Deck({
  trip,
  shelf,
  state,
  open,
  onFind,
  onNew,
  onPick,
  onClose,
}: {
  trip: string;
  shelf: ShelfState;
  state: TripState;
  open: boolean;
  onFind: () => void;
  onNew: (type: BookingType) => void;
  // Opens it, and closes this once it is there.
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const { at, lost, shown, part, look } = shelf;
  const ref = useRef<HTMLDialogElement>(null);
  const flight = useRef<Flight | null>(null);
  // On screen, which it still is while it leaves.
  const [here, setHere] = useState(false);
  if (open && !here) setHere(true);
  const cardOf = (id: string | null) => ref.current!.querySelector<HTMLElement>(`li[data-id="${id}"]`);
  const page = () => document.querySelector<HTMLElement>('#root > :is(.board, .page)')!;
  const fly = (card: HTMLElement, from: 0 | 1) => (flight.current = new Flight(ref.current!, card, from));

  useLayoutEffect(() => {
    if (!here) return;
    const dialog = ref.current!;
    if (open) {
      // Sent back while it was leaving, it is still there, but the page below had the say.
      dialog.removeAttribute('open');
      dialog.showModal();
      const card = lost ? null : cardOf(at);
      if (!flight.current) card?.scrollIntoView?.({ block: 'center', behavior: 'instant' });
      if (!flight.current && card && !calm()) fly(card, 1).carry(page(), true);
      (card?.querySelector('button') ?? dialog).focus({ preventScroll: true });
      const down = flight.current;
      down?.go(0, () => {
        down.end();
        if (flight.current === down) flight.current = null;
      });
      return;
    }
    // The page has the say again at once, and the focus goes back to it.
    dialog.close();
    dialog.setAttribute('open', '');
    const gone = () => {
      flight.current?.end();
      flight.current = null;
      setHere(false);
    };
    const card = lost ? null : cardOf(at);
    if (!flight.current && card && !calm()) {
      card.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
      fly(card, 0);
    }
    if (flight.current) {
      flight.current.carry(page());
      return flight.current.go(1, gone);
    }
    const timer = window.setTimeout(gone, LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [open, here]);
  useEffect(() => () => flight.current?.end(), []);

  if (!here) return null;
  // The card grows while the comparison is on its way, and whatever was on its own way goes back down.
  function pick(id: string, card: HTMLElement) {
    if (!calm() && (id !== at || lost)) {
      const last = flight.current;
      last?.go(0, () => last.end());
      fly(card, 0).go(1, () => {});
    }
    onPick(id);
  }
  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      className={`deck${open ? '' : ' leaving'}`}
      data-fades={calm() || undefined}
      aria-label={t('所有对比', 'All comparisons')}
      onMouseDown={(event) => !open && event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || composing(event) || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="finds">
        <Finds {...{ shelf, onFind }} trip={state.trip} phone />
      </div>
      {shown.length ? (
        <ul>
          {shown.map((one) => (
            <Tile
              key={one.id}
              {...{ trip, one }}
              current={one.id === at}
              onOpen={(card) => pick(one.id, card)}
              onRestore={part === 'filed' && state.can_edit ? () => void shelf.restore(one.id) : undefined}
            />
          ))}
        </ul>
      ) : (
        <div className="start">
          <h2>{nothing(shelf)}</h2>
          {shelf.half.length > 0 && isOn(shelf.filter) && (
            <button type="button" className="trek-btn trek-btn--secondary" onClick={() => shelf.narrow(NO_FILTER)}>
              {t('取消筛选', 'Clear filter')}
            </button>
          )}
        </div>
      )}
      <div className="foot">
        {state.can_edit && <NewMenu onNew={onNew} />}
        <Segmented
          label={t('显示哪些对比', 'Which comparisons to show')}
          options={[
            ['shelved', t('进行中', 'Active'), <Icon name="overview" />],
            ['filed', t('已归档', 'Archived'), <Icon name="shelve" />],
          ]}
          value={part}
          onChange={look}
        />
        <button type="button" className="trek-btn trek-btn--primary" onClick={onClose}>
          {t('完成', 'Done')}
        </button>
      </div>
      <Notices />
    </dialog>
  );
}
