import { memo, useContext, useState, type CSSProperties, type ReactNode } from 'react';
import { BasisSwitch, ShownValue, termsLabel } from './values';
import { Others, Scores, Standing } from './score';
import { ChooseButton, MoreMenu, Taken, type Act } from './card';
import { Cover, Photo, placeIn, Tag, type Look } from './gallery';
import { judge, leader, valueIn } from './derive';
import { Icon, Mend, Phone, pressed, tip } from './ui';
import { Contact, contacts } from './contact';
import { Notes } from './notes';
import { labelled, t } from './i18n';
import { criterionName, CriterionIcon, timesLabel } from './booking-type';
import { timesOf } from './hours';
import { bookingType } from '../shared/booking-types.cjs';
import type { BoardProps } from './context';
import type { Candidate, Criterion } from './api';

// What both forms of a comparison show, and in which order.
function useCriteria({ shown, props }: { shown: Candidate[]; props: BoardProps }) {
  const { rates, canEdit, onEdit, basis } = props;
  const comparison = { ...props.comparison, candidates: shown };
  const { criteria } = comparison;
  const [all, setAll] = useState(false);
  const blank = criteria.filter((criterion) => !shown.some((candidate) => valueIn(criterion, candidate) !== undefined));
  // What nobody has filled in is folded away, so the scores stay in sight.
  const folded = blank.length > 1 && !all;
  const price = criteria.find(({ type }) => type === 'money');
  const type = bookingType(comparison.type);
  const unset = (candidate: Candidate, part: string) =>
    canEdit ? (
      <button type="button" className="unset" onClick={() => onEdit(candidate, part)}>
        {t('未填写', 'Not filled in')}
      </button>
    ) : (
      <span className="sub">—</span>
    );
  return {
    price,
    // What pressing the cell of a candidate changes: the same as in its details.
    mends: (candidate: Candidate, part: string, label: string, filled: boolean) => {
      const edit = canEdit && filled ? () => onEdit(candidate, part) : undefined;
      return { edit, pencil: edit && <Mend label={labelled(candidate.name, label)} run={edit} /> };
    },
    // What a candidate has besides its criteria, for the ones that somebody filled in.
    texts: [
      {
        key: 'times',
        icon: <Icon name="clock" />,
        label: timesLabel(),
        of: (candidate: Candidate) => timesOf(candidate, type),
      },
      ...contacts().map(({ part, icon, label, of }) => ({
        ...{ key: part, icon, label },
        of: (candidate: Candidate) => of(candidate) && <Contact part={part} text={of(candidate)!} />,
      })),
      {
        key: 'notes',
        icon: <Icon name="note" />,
        label: t('备注', 'Notes'),
        of: (candidate: Candidate) => candidate.notes && <Notes text={candidate.notes} />,
      },
    ]
      .filter(({ of }) => shown.some(of))
      .map((text) => ({ ...text, cell: (candidate: Candidate) => text.of(candidate) || unset(candidate, text.key) })),
    lead: leader(props.comparison.candidates, props.members),
    criteria: criteria.filter((criterion) => !folded || !blank.includes(criterion)),
    more: folded && (
      <button type="button" className="link" onClick={() => setAll(true)}>
        {t('另有 {n} 项未填写，展开', 'Show {n} more that are not filled in', { n: blank.length })}
      </button>
    ),
    cell(criterion: Criterion, part?: 'terms') {
      const verdicts = judge(criterion, comparison, rates);
      return (candidate: Candidate) => {
        const value = valueIn(criterion, candidate);
        const verdict = verdicts.get(candidate.id);
        if (value !== undefined)
          return (
            <ShownValue
              {...{ criterion, value, verdict, part }}
              base={rates.base}
              stay={type.stay}
              view={basis}
              guests={comparison.guests}
              small
            />
          );
        return unset(candidate, criterion.id);
      };
    },
  };
}

// What is written on the long cards below their picture. It is one table over all of them, so each criterion lines up across the cards;
// the engine says where each card is and how large, through `--x-…` and the like, and whether that shows here.
const PLACE = { x: '0px', y: '0px', s: '1', v: 'visible' };
export const CompareTable = memo(function CompareTable({ shown, props }: { shown: Candidate[]; props: BoardProps }) {
  const { members, canEdit, onSettings } = props;
  const { price, lead, criteria, texts, more, cell, mends } = useCriteria({ shown, props });
  const column = ({ id }: Candidate) =>
    Object.fromEntries(Object.entries(PLACE).map(([name, still]) => [`--${name}`, `var(--${name}-${id}, ${still})`])) as CSSProperties;
  const row = (
    key: string,
    label: string,
    cell: (candidate: Candidate) => ReactNode,
    {
      edit,
      icon,
      kind = '',
      filled,
    }: { edit?: () => void; icon?: ReactNode; kind?: string; filled?: (candidate: Candidate) => boolean } = {},
  ) => (
    <div role="row" key={key} className={`line ${kind}`}>
      <span role="rowheader" className="hide">
        {label}
      </span>
      {shown.map((candidate, index) => {
        const mend = mends(candidate, key, label, !!filled?.(candidate));
        return (
          <div role="cell" key={candidate.id} className={mend.edit && 'mends'} style={column(candidate)} onClick={pressed(mend.edit)}>
            {edit ? (
              <button
                type="button"
                className="link name"
                // Once per row is enough for the keyboard and for screen readers.
                tabIndex={index ? -1 : undefined}
                aria-hidden={index ? true : undefined}
                {...tip(t('编辑比较项', 'Edit criterion'))}
                onClick={edit}
              >
                {icon}
                {label}
              </button>
            ) : (
              kind !== 'dock' && (
                <span className="name" aria-hidden="true">
                  {icon}
                  {label}
                </span>
              )
            )}
            {cell(candidate)}
            {mend.pencil}
          </div>
        );
      })}
    </div>
  );
  return (
    <div
      role="table"
      aria-label={t('对比', 'Comparison')}
      className="table"
      style={{ '--count': shown.length } as CSSProperties}
    >
      <div role="row" className="hide">
        <span role="columnheader">{t('比较项', 'Criterion')}</span>
        {shown.map(({ id, name }) => (
          <span role="columnheader" key={id}>
            {name}
          </span>
        ))}
      </div>
      {criteria.map((criterion) => {
        // The amount stands below the picture.
        const terms = criterion === price;
        return row(criterion.id, terms ? termsLabel() : criterionName(criterion), cell(criterion, terms ? 'terms' : undefined), {
          edit: canEdit ? () => onSettings(criterion) : undefined,
          icon: <CriterionIcon criterion={criterion} />,
          filled: (candidate) => valueIn(criterion, candidate) !== undefined,
        });
      })}
      {more && (
        <div role="row" className="line more">
          <span role="cell" style={column(shown[0])}>
            {more}
          </span>
        </div>
      )}
      {texts.map(({ key, icon, label, of, cell }) => row(key, label, cell, { icon, filled: (candidate) => !!of(candidate) }))}
      {row(
        'scores',
        t('打分', 'Scores'),
        (candidate) => (
          <>
            <Standing candidate={candidate} members={members} rest />
            <Scores candidate={candidate} props={props} dense />
            <ChooseButton candidate={candidate} props={props} primary={candidate.id === lead} />
          </>
        ),
        { kind: 'dock' },
      )}
      {members.length > 1 &&
        row('others', t('其他人的分数和理由', 'Other people\'s scores and reasons'), (candidate) => (
          <Others candidate={candidate} props={props} />
        ))}
    </div>
  );
});

// Where there is no room side by side, one criterion after another, and under each every candidate has a line of its own.
export function CompareRows({
  shown,
  props,
  act,
  faces,
  lookOf,
}: {
  shown: Candidate[];
  props: BoardProps;
  act: Act;
  // Picks which of their pictures to compare.
  faces: ReactNode;
  lookOf: (candidate: Candidate) => Look;
}) {
  const { members, trip, canEdit, onSettings, comparison, basis, onBasis } = props;
  const { price, lead, criteria, texts, more, cell, mends } = useCriteria({ shown, props });
  // The toolbar of a phone has no room for the switch.
  const phone = useContext(Phone);
  const who = (candidate: Candidate) => (
    <span className="who">
      <Cover trip={trip} candidate={candidate} />
      <span>{candidate.name}</span>
    </span>
  );
  const line = (candidate: Candidate, part: string, label: string, value: ReactNode, filled: boolean, words: boolean) => {
    const mend = mends(candidate, part, label, filled);
    const kinds = [words && filled && 'words', mend.edit && 'mends'].filter(Boolean).join(' ');
    return (
      <li key={candidate.id} className={kinds} onClick={pressed(mend.edit)}>
        {who(candidate)}
        <div className="value">{value}</div>
        {mend.pencil}
      </li>
    );
  };
  const group = (key: string, label: string, content: ReactNode, icon?: ReactNode, edit?: () => void, above?: ReactNode) => (
    <section key={key} className="group-of" aria-label={label}>
      <h3>
        {edit ? (
          <button type="button" className="link" {...tip(t('编辑比较项', 'Edit criterion'))} onClick={edit}>
            {icon}
            {label}
          </button>
        ) : (
          <>
            {icon}
            {label}
          </>
        )}
      </h3>
      {above}
      <ul>{content}</ul>
    </section>
  );
  return (
    <div className="groups">
      {shown
        .filter(({ archived_at }) => archived_at)
        .map((candidate) => (
          <Taken key={candidate.id} candidate={candidate} props={props} act={act} named />
        ))}
      {shown.some(({ pictures }) => pictures.length) && (
        <section aria-label={t('图片', 'Pictures')}>
          <h3>{t('图片', 'Pictures')}</h3>
          {faces}
          <div className="shots">
            {shown.map((candidate) => (
              <button
                key={candidate.id}
                type="button"
                disabled={!candidate.pictures.length || lookOf(candidate) === ''}
                aria-label={t('放大 {name} 的图片', 'Enlarge the picture of {name}', { name: candidate.name })}
                onClick={() => act.zoom(candidate.id)}
              >
                <Photo {...{ trip, candidate }} look={lookOf(candidate)} turns sharp={false}>
                  <Tag label={lookOf(candidate) === '' ? null : candidate.pictures[placeIn(candidate, lookOf(candidate))]?.label} />
                </Photo>
                <span>{candidate.name}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      {criteria.map((criterion) => {
        const [name, value] = [criterionName(criterion), cell(criterion)];
        const wordy = ['text', 'tags'].includes(criterion.type);
        return group(
          criterion.id,
          name,
          shown.map((candidate) =>
            line(candidate, criterion.id, name, value(candidate), valueIn(criterion, candidate) !== undefined, wordy),
          ),
          <CriterionIcon criterion={criterion} />,
          canEdit ? () => onSettings(criterion) : undefined,
          criterion === price && phone && <BasisSwitch comparison={comparison} basis={basis} onBasis={onBasis} />,
        );
      })}
      {more}
      {texts.map(({ key, icon, label, of, cell }) =>
        group(
          key,
          label,
          shown.map((candidate) => line(candidate, key, label, cell(candidate), !!of(candidate), true)),
          icon,
        ),
      )}
      {group(
        'scores',
        t('打分', 'Scores'),
        shown.map((candidate, index) => {
          const { id } = candidate;
          return (
            <li key={id} className="score">
              <div className="scorehead">
                {who(candidate)}
                <MoreMenu
                  candidate={candidate}
                  props={props}
                  act={act}
                  first={!index}
                  last={index === shown.length - 1}
                  out
                />
              </div>
              <Standing candidate={candidate} members={members} />
              <Scores candidate={candidate} props={props} />
              <Others candidate={candidate} props={props} folds />
              <ChooseButton candidate={candidate} props={props} primary={id === lead} />
            </li>
          );
        }),
      )}
    </div>
  );
}
