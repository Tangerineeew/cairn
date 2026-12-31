import { useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { Avatar, colourOf, composing, Count, Icon } from './ui';
import { said as inWords } from './booking-type';
import { bookingType } from '../shared/booking-types.cjs';
import { lanes, tally } from './derive';
import { count, t } from './i18n';
import type { BoardProps } from './context';
import { LENGTHS } from '../shared/values.cjs';
import type { Candidate, Member } from './api';

export type OpinionChange = { score: number | null } | { comment: string | null };

const THUMB = 22;
const DOT = 18;
const SIZES = { '--thumb': `${THUMB}px`, '--dot': `${DOT}px` } as CSSProperties;

// `rest` leaves out what the card already says below its picture: the average, or that someone objects.
export function Standing({ candidate, members, rest }: { candidate: Candidate; members: Member[]; rest?: boolean }) {
  const { average, scored, refused } = tally(candidate, members);
  if (!members.length) return null;
  return (
    <span className="standing">
      {average !== null && (refused || !rest) && (
        <b>{t(`平均 ${count(average, 1)}`, `Average ${count(average, 1)}`)}</b>
      )}
      <span className="sub">
        {t(`${members.length} 人中 ${scored} 人已打分`, `${scored} of ${members.length} scored`)}
      </span>
      {refused && !rest && <span className="chip bad">{t('有人不接受', 'Someone objects')}</span>}
    </span>
  );
}

const meaning = (score: number, top: string) => (score === 0 ? t('不接受', 'No') : score === 10 ? top : '');

// One after another for each candidate, so an earlier score never arrives last and a reason never outruns its score.
const lines = new Map<string, Promise<unknown>>();
// Reasons that are not saved yet, so that closing a card, or a refused request, loses none.
const unsaved = new Map<string, string>();
function queued(candidate: Candidate, props: BoardProps, change: OpinionChange) {
  const sent = (lines.get(candidate.id) ?? Promise.resolve()).then(() => props.onOpinion(candidate, change));
  lines.set(candidate.id, sent);
  return sent;
}

// My score, and the reason for it.
export function Scores({ candidate, props, dense }: { candidate: Candidate; props: BoardProps; dense?: boolean }) {
  const { members } = props;
  const mine = candidate.opinions.find(({ user_id }) => user_id === props.me);
  const me = members.find(({ id }) => id === props.me);
  const top = inWords(bookingType(props.comparison.type).top);
  // What the hand is on, kept apart from what is stored, so a refresh meanwhile cannot move it.
  const [draft, setDraft] = useState<number | null>(null);
  const holding = useRef(false);
  const latest = useRef(0);
  const settling = useRef(0);
  const waiting = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const score = draft ?? mine?.score ?? null;

  function send(change: OpinionChange) {
    waiting.current += 1;
    return queued(candidate, props, change).finally(() => {
      waiting.current -= 1;
    });
  }
  function touch(value: number | null) {
    latest.current += 1;
    window.clearTimeout(settling.current);
    setDraft(value);
    return latest.current;
  }
  async function save(value: number) {
    const turn = touch(value);
    if (value !== mine?.score || waiting.current) await send({ score: value });
    // Saved or refused, the stored score takes over, unless the hand has moved on.
    if (turn === latest.current) setDraft(null);
  }
  // Taken away before it was let go: nothing was scored.
  function drop() {
    if (!holding.current) return;
    holding.current = false;
    touch(null);
  }
  function scoreAt(event: PointerEvent) {
    const box = input.current!.getBoundingClientRect();
    const share = (event.clientX - box.left - THUMB / 2) / (box.width - THUMB);
    const along = getComputedStyle(input.current!).direction === 'rtl' ? 1 - share : share;
    return Math.max(0, Math.min(10, Math.round(along * 10)));
  }

  // The owner of the trip, looking after one that is for others.
  if (!me) return null;
  const said = score === null ? t('未打分', 'Not scored') : t(`${score} 分`, `${score} out of 10`);
  return (
    <div className="scores" style={SIZES}>
      <div className="myscore">
        <Avatar member={me} />
        {score === null ? (
          <span className="hint">{t('拖动滑块打分', 'Drag to score')}</span>
        ) : (
          <span className={score === 0 ? 'refused' : ''}>
            <b>{score}</b> {meaning(score, top)}
          </span>
        )}
        {mine && draft === null && (
          <button
            type="button"
            className="link"
            aria-label={t(
              `清除你给 ${candidate.name} 的分数和理由`,
              `Clear your score and reason for ${candidate.name}`,
            )}
            onClick={() => {
              touch(null);
              unsaved.delete(candidate.id);
              void send({ score: null });
            }}
          >
            {t('清除', 'Clear')}
          </button>
        )}
      </div>
      {!dense && (
        <div className="ends sub" aria-hidden="true">
          <span>0 {meaning(0, top)}</span>
          <span>10 {top}</span>
        </div>
      )}
      <div
        className={`slide${score === null ? ' blank' : ''}`}
        style={{ '--mine': colourOf(me), '--share': (score ?? 0) / 10 } as CSSProperties}
        onMouseDown={(event) => event.preventDefault()}
        onPointerDown={(event) => {
          if (event.button || !event.isPrimary) return;
          event.currentTarget.setPointerCapture?.(event.pointerId);
          input.current!.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
          holding.current = true;
          // A finger may be about to scroll the page; it scores once it moves sideways or lifts.
          touch(event.pointerType === 'touch' ? draft : scoreAt(event));
        }}
        onPointerMove={(event) => {
          if (holding.current) setDraft(scoreAt(event));
        }}
        onPointerUp={(event) => {
          if (!holding.current) return;
          holding.current = false;
          void save(scoreAt(event));
        }}
        onPointerCancel={drop}
        onLostPointerCapture={drop}
      >
        <input
          ref={input}
          type="range"
          min={0}
          max={10}
          step={1}
          value={score ?? 5}
          aria-label={t(
            `给 ${candidate.name} 打分，0 是不接受，10 是${top}`,
            `Score ${candidate.name}, 0 is no, 10 is ${top}`,
          )}
          aria-valuetext={[said, score !== null && meaning(score, top)].filter(Boolean).join(t('，', ', '))}
          onChange={(event) => {
            // Keys and screen readers have no release, so a short pause stands in for it.
            const value = Number(event.target.value);
            touch(value);
            settling.current = window.setTimeout(() => void save(value), 500);
          }}
        />
      </div>
      {mine && <MyReason candidate={candidate} props={props} saved={mine.comment} />}
    </div>
  );
}

function MyReason({ candidate, props, saved }: { candidate: Candidate; props: BoardProps; saved: string | null }) {
  const [reason, setReason] = useState<string | null>(() => unsaved.get(candidate.id) ?? null);
  return (
    <input
      className="trek-input"
      maxLength={LENGTHS.reason}
      aria-label={t(`${candidate.name} 的打分理由`, `Reason for your score for ${candidate.name}`)}
      placeholder={t('说说你的想法…', 'Add a thought…')}
      value={reason ?? saved ?? ''}
      onChange={(event) => {
        setReason(event.target.value);
        unsaved.set(candidate.id, event.target.value);
      }}
      onBlur={() => {
        const comment = reason?.trim() || null;
        if (reason === null) return;
        const settle = () => {
          if (unsaved.get(candidate.id) === reason) unsaved.delete(candidate.id);
          setReason((typed) => (typed === reason ? null : typed));
        };
        if (comment === saved) return settle();
        void queued(candidate, props, { comment }).then((done) => done && settle());
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !composing(event)) event.currentTarget.blur();
      }}
    />
  );
}

// What everyone who did gave, in one line as long as there is room.
export function Given({ candidate, members }: { candidate: Candidate; members: Member[] }) {
  const given = members.flatMap((member) => {
    const opinion = candidate.opinions.find(({ user_id }) => user_id === member.id);
    return opinion ? [{ member, score: opinion.score }] : [];
  });
  if (!given.length) return null;
  return (
    <ul className="given" aria-label={t('大家的打分', 'Scores')}>
      {given.map(({ member, score }) => (
        <li key={member.id}>
          <Avatar member={member} />
          <span className="hide">{member.name}</span>
          <b className={score === 0 ? 'refused' : ''}>{score}</b>
        </li>
      ))}
    </ul>
  );
}

// What the others gave: their scores on one scale, as wide as the slider, and then each with its reason.
export function Others({ candidate, props, folds }: { candidate: Candidate; props: BoardProps; folds?: boolean }) {
  const { members, me } = props;
  const others = members
    .filter(({ id }) => id !== me)
    .map((member) => ({ member, opinion: candidate.opinions.find(({ user_id }) => user_id === member.id) }));
  if (!others.length) return null;
  const dots = others
    .flatMap(({ member, opinion }) => (opinion ? [{ member, score: opinion.score }] : []))
    .sort((a, b) => a.score - b.score);
  const lane = lanes(dots.map(({ score }) => score));
  const list = (
    <ul className="given">
      {others.map(({ member, opinion }) => (
        <li key={member.id}>
          <Avatar member={member} />
          {opinion ? (
            <b className={opinion.score === 0 ? 'refused' : ''}>{opinion.score}</b>
          ) : (
            <span className="sub">{t('未打分', 'Not scored')}</span>
          )}
          {opinion?.comment && <span className="sub">{opinion.comment}</span>}
        </li>
      ))}
    </ul>
  );
  return (
    <div className="others" style={SIZES}>
      {dots.length > 0 && (
        <div className="dots" aria-hidden="true" style={{ '--lanes': Math.max(...lane) + 1 } as CSSProperties}>
          {dots.map(({ member, score }, index) => (
            <Avatar
              key={member.id}
              member={member}
              style={{ '--share': score / 10, '--lane': lane[index] } as CSSProperties}
            />
          ))}
        </div>
      )}
      {folds ? (
        <details>
          <summary
            aria-label={t(
              `其他人给 ${candidate.name} 的分数和理由`,
              `Scores and reasons of the others for ${candidate.name}`,
            )}
          >
            {t('其他人的分数和理由', 'Scores and reasons of the others')}
            <Count of={dots.length} />
            <Icon name="down" />
          </summary>
          {list}
        </details>
      ) : (
        list
      )}
    </div>
  );
}
