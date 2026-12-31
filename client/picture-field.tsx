import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { composing, Icon, Menu, notify, Section, Select, Suggest } from './ui';
import { keptPicture, pictureName } from './booking-type';
import { useSorting } from './sorting';
import { prepare, type Prepared } from './image';
import { upload, usePicture, type Upload } from './pictures';
import { post, Refusal, type Candidate, type Comparison } from './api';
import { bookingType } from '../shared/booking-types.cjs';
import { PICTURE } from '../shared/values.cjs';
import { t, tFor } from './i18n';

type Tile = {
  key: string;
  // Once the server has all of it.
  id?: string;
  label: string;
  file?: Prepared;
  begun?: Upload;
  state: 'reading' | 'waiting' | 'sending' | 'failed' | 'stored';
  share: number;
  // Came with the page of the link, so the page of another link replaces it.
  read?: boolean;
};
type Stored = { id: string; label: string };

let made = 0;

// The pictures of the form. Nothing is sent before the form is saved, and what fails then can be tried again by itself.
export function usePictures(trip: string, candidate: Candidate | null) {
  const stored = useRef<Stored[]>((candidate?.pictures ?? []).map(({ id, label }) => ({ id, label: label ?? '' })));
  const [tiles, show] = useState<Tile[]>(() =>
    stored.current.map((one) => ({ ...one, key: one.id, state: 'stored', share: 1 })),
  );
  // What runs on while the form renders reads them here.
  const latest = useRef(tiles);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => void (open.current = false);
  }, []);
  const change = (next: (old: Tile[]) => Tile[]) => show((latest.current = next(latest.current)));
  const patch = (key: string, more: Partial<Tile>) =>
    change((old) => old.map((tile) => (tile.key === key ? { ...tile, ...more } : tile)));
  const remove = (key: string) => change((old) => old.filter((tile) => tile.key !== key));

  async function add(blobs: Blob[], read = false) {
    const room = PICTURE.candidate - latest.current.length;
    if (blobs.length > room)
      notify('error', t('每个候选最多 {max} 张图片。', 'A candidate can have up to {max} pictures.', { max: PICTURE.candidate }));
    const fresh = blobs.slice(0, Math.max(0, room)).map((blob) => ({ blob, key: `new-${(made += 1)}` }));
    change((old) => [...old, ...fresh.map(({ key }): Tile => ({ key, label: '', state: 'reading', share: 0, read }))]);
    let unusable = 0;
    // One at a time: a dozen photos of a phone opened together could take all of its memory.
    for (const { blob, key } of fresh)
      try {
        patch(key, { file: await prepare(blob), state: 'waiting' });
      } catch {
        remove(key);
        unusable += 1;
      }
    if (unusable && !read)
      notify(
        'error',
        t(
          '{n} 张图片无法打开，已跳过。',
          '{n, plural, one {# picture could not be opened and was left out.} other {# pictures could not be opened and were left out.}}',
          { n: unusable },
        ),
      );
  }

  async function send(candidateId: string, only?: string) {
    const gone = stored.current.filter(({ id }) => !latest.current.some((tile) => tile.id === id)).map(({ id }) => id);
    if (gone.length) {
      await post('save-pictures', trip, { candidate_id: candidateId, removed: gone });
      stored.current = stored.current.filter(({ id }) => !gone.includes(id));
    }
    const refused = new Set<string>();
    for (const { key, file } of latest.current) {
      const tile = latest.current.find((one) => one.key === key);
      if (!open.current || !file || !tile || tile.id || (only && only !== key)) continue;
      patch(key, { state: 'sending', share: 0 });
      try {
        const id = await upload(trip, candidateId, file, tile.label, tile.begun, (begun, share) => {
          if (!open.current) throw new Error('The form was closed.');
          patch(key, { begun, share });
        });
        stored.current.push({ id, label: tile.label });
        patch(key, { id, state: 'stored', share: 1 });
      } catch (error) {
        // An upload that is no longer there starts over.
        patch(key, { state: 'failed', ...((error as Refusal).code === 'gone' && { begun: undefined }) });
        refused.add((error as Error).message);
      }
    }
    if (!open.current) return false;
    const arrived = latest.current.filter(({ id }) => id) as (Tile & Stored)[];
    const labels = arrived.filter(({ id, label }) => stored.current.find((one) => one.id === id)?.label !== label);
    if (labels.length || arrived.map(({ id }) => id).join() !== stored.current.map(({ id }) => id).join()) {
      await post('save-pictures', trip, {
        candidate_id: candidateId,
        order: arrived.map(({ id }) => id),
        labels: Object.fromEntries(labels.map(({ id, label }) => [id, label])),
      });
      stored.current = arrived.map(({ id, label }) => ({ id, label }));
    }
    for (const message of refused) notify('error', message);
    return !refused.size;
  }

  return {
    tiles,
    add,
    remove,
    send,
    label: (key: string, label: string) => patch(key, { label }),
    move: (key: string, to: number) =>
      change((old) => {
        const rest = old.filter((tile) => tile.key !== key);
        return [...rest.slice(0, to), old.find((tile) => tile.key === key)!, ...rest.slice(to)];
      }),
    dropRead: () => change((old) => old.filter(({ read, id }) => !read || id)),
    // Whether a person has put any here.
    chosen: () => latest.current.some(({ read }) => !read),
    reading: tiles.some(({ state }) => state === 'reading'),
    // Whether they differ from what the server has.
    changed: JSON.stringify(tiles.map(({ id, label }) => ({ id, label }))) !== JSON.stringify(stored.current),
  };
}
type Pictures = ReturnType<typeof usePictures>;

export const imagesIn = (list: DataTransfer | null) =>
  [...(list?.files ?? [])].filter(({ type }) => type.startsWith('image/'));

function Thumb({ trip, tile }: { trip: string; tile: Tile }) {
  const loaded = usePicture(trip, tile.file ? undefined : tile.id);
  const src = tile.file?.thumb ?? loaded;
  return src ? <img src={src} alt={tile.label && pictureName(tile.label)} draggable={false} /> : null;
}

const OWN = '\n';
// A list where the type has labels of its own; otherwise whatever is typed, with the ones already in use to take again.
function Labels({
  value,
  names,
  listed,
  onChange,
}: {
  value: string;
  names: string[];
  listed: boolean;
  onChange: (label: string) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  // Chosen from the list, and not yet left again.
  const [own, setOwn] = useState(false);
  const label = t('图片标记', 'What it shows');
  if (listed && !own)
    return (
      <Select
        label={label}
        value={value}
        onChange={(next) => (next === OWN ? setOwn(true) : onChange(next))}
        options={[
          ['', t('未标记', 'No label')],
          ...names.map((name): [string, string] => [name, pictureName(name)]),
          [OWN, t('自定义…', 'Custom…')],
        ]}
      />
    );
  const done = () => {
    setTyped(null);
    setOwn(false);
  };
  return (
    <Suggest
      autoFocus={own}
      aria-label={label}
      placeholder={tFor('empty field', '标记图片内容', 'What it shows')}
      maxLength={PICTURE.label}
      options={listed ? [] : names.map(pictureName)}
      value={typed ?? (own ? '' : value && pictureName(value))}
      onChange={(text) => {
        setTyped(text);
        onChange(keptPicture(text));
      }}
      onBlur={done}
      onKeyDown={(event) => {
        if (composing(event) || event.key !== 'Enter' || event.metaKey || event.ctrlKey) return;
        event.preventDefault();
        done();
      }}
    />
  );
}

export function PictureField({
  trip,
  comparison,
  pictures,
  onRetry,
  busy,
}: {
  trip: string;
  comparison: Comparison;
  pictures: Pictures;
  onRetry: (key: string) => void;
  busy: boolean;
}) {
  const { tiles, move, remove, label } = pictures;
  const { held, list } = useSorting(tiles.map(({ key }) => key), move, 'img');
  const file = useRef<HTMLInputElement>(null);
  const usual = bookingType(comparison.type).pictures.map(([, english]) => english);
  const listed = usual.length > 0;
  const used = comparison.candidates.flatMap((candidate) => candidate.pictures.flatMap((one) => one.label ?? []));
  // A list has to hold what is chosen in it; where the label is typed, it is not one of those to take.
  const namesFor = (own: Tile) => [
    ...new Set([...usual, ...used, ...tiles.filter((tile) => listed || tile !== own).flatMap((tile) => tile.label || [])]),
  ];
  return (
    <Section icon="picture" title={t('图片', 'Pictures')} part="pictures">
      <ul className="tiles" {...list}>
        {tiles.map((tile, index) => {
          const { key, state, share } = tile;
          const name = t('第 {n} 张图片', 'Picture {n}', { n: index + 1 });
          const at = held?.key === key ? held : null;
          return (
            <li
              key={key}
              className="tile"
              data-key={key}
              data-part={tile.id}
              data-held={at ? '' : undefined}
              data-state={state}
              aria-label={name}
              style={at ? { translate: `${at.x}px ${at.y}px` } : undefined}
            >
              <div className="shot">
                <Thumb trip={trip} tile={tile} />
                {index === 0 && <span className="chip">{t('封面', 'Cover')}</span>}
                {!busy && state !== 'reading' && (
                  <Menu
                    label={t('第 {n} 张图片的更多操作', 'More for picture {n}', { n: index + 1 })}
                    icon="more"
                    items={[
                      ...(index ? [{ label: t('设为封面', 'Use as cover'), icon: 'picture' as const, run: () => move(key, 0) }] : []),
                      ...(index
                        ? [{ label: tFor('picture menu', '前移', 'Move earlier'), icon: 'back' as const, run: () => move(key, index - 1) }]
                        : []),
                      ...(index < tiles.length - 1
                        ? [{ label: tFor('picture menu', '后移', 'Move later'), icon: 'next' as const, run: () => move(key, index + 1) }]
                        : []),
                      { label: t('删除', 'Delete'), icon: 'delete', run: () => remove(key), tone: 'danger' },
                    ]}
                  />
                )}
                {state === 'reading' && <span className="sub">{t('正在处理…', 'Preparing…')}</span>}
                {state === 'sending' && (
                  <progress max={1} value={share} aria-label={t('上传进度', 'Upload progress')} style={{ '--share': share } as CSSProperties} />
                )}
                {state === 'failed' && (
                  <button type="button" className="again" disabled={busy} onClick={() => onRetry(key)}>
                    {t('上传失败，重试', 'Upload failed. Try again')}
                  </button>
                )}
              </div>
              <Labels value={tile.label} names={namesFor(tile)} listed={listed} onChange={(text) => label(key, text)} />
            </li>
          );
        })}
        {tiles.length < PICTURE.candidate && !busy && (
          <li className="more">
            <button type="button" onClick={() => file.current!.click()}>
              <Icon name="plus" />
              <span>{t('添加图片', 'Add pictures')}</span>
              {!tiles.length && (
                <span className="sub">{t('可多选、拖入或粘贴', 'Choose, drop or paste several')}</span>
              )}
            </button>
          </li>
        )}
      </ul>
      {tiles.length > 1 && (
        <p className="sub">
          {t('按住图片拖动可调整顺序，第一张是封面。', 'Hold and drag a picture to change the order. The first one is the cover.')}
        </p>
      )}
      <input
        ref={file}
        type="file"
        accept="image/*"
        multiple
        hidden
        aria-label={t('图片文件', 'Picture files')}
        onChange={(event) => {
          void pictures.add([...(event.target.files ?? [])]);
          event.target.value = '';
        }}
      />
    </Section>
  );
}
