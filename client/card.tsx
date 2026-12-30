import { memo, useState, type CSSProperties, type ReactNode } from 'react';
import { composing, cut, Dots, Icon, Mend, Menu, pressed, tip } from './ui';
import { Photo, PictureBar, type Look } from './gallery';
import { plainValue, ShownValue, termsLabel } from './values';
import { Others, Scores, Standing } from './score';
import { halvesOf, judge, longest, tally, valueIn, type Reason } from './derive';
import { mapLinks } from './maps';
import { Site } from './source';
import { count, notedOn, t } from './i18n';
import { criterionName, CriterionIcon, timesLabel, timesText } from './booking-type';
import { bookingType } from '../shared/booking-types.cjs';
import { siteOf } from '../shared/platforms.cjs';
import { AUTO, isShared, settled } from '../shared/lines.cjs';
import type { BoardProps } from './context';
import { LENGTHS } from '../shared/values.cjs';
import type { Candidate, Criterion, Money } from './api';

// `open` is the one in front in the details, `stack` those behind it, `head` a long card in a comparison and `tile` a small one
// above its rows.
export type Shape = 'grid' | 'open' | 'stack' | 'head' | 'tile' | 'archived';
// Stable for the life of the board, so a card only renders again when something about it changed.
export type Act = {
  open: (id: string) => void;
  leave: (id: string) => void;
  pick: (id: string) => void;
  archive: (id: string) => void;
  restore: (id: string) => void;
  remove: (id: string) => void;
  explain: (id: string, reason: string) => void;
  move: (id: string, by: number) => void;
  // Shows this picture of it, or all of them in full.
  look: (id: string, picture: string) => void;
  zoom: (id: string) => void;
  register: (id: string, element: HTMLElement | null) => void;
};

const website = (url: string) => ({ label: t('原网页', 'Website'), run: () => window.trek.openExternal(url) });
const maps = (candidate: Candidate) => {
  const links = mapLinks(candidate);
  return [
    { label: t('Google 地图', 'Google Maps'), run: () => window.trek.openExternal(links.google) },
    { label: t('Apple 地图', 'Apple Maps'), run: () => window.trek.openExternal(links.apple) },
    { label: t('高德地图', 'Amap'), run: () => window.trek.openExternal(links.amap) },
  ];
};

export function ChooseButton({
  candidate,
  props,
  primary,
}: {
  candidate: Candidate;
  props: BoardProps;
  primary?: boolean;
}) {
  if (candidate.in_trip === 'done') return <span className="chip good">{t('已加入行程', 'In the trip')}</span>;
  if (!props.canEdit || candidate.archived_at) return null;
  return (
    <button
      type="button"
      className={`trek-btn choose ${primary ? 'trek-btn--primary' : 'trek-btn--secondary'}`}
      onClick={() => props.onSelect(candidate)}
    >
      {candidate.in_trip === 'partial' ? t('继续加入', 'Finish adding') : t('选定', 'Choose')}
    </button>
  );
}

// All that can be filled in about a candidate, in the order it is read. What it is filled with, or null, comes from `shown`.
function Details({ candidate, props, price }: Pick<Props, 'candidate' | 'props' | 'price'>) {
  const { comparison, rates, canEdit, onEdit, basis } = props;
  const type = bookingType(comparison.type);
  const times = timesText(candidate, type);
  // Of a criterion that reads as a word or two.
  const textOf = (criterion: Criterion) => {
    if (criterion.type === 'bool') return '';
    const short = ['number', 'text'].includes(criterion.type) && criterion.id in candidate.values;
    return short ? plainValue(criterion, candidate.values[criterion.id]) : null;
  };
  const facts: { part: string; line: string; label: string; icon: ReactNode; shown: ReactNode; text?: string | null }[] = [
    ...comparison.criteria.map((criterion) => ({
      part: criterion.id,
      line: criterion.line,
      text: criterion.line === AUTO ? textOf(criterion) : null,
      icon: <CriterionIcon criterion={criterion} />,
      // The amount stands above, below the name.
      label: criterion === price && criterion.id in candidate.values ? termsLabel() : criterionName(criterion),
      shown: valueIn(criterion, candidate) !== undefined && (
        <ShownValue
          criterion={criterion}
          value={valueIn(criterion, candidate)!}
          verdict={judge(criterion, comparison, rates).get(candidate.id)}
          base={rates.base}
          part={criterion === price ? 'terms' : undefined}
          stay={type.stay}
          view={basis}
          guests={comparison.guests}
        />
      ),
    })),
    { part: 'times', line: AUTO, icon: <Icon name="clock" />, label: timesLabel(), shown: times && <Dots text={times} /> },
    { part: 'address', line: AUTO, icon: <Icon name="map" />, label: t('地址', 'Address'), shown: candidate.address },
    { part: 'notes', line: AUTO, icon: <Icon name="note" />, label: t('备注', 'Notes'), shown: candidate.notes },
    {
      part: 'website',
      line: AUTO,
      icon: <Icon name="link" />,
      label: t('链接', 'Link'),
      shown: candidate.website && (
        <button type="button" className="link" onClick={website(candidate.website).run}>
          <Site name={t(...siteOf(candidate.website))} />
          <Icon name="open" />
        </button>
      ),
    },
  ];
  const blank = [
    ...facts.filter(({ shown }) => !shown),
    ...(candidate.lat === null ? [{ part: 'coordinates', icon: <Icon name="map" />, label: t('坐标', 'Coordinates') }] : []),
  ];
  // Of a line, as many as are filled in; one that is left alone there stands as any other.
  const filled = settled(facts.filter(({ shown }) => shown), ({ part }) => part);
  const halves = halvesOf(filled.map(({ text = null }) => text));
  const lists = filled.reduce<{ line: string; at: number; facts: typeof filled }[]>((all, fact, at) => {
    const line = isShared(fact.line) ? fact.line : AUTO;
    if (all.at(-1)?.line === line) all.at(-1)!.facts.push(fact);
    else all.push({ line, at, facts: [fact] });
    return all;
  }, []);
  const letters = { '--letters': longest(filled.map(({ label }) => label)) };
  // Names stand above where some facts share a line, so all of them do.
  const above = lists.some(({ line }) => line !== AUTO) ? ' above' : '';
  return (
    <div className="leaf">
      <div className="facts-side">
        <div className="summary">
          <Standing candidate={candidate} members={props.members} rest />
        </div>
        {lists.map(({ line, at: from, facts }) => (
          <dl
            key={facts[0].part}
            className={(line === AUTO ? 'rows' : 'rows beside') + above}
            style={{ ...letters, '--of': facts.length } as CSSProperties}
          >
            {facts.map(({ part, icon, label, shown }, index) => {
              const edit = canEdit ? () => onEdit(candidate, part) : undefined;
              return (
                <div key={part} className={edit && 'mends'} data-half={halves[from + index]} onClick={pressed(edit)}>
                  <dt>
                    {icon}
                    {label}
                  </dt>
                  <dd>{shown}</dd>
                  {edit && <Mend label={label} run={edit} />}
                </div>
              );
            })}
          </dl>
        ))}
        {canEdit && blank.length > 0 && (
          <div className="blanks" role="group" aria-label={t('未填写', 'Not filled in')}>
            {blank.map(({ part, icon, label }) => (
              <button
                type="button"
                key={part}
                className="unset"
                aria-label={t(`填写${label}`, `Fill in ${label}`)}
                onClick={() => onEdit(candidate, part)}
              >
                {icon}
                {label}
              </button>
            ))}
          </div>
        )}
        <div className="links">
          <Menu label={t('在地图中打开', 'Open in maps')} icon="map" text={t('地图', 'Map')} items={maps(candidate)} />
        </div>
      </div>
      <div className="score-side">
        <Scores candidate={candidate} props={props} />
        <Others candidate={candidate} props={props} />
        <ChooseButton candidate={candidate} props={props} primary />
      </div>
    </div>
  );
}

// Everything else for one of the compared candidates. The long cards have buttons of their own to edit it and to take it `out`.
export function MoreMenu({
  candidate,
  props,
  act,
  first,
  last,
  out,
}: Pick<Props, 'candidate' | 'props' | 'act' | 'first' | 'last'> & { out?: boolean }) {
  const { id, name, website: link } = candidate;
  return (
    <Menu
      label={t(`${name} 的更多操作`, `More for ${name}`)}
      icon="more"
      items={[
        { label: t('查看详情', 'View details'), run: () => act.open(id) },
        ...(first ? [] : [{ label: t('向前移动', 'Move earlier'), run: () => act.move(id, -1) }]),
        ...(last ? [] : [{ label: t('向后移动', 'Move later'), run: () => act.move(id, 1) }]),
        ...(out && props.canEdit ? [{ label: t('编辑', 'Edit'), run: () => props.onEdit(candidate) }] : []),
        ...(link ? [website(link)] : []),
        ...maps(candidate),
        ...(out ? [{ label: t('移出对比', 'Remove from comparison'), run: () => act.leave(id) }] : []),
        ...(props.canEdit
          ? [{ label: t('归档', 'Archive'), run: () => act.archive(id), icon: <Icon name="archive" />, tone: 'file' as const }]
          : []),
      ]}
    />
  );
}

// Someone else has archived what is being looked at.
export function Taken({
  candidate,
  props,
  act,
  leave,
  named,
}: Pick<Props, 'candidate' | 'props' | 'act'> & { leave?: string; named?: boolean }) {
  const who = archiver(candidate, props);
  const { id, name } = candidate;
  return (
    <p className="taken" role="status">
      <span className="grow">
        {named ? t(`${who}已归档“${name}”`, `${who} archived “${name}”`) : t(`${who}已归档`, `Archived by ${who}`)}
      </span>
      {props.canEdit && (
        <button type="button" className="tool file" onClick={() => act.restore(id)}>
          <Icon name="restore" />
          {t('恢复', 'Restore')}
        </button>
      )}
      <button type="button" className="tool quiet" onClick={() => act.leave(id)}>
        {leave ?? t('移出对比', 'Remove')}
      </button>
    </p>
  );
}

function ArchiveNote({ candidate, props, act }: Pick<Props, 'candidate' | 'props' | 'act'>) {
  const { id, name, archived_at: at, archive_reason: reason } = candidate;
  const [typed, setTyped] = useState<string | null>(null);
  function save() {
    if (typed !== null && typed.trim() !== (reason ?? '')) act.explain(id, typed.trim());
    setTyped(null);
  }
  return (
    <div className="meta">
      <p className="sub">
        <Dots text={`${archiver(candidate, props)} · ${t(`${notedOn(at!)}归档`, notedOn(at!))}`} />
      </p>
      {typed !== null ? (
        <input
          className="trek-input"
          autoFocus
          maxLength={LENGTHS.reason}
          aria-label={t(`${name} 的归档原因`, `Why ${name} was archived`)}
          placeholder={t('说说归档的原因…', 'Say why…')}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          onBlur={save}
          onKeyDown={(event) => {
            if (composing(event)) return;
            if (event.key === 'Enter') event.currentTarget.blur();
            if (event.key === 'Escape') setTyped(null);
          }}
        />
      ) : props.canEdit ? (
        <button type="button" className="link why" {...(reason && cut(reason))} onClick={() => setTyped(reason ?? '')}>
          {reason ?? t('填写归档原因', 'Add a reason')}
        </button>
      ) : (
        <p className="why">{reason}</p>
      )}
      {props.canEdit && (
        <div className="acts">
          <button type="button" className="tool file" onClick={() => act.restore(id)}>
            <Icon name="restore" />
            {t('恢复', 'Restore')}
          </button>
          <button
            type="button"
            className="tool danger"
            aria-label={t(`永久删除 ${name}`, `Delete ${name} permanently`)}
            onClick={() => act.remove(id)}
          >
            {t('永久删除…', 'Delete…')}
          </button>
        </div>
      )}
    </div>
  );
}

export const archiver = ({ archived_by: by }: Candidate, { members }: Pick<BoardProps, 'members'>) =>
  members.find(({ id }) => id === by)?.name ?? t('已离开的成员', 'A former member');

type Props = {
  candidate: Candidate;
  props: BoardProps;
  shape: Shape;
  // The criterion shown as the price, and whether this candidate has the lowest one among those it is seen with.
  price?: Criterion;
  best: boolean;
  // Why its price does not compete for the lowest.
  reason?: Reason;
  picked: boolean;
  // Its place in a comparison, where it can move no further.
  first: boolean;
  last: boolean;
  carried: number;
  // Held by a pointer: the one under it, or one of the selection that goes along.
  held?: 'first' | 'along';
  look: Look;
  // The label it was looked for by, for a card that has no such picture.
  lacks?: string;
  // Few enough are open to load their large pictures.
  sharp: boolean;
  act: Act;
};

export const Card = memo(function Card(all: Props) {
  const { candidate, props, shape, price, best, reason, picked, first, last, carried, held, look, lacks, sharp, act } = all;
  const { id, name } = candidate;
  const { members, rates, trip } = props;
  const amount = price && (candidate.values[price.id] as Money | undefined);
  const { average, refused } = tally(candidate, members);
  const turns = shape === 'open' || shape === 'head';
  const taken = candidate.archived_at && (shape === 'open' || shape === 'head');
  const pickTip = {
    grid: tip(t('选择后可对比或归档', 'Select to compare or archive'), 'Space'),
    open: tip(picked ? t('移出对比', 'Remove from comparison') : t('加入对比', 'Add to comparison'), picked ? 'Space' : 'ArrowUp'),
    head: tip(t('移出对比', 'Remove from comparison'), 'ArrowDown'),
  }[shape as 'grid' | 'open' | 'head'];
  const cost = amount ? (
    <ShownValue
      criterion={price}
      value={amount}
      // The open and the compared cards explain it in full below.
      verdict={{ best, reasons: reason && shape !== 'open' && shape !== 'head' ? [reason] : [], converted: null }}
      base={rates.base}
      part="amount"
      view={props.basis}
      guests={props.comparison.guests}
    />
  ) : (
    // In a comparison the row itself says so, and offers to fill it in.
    price &&
    shape !== 'head' && <span className="sub">{t(`${criterionName(price)}未填写`, `No ${criterionName(price).toLowerCase()}`)}</span>
  );
  const standing =
    refused || average === null ? (
      <span className={refused ? 'refused' : 'sub'}>
        {refused ? t('有人不接受', 'Objection') : t('未打分', 'Not scored')}
      </span>
    ) : (
      <span>
        <span className="sub">{t('平均', 'Avg')}</span> <b>{count(average, 1)}</b>
      </span>
    );
  return (
    <div
      ref={(element) => {
        act.register(id, element);
        return () => act.register(id, null);
      }}
      className="card"
      data-id={id}
      data-shape={shape}
      data-held={held}
      data-picked={(picked && shape !== 'head' && shape !== 'tile') || undefined}
      data-taken={(shape === 'tile' && candidate.archived_at) || undefined}
    >
      <div className="rise">
        <div className="face">
          <Photo
            {...{ trip, candidate, look, lacks }}
            turns={turns || shape === 'stack' || shape === 'tile'}
            sharp={turns && sharp}
          />
          <div className="info">
            <strong>{name}</strong>
            {shape !== 'tile' && (
              <div className="brief">
                <div className="cost">{cost}</div>
                {standing}
              </div>
            )}
          </div>
          {(shape === 'open' || shape === 'stack') && (
            <div className="leafwrap" inert={shape !== 'open'}>
              <Details candidate={candidate} props={props} price={price} />
            </div>
          )}
        </div>
        <button
          type="button"
          className="hit"
          {...(shape !== 'open' && cut(name))}
          aria-label={
            shape === 'open'
              ? t(`${name}，返回总览`, `${name}, back to overview`)
              : shape === 'archived'
                ? t(`${name}，已归档`, `${name}, archived`)
                : t(`查看 ${name} 的详情`, `View details of ${name}`)
          }
          onClick={() => (shape === 'open' ? act.leave(id) : shape !== 'archived' && act.open(id))}
        />
        {shape === 'open' && candidate.pictures.length > 0 && (
          <button
            type="button"
            className="hit zoom"
            aria-label={t(`放大 ${name} 的图片`, `Enlarge the picture of ${name}`)}
            onClick={() => act.zoom(id)}
          />
        )}
        {shape === 'open' && props.canEdit && !candidate.pictures.length && (
          <button
            type="button"
            className="unset pictures"
            aria-label={t(`为 ${name} 添加图片`, `Add pictures of ${name}`)}
            onClick={() => props.onEdit(candidate, 'pictures')}
          >
            <Icon name="picture" />
            {t('添加图片', 'Add pictures')}
          </button>
        )}
        {turns && (
          <PictureBar candidate={candidate} look={look} keyed={shape === 'open'} onLook={(picture) => act.look(id, picture)} />
        )}
        {candidate.in_trip === 'done' && shape === 'grid' && (
          <span className="chip good">{t('已加入行程', 'In the trip')}</span>
        )}
        {/* The same mark in the same corner everywhere: whether it is among those to compare. */}
        {(shape === 'grid' || turns) && !taken && (
          <button
            type="button"
            className="pick"
            aria-label={
              shape === 'head'
                ? t(`将 ${name} 移出对比`, `Remove ${name} from the comparison`)
                : t(`选择 ${name}`, `Select ${name}`)
            }
            {...pickTip}
            aria-pressed={shape === 'head' || picked}
            onClick={() => (shape === 'head' ? act.leave(id) : act.pick(id))}
          >
            <Icon name="check" />
          </button>
        )}
        {turns && !taken && (
          <div className="acts">
            {props.canEdit && (
              <button
                type="button"
                className="round"
                aria-label={t(`编辑 ${name}`, `Edit ${name}`)}
                {...tip(t('编辑', 'Edit'), 'e')}
                onClick={() => props.onEdit(candidate)}
              >
                <Icon name="edit" />
              </button>
            )}
            {shape === 'head' && <MoreMenu candidate={candidate} props={props} act={act} first={first} last={last} />}
          </div>
        )}
        {taken && (
          <Taken
            candidate={candidate}
            props={props}
            act={act}
            leave={shape === 'open' ? t('返回总览', 'Back to overview') : undefined}
          />
        )}
        {shape === 'archived' && candidate.archived_at && <ArchiveNote candidate={candidate} props={props} act={act} />}
        {carried > 1 && <span className="carried">{t(`${carried} 个`, `${carried}`)}</span>}
      </div>
    </div>
  );
});
