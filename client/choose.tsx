import { useEffect, useState } from 'react';
import manifest from '../trek-plugin.json';
import { Dialog, Field, Icon, notify, Presence, Section, Select, Tick, tip, useTask } from './ui';
import { get, post, type Candidate, type Choices, type Comparison, type Day, type Member, type Money, type Offered, Refusal } from './api';
import { LENGTHS } from '../shared/values.cjs';
import { bookingType } from '../shared/booking-types.cjs';
import { criterionName, TypeIcon } from './booking-type';
import { hoursLabel, hoursText } from './hours';
import { chosenOf, undecided } from './derive';
import { bare, date, daysSince, labelled, list, sentences, stopped, t, tFor } from './i18n';
import { usePicture } from './pictures';
import { plainValue } from './values';
import { addingFor, scorers } from './travelers';

const dayName = (day: Day) =>
  [day.date ? date(day.date) : t('第 {n} 天', 'Day {n}', { n: day.number }), day.title].filter(Boolean).join(' · ');

// What goes into the notes in the trip, `line` first. Those of the candidate always stay whole; of the rest, whatever fits goes above them.
// The blank line keeps Markdown from reading the two as one paragraph.
function notesFor({ criteria, type }: Comparison, { values, notes, opening_hours }: Candidate, line?: string) {
  const week = bookingType(type).hours && opening_hours;
  const about = [
    ...(line ? [[line]] : []),
    ...(week ? [[hoursLabel(), hoursText(week)]] : []),
    // Not checked may also mean that nobody has looked.
    ...criteria.filter(({ id }) => (values[id] ?? false) !== false).map((one) => [criterionName(one), plainValue(one, values[one.id])]),
  ];
  let room = LENGTHS.tripNotes - (notes ? notes.length + 1 : 0);
  const fits = about
    .map(([label, text]) => (text === undefined ? label : labelled(label, text)))
    .filter((line) => line.length < room && (room -= line.length + 1));
  return [fits.map(bare).join('\n'), notes].filter(Boolean).join('\n\n');
}

// What to know before it is added, `mapped` being whether the place will be on the map. Once the comparison is archived there is nothing
// left to weigh up, only that this is no choice any more.
function warningsFor(comparison: Comparison, candidate: Candidate, members: Member[], mapped: boolean) {
  const { criteria, candidates, title, filed_at: filed } = comparison;
  if (filed)
    return [
      chosenOf(candidates).length
        ? t(
          '“{title}”已经选定，但是您仍然可以把它添加为旅行地点。',
          '“{title}” has already been decided, but you can still add this as a place in the trip.',
          { title },
        )
        : t(
          '“{title}”已经归档，但是您仍然可以把它添加为旅行地点。',
          '“{title}” is archived, but you can still add this as a place in the trip.',
          { title },
        ),
    ];
  const prices = criteria
    .filter(({ type, id }) => type === 'money' && id in candidate.values)
    .map(({ id }) => candidate.values[id] as Money);
  const oldest = Math.max(0, ...prices.map(({ at }) => (at ? daysSince(at) : 0)));
  const waiting = undecided(candidate, members).map(({ name }) => name);
  const against = members
    .filter(({ id }) => candidate.opinions.some((opinion) => opinion.user_id === id && opinion.score === 0))
    .map(({ name }) => name);
  const others = othersIn(candidates, candidate).map(({ name }) => name);
  return [
    prices.length > 0 &&
      (oldest
        ? t(
          '价格记录于 {n} 天前，请先到原网页核对。',
          'The price was recorded {n, plural, one {# day} other {# days}} ago. Check it on the site first.',
          { n: oldest },
        )
        : t('价格和空房可能变化，预订前请到原网页核对。', 'Prices and availability can change. Check them on the site before booking.')),
    !mapped &&
      t('缺少坐标：可以加入行程，但不会显示在地图上。', 'No coordinates: it can be added, but it will not show on the map.'),
    against.length > 0 && t('{names} 打了 0 分，表示不接受。', '{names} gave it a 0 (no).', { names: list(against) }),
    waiting.length > 0 && t('{names} 尚未打分。', 'Not scored yet by {names}.', { names: list(waiting) }),
    others.length > 0 &&
      t(
        '{names} 已在行程中，不会自动移除。',
        '{n, plural, one {{names} is already in the trip and stays there.} other {{names} are already in the trip and stay there.}}',
        { names: list(others), n: others.length },
      ),
  ].filter(Boolean) as string[];
}
const othersIn = (candidates: Candidate[], { id: own }: Candidate) =>
  candidates.filter(({ id, in_trip }) => id !== own && in_trip !== 'none');

// The places of the trip that may be this one. At most one is linked; without any, a new place is added.
function PlaceChoice({ places, value, onChange }: { places: Offered[]; value: number | null; onChange: (value: number | null) => void }) {
  const away = ({ distance }: Offered) =>
    distance !== null && (distance < 10 ? t('位置相同', 'same spot') : t('相距约 {n} 米', 'about {n} m away', { n: String(distance) }));
  return (
    <Section icon="map" title={t('你的旅行里可能已经添加了这个地点…', 'This place may already be in your trip…')}>
      <ul className="linkable">
        {places.map((place) => {
          const linked = place.id === value;
          const does = linked ? t('已关联', 'Linked') : tFor('button', '关联', 'Link');
          return (
            <li key={place.id} data-linked={linked || undefined}>
              <span>
                <b>{place.name}</b>
                <span className="sub">{[place.address, away(place)].filter(Boolean).join(' · ') || t('没有地址', 'No address')}</span>
              </span>
              <button
                type="button"
                className={`tool ${linked ? 'good' : 'quiet'}`}
                aria-pressed={linked}
                aria-label={
                  linked
                    ? t('已关联“{name}”', 'Linked: {name}', { name: place.name })
                    : t('关联“{name}”', 'Link: {name}', { name: place.name })
                }
                {...(linked && tip(t('取消关联', 'Remove link')))}
                onClick={() => onChange(linked ? null : place.id)}
              >
                <Icon name={linked ? 'check' : 'link'} />
                {does}
              </button>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

// Two windows: what to know about it and which place it is, left out where there is neither, and then what to add. `comparison` is live, so
// both go by its rules as soon as somebody archives it.
export function SelectDialog({
  trip,
  comparison,
  candidate: opened,
  members,
  onClose,
  onSaved,
  onChosen,
  onFile,
}: {
  trip: string;
  comparison: Comparison;
  candidate: Candidate;
  members: Member[];
  onClose: () => void;
  onSaved: () => Promise<unknown>;
  // Shows it off, and is done when that is over.
  onChosen: () => Promise<void>;
  // Archives the comparison once the candidate has been shown. What was added is only told where that fails.
  onFile: (added: { name: string; text: string }, shown?: Promise<void>) => Promise<boolean>;
}) {
  const candidate = comparison.candidates.find(({ id }) => id === opened.id) ?? opened;
  const type = bookingType(comparison.type);
  const { stay } = type;
  const filed = !!comparison.filed_at;
  const [before] = useState(filed);
  const [choices, setChoices] = useState<Choices | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const [days, setDays] = useState({ start: '', end: '' });
  const [problems, setProblems] = useState<Partial<typeof days>>({});
  const place = choices?.places.find(({ id }) => id === at);
  const warnings = warningsFor(comparison, candidate, scorers(comparison, members), candidate.lat !== null || !!place?.mapped);
  // Settled once it is known, so that no window comes up behind the one that is open. An archived one has a single thing to know, which
  // the second window can say as well.
  const [first, setFirst] = useState(!filed && warnings.length > 0);
  const [asking, setAsking] = useState(false);
  // One that has several in the trip, such as the restaurants of some days, goes on after this one.
  const [files, setFiles] = useState(!othersIn(comparison.candidates, candidate).length);
  const { busy, run } = useTask();
  const face = usePicture(trip, candidate.pictures[0]?.id);

  async function load() {
    const loaded = await get<Choices>('choices', trip, { candidate_id: candidate.id });
    const { start, end } = loaded.booked;
    setChoices(loaded);
    setDays({ start: String(start ?? ''), end: String(end ?? '') });
    return loaded;
  }
  useEffect(() => {
    void run(async () => {
      try {
        const { places, chosen } = await load();
        setAt(chosen);
        setFirst(first || places.length > 0);
        setAsking(!first && !places.length);
      } catch (error) {
        onClose();
        throw error;
      }
    });
  }, []);

  const some = addingFor(comparison, members);
  const books = !filed && !!choices?.can_book;
  const undated = books && choices.booked.undated;
  function check() {
    const [start, end] = [days.start, days.end].map((id) => choices!.days.findIndex((day) => String(day.id) === id));
    const found = {
      ...(start < 0 && { start: t('请选择入住日', 'Choose the check-in day') }),
      ...(end <= Math.max(0, start) && {
        end: end < 0 ? t('请选择退房日', 'Choose the check-out day') : t('退房日须晚于入住日', 'Check-out must be after check-in'),
      }),
    };
    setProblems(found);
    return !Object.keys(found).length;
  }
  function add(book: boolean) {
    if (book && undated && stay && !check()) return;
    void run(async () => {
      try {
        type Added = { already: boolean; kept?: boolean; left?: boolean };
        const { already, kept, left } = await post<Added>('select', trip, {
          candidate_id: candidate.id,
          place_id: at,
          choose: !filed,
          book,
          ...(book && undated && { start_day_id: Number(days.start) || null, end_day_id: Number(days.end) || null }),
          notes: notesFor(comparison, candidate).trim() || null,
          ...(book && some && { booking_notes: notesFor(comparison, candidate, some.line).trim() || null }),
        });
        const { name } = candidate;
        const added = filed
          ? t('{name} 已添加为旅行地点', '{name} was added as a place', { name })
          : t('{name} 已加入行程', '{name} was added to the trip', { name });
        const trouble = [
          kept &&
            t(
              '行程里另有这个地点的安排，可能是原来的日期，请到 TREK 中核对。',
              'The trip already has something else for this place, possibly on its earlier dates. Check it in TREK.',
            ),
          left &&
            t(
              '上次新建的地点“{name}”还在行程里，不需要的话请到 TREK 中删除。',
              'The place “{name}”, created last time, is still in the trip. If you do not need it, delete it in TREK.',
              { name: choices!.made ?? name },
            ),
        ].filter(Boolean);
        // Only what somebody has to do something about is told in full.
        const text = already
          ? t('该候选已在行程中', 'It was already in the trip')
          : trouble.length
            ? sentences([stopped(added), ...trouble])
            : added;
        onClose();
        const goes = files && !filed && !trouble.length;
        if (!goes) {
          const waits = files && !filed && t('核对前，这个对比先不归档。', 'This comparison will not be archived until you have checked.');
          notify(trouble.length ? 'error' : 'success', sentences([text, waits]));
        }
        await onSaved();
        const shown = already || filed ? undefined : onChosen();
        if (goes) await onFile({ name, text }, shown);
      } catch (error) {
        const code = error instanceof Refusal && error.code;
        // What was asked about has changed.
        if (code === 'stay_days' || code === 'no_booking') await load();
        if (code === 'place_gone') {
          const { places, chosen } = await load();
          setAt(chosen);
          setAsking(!places.length);
        }
        await onSaved();
        throw error;
      }
    });
  }

  const shared = {
    does: filed ? t('添加地点', 'Add place') : candidate.in_trip === 'partial' ? t('继续加入', 'Continue adding') : t('加入行程', 'Add to trip'),
    about: comparison.title,
    title: candidate.name,
    tile: face ? <img src={face} alt="" /> : <TypeIcon type={type} />,
    tint: type.color,
    saving: busy,
  };
  const options = (none: string): [string, string][] => [
    ['', none],
    ...(choices?.days ?? []).map((day): [string, string] => [String(day.id), dayName(day)]),
  ];
  const choose = tFor('day', '请选择', 'Choose');
  const told = warnings.length > 0 && (
    <ul className="warnings">
      {warnings.map((warning) => (
        <li key={warning}>{warning}</li>
      ))}
    </ul>
  );
  const ends = [
    ['start', t('入住', 'Check-in')],
    ['end', t('退房', 'Check-out')],
  ] as const;
  return (
    <>
      {first && (
        <Dialog {...shared} wide busy={!choices} action={shared.does} onSave={() => setAsking(true)} onClose={onClose}>
          {told}
          {!!choices?.places.length && <PlaceChoice places={choices.places} value={at} onChange={setAt} />}
        </Dialog>
      )}
      <Presence>
        {asking && choices && (
          <Dialog
            {...shared}
            asks
            action={books ? t('加入并创建预订', 'Add with booking') : place ? t('更新地点', 'Update place') : t('添加地点', 'Add place')}
            also={books ? { label: place ? t('只更新地点', 'Update place only') : t('只加地点', 'Place only'), run: () => add(false) } : undefined}
            onSave={() => add(books)}
            onClose={() => (first ? setAsking(false) : onClose())}
          >
            {filed && !(first && before) && told}
            <div>
              <p>
                {place
                  ? t('已关联“{name}”，会更新这个地点的信息。', 'Linked to “{name}”. Its details will be updated.', { name: place.name })
                  : choices.made
                    ? t(
                      '会继续用上次新建的“{name}”，不会再新建一个。',
                      '“{name}”, created last time, will be used again. No new place will be created.',
                      { name: choices.made },
                    )
                    : t('没有已关联的地点，将添加新的地点。', 'No place is linked, so a new one will be added.')}
              </p>
              {(place || some) && (
                <p className="sub">
                  {sentences([
                    place && t('只补上空着的内容，已有的不会改动。', 'Only empty fields are filled in. Everything else stays as it is.'),
                    some?.seen,
                  ])}
                </p>
              )}
            </div>
            {books && (
              <div>
                <p>{t('是否也需要 {app} 为您创建预订？', 'Should {app} create a booking for you as well?', { app: manifest.name })}</p>
                <p className="sub">
                  {sentences([
                    t('只记在 TREK 里，状态为“待确认”，不会向商家预订。', 'It is only noted in TREK, as “Pending”. Nothing is booked with the provider.'),
                    stay && !undated && t('住宿日期一并写入。', 'The dates of the stay are added too.'),
                    some?.written,
                  ])}
                </p>
              </div>
            )}
            {undated && (
              <div className="row">
                {stay ? (
                  ends.map(([end, label]) => (
                    <Field key={end} label={label} error={problems[end]}>
                      <Select
                        wrong={!!problems[end]}
                        value={days[end]}
                        options={options(choose)}
                        onChange={(day) => setDays({ ...days, [end]: day })}
                      />
                    </Field>
                  ))
                ) : (
                  <Field label={t('预订在哪一天', 'Day of the booking')}>
                    <Select
                      value={days.start}
                      options={options(t('还没定', 'Not set yet'))}
                      onChange={(start) => setDays({ ...days, start })}
                    />
                  </Field>
                )}
              </div>
            )}
            {!filed && <Tick label={t('加入行程后，把这个对比归档', 'Archive this comparison afterwards')} checked={files} onChange={setFiles} />}
          </Dialog>
        )}
      </Presence>
    </>
  );
}
