import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Dots, Icon, tip } from './ui';
import { pictureName } from './booking-type';
import { usePicture } from './pictures';
import { t } from './i18n';
import type { Candidate, Picture } from './api';

// What a card shows instead of its cover: one of its pictures, or, as '', none that has the label asked for.
export type Look = string | undefined;
export const placeIn = ({ pictures }: Candidate, look: Look) => Math.max(0, pictures.findIndex(({ id }) => id === look));

// The large one lies over the small one, so there is always something to see.
function Shown({ trip, picture, sharp, wait }: { trip: string; picture: Picture; sharp: boolean; wait: number }) {
  const small = usePicture(trip, picture.id);
  const large = usePicture(trip, sharp ? picture.id : undefined, 'full', wait);
  const name = picture.label ? pictureName(picture.label) : '';
  return (
    <>
      {small && <img src={small} alt={name} draggable={false} />}
      {large && <img src={large} alt="" draggable={false} />}
    </>
  );
}

// Small, beside a name or in a pile.
export function Cover({ trip, candidate, style }: { trip: string; candidate: Candidate; style?: CSSProperties }) {
  const data = usePicture(trip, candidate.pictures[0]?.id);
  return <i style={style}>{data && <img src={data} alt="" draggable={false} />}</i>;
}

// What a picture shows, in its lower corner wherever it is large enough to read.
export const Tag = ({ label }: { label?: string | null }) => label && <span className="tag">{pictureName(label)}</span>;

// The picture of a card. Where it can be turned, the ones beside it wait on either side.
export function Photo({
  trip,
  candidate,
  look,
  turns,
  sharp,
  lacks,
  children,
}: {
  trip: string;
  candidate: Candidate;
  look: Look;
  turns: boolean;
  sharp: boolean;
  lacks?: string;
  children?: ReactNode;
}) {
  const { pictures } = candidate;
  const at = turns ? placeIn(candidate, look) : 0;
  if (!pictures.length || (turns && look === ''))
    return (
      <div className="photo">
        <span>
          {pictures.length && lacks
            ? t(`没有“${pictureName(lacks)}”图片`, `No “${pictureName(lacks)}” picture`)
            : t('未添加图片', 'No picture')}
        </span>
      </div>
    );
  return (
    <div className="photo">
      <div className="strip" style={{ '--at': at } as CSSProperties}>
        {pictures.map(
          (picture, index) =>
            Math.abs(index - at) <= (turns ? 1 : 0) && (
              <i key={picture.id} style={{ '--n': index } as CSSProperties}>
                <Shown trip={trip} picture={picture} sharp={sharp && index === at} wait={250} />
              </i>
            ),
        )}
      </div>
      {children}
    </div>
  );
}

// The key that leads this way, as the interface is written.
export const arrowOf = (by: number) => (by < 0 === (document.documentElement.dir !== 'rtl') ? 'ArrowLeft' : 'ArrowRight');

// Lies over the picture: what it shows, a dot for each, and on a computer an arrow on either side.
export function PictureBar({
  candidate,
  look,
  keyed,
  onLook,
}: {
  candidate: Candidate;
  look: Look;
  // Whether the arrow keys turn this one.
  keyed: boolean;
  onLook: (id: string) => void;
}) {
  const { pictures, name } = candidate;
  if (!pictures.length || look === '') return null;
  const at = placeIn(candidate, look);
  const { label } = pictures[at];
  const keyOf = (by: number) => (keyed ? `Shift+${arrowOf(by)}` : undefined);
  const turn = (by: number, text: string, icon: 'back' | 'next') =>
    pictures[at + by] && (
      <button
        type="button"
        className={`round turn ${icon}`}
        aria-label={`${text}${t('：', ': ')}${name}`}
        {...tip(text, keyOf(by))}
        onClick={() => onLook(pictures[at + by].id)}
      >
        <Icon name={icon} />
      </button>
    );
  return (
    <div className="picturebar" style={{ '--n': pictures.length } as CSSProperties}>
      <Tag label={label} />
      {pictures.length > 1 && (
        <>
          {turn(-1, t('上一张图片', 'Previous picture'), 'back')}
          {turn(1, t('下一张图片', 'Next picture'), 'next')}
          <div className="spots">
            {pictures.map((picture, index) => (
              <button
                key={picture.id}
                type="button"
                tabIndex={-1}
                aria-label={t(`第 ${index + 1} 张图片`, `Picture ${index + 1}`)}
                {...(picture.label && tip(pictureName(picture.label)))}
                aria-pressed={index === at}
                onClick={() => onLook(picture.id)}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// The whole picture, as large as the window allows. A finger moves on by scrolling.
export function Viewer({
  trip,
  candidate,
  first,
  onClose,
}: {
  trip: string;
  candidate: Candidate;
  first: Look;
  onClose: (look: string) => void;
}) {
  const { pictures, name } = candidate;
  const ref = useRef<HTMLDialogElement>(null);
  const slides = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(() => placeIn(candidate, first));
  const now = Math.min(at, pictures.length - 1);
  const picture = pictures[now];
  const go = (to: number, behavior: ScrollBehavior = 'smooth') => {
    if (!pictures[to]) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    slides.current!.children[to].scrollIntoView?.({ behavior: calm ? 'instant' : behavior, block: 'nearest', inline: 'start' });
    setAt(to);
  };
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    go(at, 'instant');
    dialog.querySelector<HTMLElement>('.shut')!.focus();
    return () => dialog.close();
  }, []);
  // Someone else may delete the last one while it is looked at.
  useEffect(() => {
    if (!picture) onClose('');
  }, [picture]);
  const close = () => onClose(picture?.id ?? '');
  const turn = (by: number, text: string, icon: 'back' | 'next') => (
    <button type="button" className={`round turn ${icon}`} aria-label={text} {...tip(text, arrowOf(by))} disabled={!pictures[now + by]} onClick={() => go(now + by)}>
      <Icon name={icon} />
    </button>
  );
  return (
    <dialog
      ref={ref}
      className="viewer"
      aria-label={t(`${name} 的图片`, `Pictures of ${name}`)}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => !(event.target as Element).closest('img, button') && close()}
      onKeyDown={(event) => {
        const forward = document.documentElement.dir === 'rtl' ? -1 : 1;
        const to = { ArrowLeft: now - forward, ArrowRight: now + forward, Home: 0, End: pictures.length - 1 }[event.key];
        if (to === undefined) return;
        event.preventDefault();
        go(to);
      }}
    >
      <div
        className="slides"
        ref={slides}
        onScroll={({ currentTarget: { scrollLeft, clientWidth } }) => {
          // Only where it comes to rest counts, not what it passes on the way there.
          const place = Math.abs(scrollLeft) / clientWidth;
          if (Math.abs(place - Math.round(place)) < 0.02) setAt(Math.round(place));
        }}
      >
        {pictures.map((one, index) => (
          <div key={one.id} style={{ '--w': one.width, '--h': one.height } as CSSProperties}>
            {Math.abs(index - now) <= 1 && (
              <span>
                <Shown trip={trip} picture={one} sharp wait={index === now ? 0 : 400} />
              </span>
            )}
          </div>
        ))}
      </div>
      <button type="button" className="round shut" aria-label={t('关闭', 'Close')} {...tip(t('关闭', 'Close'), 'Escape')} onClick={close}>
        <Icon name="close" />
      </button>
      {pictures.length > 1 && (
        <>
          {turn(-1, t('上一张图片', 'Previous picture'), 'back')}
          {turn(1, t('下一张图片', 'Next picture'), 'next')}
        </>
      )}
      <p role="status">
        <Tag label={picture?.label} />
        <Dots text={[name, pictures.length > 1 && `${now + 1} / ${pictures.length}`].filter(Boolean).join(' · ')} />
      </p>
    </dialog>
  );
}
