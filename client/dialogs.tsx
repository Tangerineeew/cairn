import { useState } from 'react';
import { Dates, Dialog, Field, Icon, outside, Section, Stepper, useTask } from './ui';
import { changesOf, CriteriaField, problemsOf, rowsOf, withTyped } from './criteria-field';
import { asNumber, list, sentences, t, tFor } from './i18n';
import { post, type Comparison, type ComparisonFields, type TripState } from './api';
import { LENGTHS, whole } from '../shared/values.cjs';
import { bookingType, datesFit, type BookingType } from '../shared/booking-types.cjs';
import { said, startingCriteria, TypeMenu } from './booking-type';
import { going, isFor, namesOf, TravelersField } from './travelers';

type Base = { trip: string; onClose: () => void };

export function ComparisonDialog({
  trip,
  state,
  type: picked,
  comparison: live,
  at,
  onClose,
  onSaved,
  onGone,
  onFile,
}: Base & {
  state: TripState;
  type?: BookingType;
  comparison?: Comparison;
  // The criterion it is opened for.
  at?: string;
  onSaved: (id: string) => Promise<void>;
  // It was deleted, or whoever is looking took themselves out of it.
  onGone?: () => Promise<void>;
  // Archives it, or restores an archived one.
  onFile?: () => Promise<unknown>;
}) {
  // What was opened, which is what a change is told from.
  const [comparison] = useState(live);
  const [type, setType] = useState(() => picked ?? bookingType(comparison!.type));
  const [title, setTitle] = useState(comparison?.title ?? '');
  const [from, setFrom] = useState(comparison?.date_from ?? '');
  const [to, setTo] = useState(comparison?.date_to ?? '');
  const [guests, setGuests] = useState(String(comparison ? (comparison.guests ?? '') : state.members.length));
  const [rooms, setRooms] = useState(String(comparison ? (comparison.rooms ?? '') : 1));
  const { me, members } = state;
  const [travelers, setTravelers] = useState(comparison?.travelers ?? null);
  const listed = (list: number[] | null) => JSON.stringify(list && [...list].sort());
  const moved = listed(travelers) !== listed(comparison?.travelers ?? null);
  const people = going({ travelers }, members);
  // The number of guests goes along as long as it is that of the travelers.
  function choose(next: number[] | null) {
    const count = (list: number[] | null) => String(going({ travelers: list }, members).length || 1);
    if (guests === count(travelers)) setGuests(count(next));
    setTravelers(next);
  }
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
        ? t('退房日须晚于入住日', 'Check-out must be after check-in')
        : t('不能早于开始日期', 'Cannot be before the start date');
    for (const [name, value] of Object.entries({ guests, rooms }))
      if (value.trim() && whole(asNumber(value), 1, 99) === undefined) found[name] = t('请填写 1 到 99', 'Enter a number from 1 to 99');
    if (moved && people.every(({ guest }) => guest))
      found.travelers = people.length
        ? t('访客看不到对比，请至少再选择一位成员', 'Guests cannot see comparisons. Choose at least one member as well')
        : t('请至少选择一位出行人', 'Choose at least one traveler');
    const bad = problemsOf(rows);
    setProblems(found);
    setWrong(bad);
    return !Object.keys(found).length && !Object.keys(bad).length;
  }
  const save = () =>
    check() &&
    run(async () => {
      const leaves = !!comparison && isFor(comparison, me) && !isFor({ travelers }, me);
      const sure =
        !leaves ||
        (await window.trek.confirm({
          message: t(
            '移除后你就看不到这个对比了，需要其他出行人再把你加回来。',
            'You will no longer see this comparison unless another traveler adds you back.',
          ),
          confirmLabel: t('移除自己并保存', 'Remove myself and save'),
          cancelLabel: t('取消', 'Cancel'),
        }));
      if (!sure) return;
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
        ...(moved && { travelers, travelers_from: comparison.travelers }),
      };
      const all = change ?? { ...fields, travelers, criteria: startingCriteria(type) };
      const { id } = await post<{ id: string }>('save-comparison', trip, all);
      await (leaves ? onGone!() : onSaved(id));
      onClose();
    });
  const remove = () =>
    run(async () => {
      const sure = await window.trek.confirm({
        message: t(
          '删除“{title}”及其全部候选和分数？此操作无法恢复。已加入行程的内容不受影响。',
          'Delete “{title}” with all its candidates and scores? This cannot be undone. Anything already in the trip stays.',
          { title: comparison!.title },
        ),
        confirmLabel: t('删除', 'Delete'),
        cancelLabel: t('取消', 'Cancel'),
        danger: true,
      });
      if (!sure) return;
      await post('delete-comparison', trip, { id: comparison!.id });
      await onGone!();
      onClose();
    });
  // What another type has no place for.
  const lost = [
    ['date_to', to, comparison && bookingType(comparison.type).stay ? t('退房日', 'the check-out day') : t('结束日期', 'the end date')],
    ['guests', guests, t('人数', 'the guests')],
    ['rooms', rooms, t('房间数', 'the rooms')],
  ] as const;
  const dropped = lost.filter(([name, value]) => value && !asks(name)).map(([, , name]) => name);
  const out = comparison ? going(comparison, members).filter(({ id }) => !isFor({ travelers }, id)) : [];
  const scored = out.filter(({ id }) => live!.candidates.some(({ opinions }) => opinions.some(({ user_id: by }) => by === id)));
  // Alone in the trip there is nobody to choose, unless it is for people who have left.
  const asksWho = members.length > 1 || !!comparison?.travelers;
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
      about={comparison ? state.trip.title : said(type.name, 'type')}
      tile={<TypeMenu type={type} onChange={setType} />}
      tint={type.color}
      name={{
        value: title,
        onChange: setTitle,
        placeholder: t('例如：{example}', 'For example: {example}', { example: said(type.example, 'example') }),
        max: LENGTHS.title,
        error: problems.title,
        first: true,
      }}
      guard={[type.id, title, from, to, guests, rooms, listed(travelers), rows, typed]}
      saving={busy}
      aside={comparison && { label: t('删除对比', 'Delete comparison'), icon: 'delete', tone: 'danger', run: remove }}
      action={comparison ? t('保存', 'Save') : t('新建', 'Create')}
      onSave={save}
      onClose={onClose}
    >
      {(leave) => (
        <>
          {comparison && type.id !== comparison.type && (
            <p className="warnings" role="status">
              {sentences([
                t(
                  '改为“{type}”后，比较项和候选内容都会保留。',
                  'If you change the type to “{type}”, the criteria and everything filled in are kept.',
                  { type: said(type.name, 'type') },
                ),
                dropped.length > 0 && t('保存时会清除对比的{names}。', 'Saving will clear {names} of the comparison.', { names: list(dropped) }),
              ])}
            </p>
          )}
          <Section
            icon="calendar"
            title={
              asks('guests')
                ? t('日期和人数', 'Dates and guests')
                : asksWho
                  ? t('日期和出行人', 'Dates and travelers')
                  : t('日期', 'Dates')
            }
          >
            <div className="row">
              <Dates key={type.id} trip={state.trip} nights={type.stay} ends={asks('date_to') ? [start, end] : [start]} />
              {asks('guests') && count(t('人数', 'Guests'), 'guests', guests, setGuests)}
              {asks('rooms') && count(t('房间数', 'Rooms'), 'rooms', rooms, setRooms)}
            </div>
            {asksWho && (
              <TravelersField
                {...{ members, me }}
                value={travelers}
                fixed={comparison ? undefined : me}
                error={problems.travelers}
                onChange={choose}
              />
            )}
            {scored.length > 0 && (
              <p className="sub" role="status">
                {t(
                  '{names} 的分数和理由会保留，但不再计入和显示，加回来就会恢复。',
                  'The scores and reasons of {names} are kept, but will not count or be shown until they are added back.',
                  { names: namesOf(scored) },
                )}
              </p>
            )}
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
          {onFile && (
            <Section icon="shelve" title={tFor('section', '归档', 'Archive')}>
              <div className="row filing">
                <p className="sub">
                  {live!.filed_at
                    ? t('这个对比已归档，恢复后会重新出现在切换栏。', 'This comparison is archived. Restore it to see it with the others again.')
                    : t(
                        '从切换栏收起整个对比。候选、分数和图片都会保留，可以随时恢复。',
                        'Puts the whole comparison away. Its candidates, scores and pictures are kept, and it can be restored at any time.',
                      )}
                </p>
                <button
                  type="button"
                  className="trek-btn trek-btn--secondary"
                  onClick={() => leave(() => void run(async () => void (await onFile())))}
                >
                  <Icon name={live!.filed_at ? 'restore' : 'shelve'} />
                  {live!.filed_at ? t('恢复对比', 'Restore comparison') : t('归档对比', 'Archive comparison')}
                </button>
              </div>
            </Section>
          )}
        </>
      )}
    </Dialog>
  );
}
