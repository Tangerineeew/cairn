import { useEffect, useState } from 'react';
import { Dates, Dialog, Field, notify, outside, Section, Segmented, Select, Stepper, Time, useTask } from './ui';
import { changesOf, CriteriaField, problemsOf, rowsOf, withTyped } from './criteria-field';
import { plainValue } from './values';
import { asNumber, daysSince, date, many, t } from './i18n';
import {
  get,
  post,
  type Candidate,
  type Comparison,
  type ComparisonFields,
  type Category,
  type Choices,
  type Day,
  type Member,
  type Money,
  type TripState,
} from './api';
import { LENGTHS, websiteOf, whole } from '../shared/values.cjs';
import { bookingTimes, bookingType, datesFit, partsOf, type BookingType } from '../shared/booking-types.cjs';
import { undecided } from './derive';
import {
  criterionName,
  said,
  startingCriteria,
  stayClocks,
  timesLabel,
  timesText,
  TypeIcon,
  TypeMenu,
  usualCategory,
} from './booking-type';
import { usePicture } from './pictures';

type Base = { trip: string; onClose: () => void };

export function ComparisonDialog({
  trip,
  state,
  type: picked,
  comparison: live,
  at,
  onClose,
  onSaved,
  onDeleted,
}: Base & {
  state: TripState;
  type?: BookingType;
  comparison?: Comparison;
  // The criterion it is opened for.
  at?: string;
  onSaved: (id: string) => Promise<void>;
  onDeleted?: () => Promise<void>;
}) {
  // What was opened, which is what a change is told from.
  const [comparison] = useState(live);
  const [type, setType] = useState(() => picked ?? bookingType(comparison!.type));
  const [title, setTitle] = useState(comparison?.title ?? '');
  const [from, setFrom] = useState(comparison?.date_from ?? '');
  const [to, setTo] = useState(comparison?.date_to ?? '');
  const [guests, setGuests] = useState(String(comparison ? (comparison.guests ?? '') : state.members.length));
  const [rooms, setRooms] = useState(String(comparison ? (comparison.rooms ?? '') : 1));
  const [rows, setRows] = useState(() => rowsOf(comparison?.criteria ?? []));
  const [typed, setTyped] = useState('');
  const { busy, run } = useTask();
  const asks = (name: BookingType['asks'][number]) => type.asks.includes(name);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [wrong, setWrong] = useState<ReturnType<typeof problemsOf>>({});
  function check() {
    const found: Record<string, string> = {};
    if (!title.trim()) found.title = t('请填写名称', 'Give it a name');
    if (from !== (comparison?.date_from ?? '')) Object.assign(found, outside('from', from, state.trip));
    if (asks('date_to') && to !== (comparison?.date_to ?? '')) Object.assign(found, outside('to', to, state.trip));
    if (asks('date_to') && !datesFit(type, from, to))
      found.to = type.stay
        ? t('退房日须晚于入住日', 'Must be after check-in')
        : t('不能早于开始日期', 'Cannot be before the start');
    for (const [name, value] of Object.entries({ guests, rooms }))
      if (value.trim() && whole(asNumber(value), 1, 99) === undefined) found[name] = t('请填写 1 到 99', 'From 1 to 99');
    const bad = problemsOf(rows);
    setProblems(found);
    setWrong(bad);
    return !Object.keys(found).length && !Object.keys(bad).length;
  }
  const save = () =>
    check() &&
    run(async () => {
      const fields: ComparisonFields = {
        title: title.trim(),
        type: type.id,
        date_from: from || null,
        date_to: to || null,
        guests: asNumber(guests),
        rooms: asNumber(rooms),
      };
      // What was not touched here goes as it is by now.
      const kept = (Object.keys(fields) as (keyof ComparisonFields)[]).filter((name) => fields[name] === comparison?.[name]);
      const change = comparison && {
        id: comparison.id,
        ...fields,
        ...Object.fromEntries(kept.map((name) => [name, live![name]])),
        ...changesOf(withTyped(rows, typed, type), comparison.criteria, live!.candidates),
      };
      const { id } = await post<{ id: string }>('save-comparison', trip, change ?? { ...fields, criteria: startingCriteria(type) });
      await onSaved(id);
      onClose();
    });
  const remove = () =>
    run(async () => {
      const sure = await window.trek.confirm({
        message: t(
          `删除“${comparison!.title}”及其全部候选和分数？此操作无法恢复。已加入行程的内容不受影响。`,
          `Delete “${comparison!.title}” with all its candidates and scores? This cannot be undone. Anything already in the trip stays.`,
        ),
        confirmLabel: t('删除', 'Delete'),
        cancelLabel: t('取消', 'Cancel'),
        danger: true,
      });
      if (!sure) return;
      await post('delete-comparison', trip, { id: comparison!.id });
      await onDeleted!();
      onClose();
    });
  // What another type has no place for.
  const lost = [
    ['date_to', to, comparison && bookingType(comparison.type).stay ? t('退房日', 'the check-out day') : t('结束日期', 'the end date')],
    ['guests', guests, t('人数', 'the guests')],
    ['rooms', rooms, t('房间数', 'the rooms')],
  ] as const;
  const dropped = lost.filter(([name, value]) => value && !asks(name)).map(([, , name]) => name);
  const count = (label: string, name: 'guests' | 'rooms', value: string, set: (value: string) => void) => (
    <Field label={label} error={problems[name]}>
      <Stepper label={label} wrong={!!problems[name]} value={value} onChange={set} />
    </Field>
  );
  const start = { label: type.stay ? t('入住', 'Check-in') : t('日期', 'Date'), value: from, wrong: problems.from, onChange: setFrom };
  const end = {
    label: type.stay ? t('退房', 'Check-out') : t('结束日期', 'End date'),
    value: to,
    wrong: problems.to,
    onChange: setTo,
  };
  return (
    <Dialog
      wide
      at={at}
      does={comparison ? t('编辑对比', 'Edit comparison') : t('新建对比', 'New comparison')}
      about={comparison ? state.trip.title : said(type.name)}
      tile={<TypeMenu type={type} onChange={setType} />}
      tint={type.color}
      name={{
        value: title,
        onChange: setTitle,
        placeholder: t(`例如：${said(type.example)}`, `For example: ${said(type.example)}`),
        max: LENGTHS.title,
        error: problems.title,
        first: true,
      }}
      guard={[type.id, title, from, to, guests, rooms, rows, typed]}
      saving={busy}
      aside={comparison && { label: t('删除对比', 'Delete comparison'), icon: 'delete', tone: 'danger', run: remove }}
      action={comparison ? t('保存', 'Save') : t('新建', 'Create')}
      onSave={save}
      onClose={onClose}
    >
      {comparison && type.id !== comparison.type && (
        <p className="warnings" role="status">
          {t(`改为“${said(type.name)}”后，比较项和候选内容都会保留。`, `As “${said(type.name)}”, the criteria and what was filled in stay. `)}
          {dropped.length > 0 &&
            t(`保存时会清除对比的${dropped.join('、')}。`, `Saving clears ${dropped.join(', ')} of the comparison.`)}
        </p>
      )}
      <Section
        icon="calendar"
        title={asks('guests') ? t('日期和人数', 'Dates and guests') : t('日期', 'Dates')}
      >
        <div className="row">
          <Dates key={type.id} trip={state.trip} nights={type.stay} ends={asks('date_to') ? [start, end] : [start]} />
          {asks('guests') && count(t('人数', 'Guests'), 'guests', guests, setGuests)}
          {asks('rooms') && count(t('房间数', 'Rooms'), 'rooms', rooms, setRooms)}
        </div>
      </Section>
      {comparison && (
        <CriteriaField
          {...{ type, rows, typed }}
          criteria={comparison.criteria}
          candidates={live!.candidates}
          problems={wrong}
          onChange={setRows}
          onType={setTyped}
        />
      )}
    </Dialog>
  );
}

const plainIcon = /^[\w-]*$/;
// An icon is an emoji, or the name of one TREK draws itself.
const categoryName = ({ name, icon }: Category) => (icon && !plainIcon.test(icon) ? `${icon}\u2002${name}` : name);

const dayName = (day: Day) =>
  [day.date ? date(day.date) : t(`第 ${day.number} 天`, `Day ${day.number}`), day.title].filter(Boolean).join(' · ');

export function SelectDialog({
  trip,
  comparison,
  candidate,
  members,
  onClose,
  onSaved,
}: Base & { comparison: Comparison; candidate: Candidate; members: Member[]; onSaved: () => Promise<void> }) {
  const [choices, setChoices] = useState<Choices | null>(null);
  const [category, setCategory] = useState('');
  const [book, setBook] = useState<'place' | 'booking'>('place');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [notes, setNotes] = useState(() =>
    [
      ...comparison.criteria.flatMap((criterion) =>
        // Not checked may also mean that nobody has looked.
        (candidate.values[criterion.id] ?? false) !== false
          ? [`${criterionName(criterion)}${t('：', ': ')}${plainValue(criterion, candidate.values[criterion.id])}`]
          : [],
      ),
      candidate.notes ?? '',
    ]
      .filter(Boolean)
      .join('\n')
      .slice(0, LENGTHS.tripNotes),
  );
  const [clocks, setClocks] = useState(() => ({
    check_in: candidate.check_in ?? '',
    check_in_end: candidate.check_in_end ?? '',
    check_out: candidate.check_out ?? '',
  }));
  const { busy, run } = useTask();
  const type = bookingType(comparison.type);
  const { stay } = type;
  const days = choices?.days;
  useEffect(() => {
    void run(async () => {
      const loaded = await get<Choices>('choices', trip);
      const on = (wanted: string | null) =>
        String(loaded.days.find((day) => day.date && day.date === wanted)?.id ?? '');
      setChoices(loaded);
      setCategory(String(usualCategory(type, loaded.categories) ?? ''));
      setStart(on(stay ? comparison.date_from : partsOf(bookingTimes(candidate, comparison).reservation_time).date));
      setEnd(on(comparison.date_to));
    });
  }, []);

  const position = (id: string) => days?.findIndex((day) => String(day.id) === id) ?? -1;
  const prices = comparison.criteria
    .filter(({ type, id }) => type === 'money' && id in candidate.values)
    .map(({ id }) => candidate.values[id] as Money);
  const oldest = Math.max(0, ...prices.map(({ at }) => (at ? daysSince(at) : 0)));
  const waiting = undecided(candidate, members).map(({ name }) => name);
  const against = members
    .filter(({ id }) => candidate.opinions.some((opinion) => opinion.user_id === id && opinion.score === 0))
    .map(({ name }) => name);
  const others = comparison.candidates
    .filter((other) => other.id !== candidate.id && other.in_trip !== 'none')
    .map(({ name }) => name);
  const and = t('、', ', ');
  const warnings = [
    prices.length > 0 &&
      (oldest
        ? t(
            `价格记录于 ${oldest} 天前，请先到原网页核对。`,
            `The price was recorded ${many(oldest, 'day')} ago. Check it on the site first.`,
          )
        : t(
            '价格和空房可能变化，预订前请到原网页核对。',
            'Prices and vacancies change. Check them on the site before booking.',
          )),
    candidate.lat === null &&
      t(
        '缺少坐标：可以加入行程，但不会显示在地图上。',
        'No coordinates: it can be added, but it will not show on the map.',
      ),
    against.length > 0 && t(`${against.join(and)} 打了 0 分，表示不接受。`, `${against.join(and)} gave it a 0 (no).`),
    waiting.length > 0 && t(`${waiting.join(and)} 尚未打分。`, `Not scored yet by ${waiting.join(and)}.`),
    others.length > 0 &&
      t(
        `${others.join(and)} 已在行程中，不会自动移除。`,
        `${others.join(and)} ${others.length > 1 ? 'are already in the trip and stay' : 'is already in the trip and stays'} there.`,
      ),
  ].filter(Boolean) as string[];

  // What the day chosen here makes of the times.
  const day = days?.find(({ id }) => String(id) === start)?.date;
  const planned = { ...candidate, ...bookingTimes(candidate, comparison, day) };
  const [problems, setProblems] = useState<Record<string, string>>({});
  function check() {
    const found: Record<string, string> = {};
    if (stay && position(start) < 0) found.start = t('请选择入住日', 'Choose the check-in day');
    if (stay && position(end) <= Math.max(0, position(start)))
      found.end = position(end) < 0 ? t('请选择退房日', 'Choose the check-out day') : t('退房日须晚于入住日', 'Must be after check-in');
    setProblems(found);
    return !Object.keys(found).length;
  }
  const face = usePicture(trip, candidate.pictures[0]?.id);
  const add = () =>
    check() &&
    run(async () => {
      try {
        const { already, kept } = await post<{ already: boolean; kept?: boolean }>('select', trip, {
          candidate_id: candidate.id,
          start_day_id: Number(start) || null,
          end_day_id: Number(end) || null,
          category_id: Number(category) || null,
          book: book === 'booking',
          ...Object.fromEntries(Object.entries(clocks).map(([name, value]) => [name, value || null])),
          notes: notes.trim() || null,
        });
        const added = t(`${candidate.name} 已加入行程`, `${candidate.name} was added to the trip`);
        if (kept)
          notify(
            'error',
            t(
              `${added}。行程里另有这个地点的安排，可能是原来的日期，请到 TREK 中核对。`,
              `${added}. The trip has something else for this place, perhaps on the dates it had before. Please check it in TREK.`,
            ),
          );
        else if (already) notify('success', t('该候选已在行程中，未重复添加。', 'It was already in the trip. Nothing was added twice.'));
        else notify('success', added);
        onClose();
      } finally {
        await onSaved();
      }
    });
  const dayOptions = (none: string): [string, string][] => [
    ['', none],
    ...(days ?? []).map((day): [string, string] => [String(day.id), dayName(day)]),
  ];
  return (
    <Dialog
      wide
      does={t('选定', 'Choose')}
      about={comparison.title}
      title={candidate.name}
      tile={face ? <img src={face} alt="" /> : <TypeIcon type={type} />}
      tint={type.color}
      guard={choices ? [category, book, start, end, notes, clocks] : undefined}
      busy={!days}
      saving={busy}
      action={candidate.in_trip === 'partial' ? t('继续加入', 'Finish adding') : t('加入行程', 'Add to trip')}
      onSave={add}
      onClose={onClose}
    >
      {warnings.length > 0 && (
        <ul className="warnings">
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}
      <Section icon="calendar" title={stay ? t('住宿日期', 'Stay') : t('日期和内容', 'Day and booking')}>
        {stay ? (
          <>
            <div className="row">
              <Field required label={t('入住', 'Check-in')} error={problems.start}>
                <Select required wrong={!!problems.start} value={start} onChange={setStart} options={dayOptions(t('请选择', 'Choose'))} />
              </Field>
              <Field required label={t('退房', 'Check-out')} error={problems.end}>
                <Select required wrong={!!problems.end} value={end} onChange={setEnd} options={dayOptions(t('请选择', 'Choose'))} />
              </Field>
            </div>
            <div className="row">
              {stayClocks().map(([name, label]) => (
                <Field key={name} label={label}>
                  <Time label={label} value={clocks[name]} onChange={(value) => setClocks({ ...clocks, [name]: value })} />
                </Field>
              ))}
            </div>
          </>
        ) : (
          <div className="row">
            <Field label={t('安排在哪一天', 'Put it on')}>
              <Select value={start} onChange={setStart} options={dayOptions(t('暂不安排', 'No day yet'))} />
            </Field>
            {choices?.can_book && (
              <div className="field">
                <span>{t('加入行程的内容', 'What to add')}</span>
                <Segmented
                  label={t('加入行程的内容', 'What to add')}
                  value={book}
                  options={[
                    ['place', t('只加地点', 'The place only')],
                    ['booking', t('地点和预订', 'Place and booking')],
                  ]}
                  onChange={setBook}
                />
              </div>
            )}
          </div>
        )}
        <p className="sub">
          {!stay &&
            choices?.can_book === false &&
            t('你没有编辑预订的权限，只能添加地点。', 'You cannot edit bookings, so only the place can be added. ')}
          {stay
            ? t(
                '将在行程中新建一个地点和一段住宿，预订状态为“待确认”。不会代为订房，也不会记录费用。',
                'This creates a place and a stay in the trip, with a pending booking. It does not book anything or record a cost.',
              )
            : book === 'booking'
              ? t(
                  '将在行程中新建一个地点和一项“待确认”的预订，TREK 会通知其他成员。不会代为预订，也不会记录费用。',
                  'This creates a place and a pending booking, and notifies the other members. It does not book anything or record a cost.',
                )
              : t(
                  '将在行程中新建一个地点。不会代为预订，也不会记录费用。',
                  'This creates a place in the trip. It does not book anything or record a cost.',
                )}
        </p>
      </Section>
      <Section icon="map" title={t('地点', 'Place')}>
        <dl className="facts">
          {candidate.address && (
            <>
              <dt>{t('地址', 'Address')}</dt>
              <dd>{candidate.address}</dd>
            </>
          )}
          {!stay && timesText(planned, type) && (
            <>
              <dt>{timesLabel()}</dt>
              <dd>{timesText(planned, type)}</dd>
            </>
          )}
          <dt>{t('链接', 'Link')}</dt>
          <dd>
            {websiteOf(candidate.website) ??
              (candidate.website
                ? t(
                    `超过 ${LENGTHS.website} 个字符，不写入行程`,
                    `Longer than ${LENGTHS.website} characters, so not added to the trip`,
                  )
                : t('未填写，不写入行程', 'None given, so none is added to the trip'))}
          </dd>
        </dl>
        <Field label={t('地点分类', 'Place category')}>
          <Select
            value={category}
            onChange={setCategory}
            options={[
              ['', t('不分类', 'None')],
              ...(choices?.categories ?? []).map((one): [string, string] => [String(one.id), categoryName(one)]),
            ]}
          />
        </Field>
      </Section>
      <Section icon="note" title={t('写进备注', 'Notes for the trip')}>
        <textarea
          className="trek-input"
          rows={6}
          aria-label={t('写进备注', 'Notes')}
          maxLength={LENGTHS.tripNotes}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
        />
      </Section>
    </Dialog>
  );
}
