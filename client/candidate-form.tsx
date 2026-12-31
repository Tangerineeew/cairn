import { useRef, useState, type CSSProperties } from 'react';
import { type Bounds, Dates, Dialog, Field, notify, outside, Section, Time, useTask } from './ui';
import type { Sources } from './source';
import { currenciesFrom, draftOf, linkProblem, problemOf, sourcesFrom, ValueInput, valueOf, type Problem } from './values';
import { LinkReader, type Reading } from './link-reader';
import { isLink, ledTo, type Shared } from './shared-place';
import { PlaceField, type Kept } from './place-field';
import { entriesOf, HoursField, hoursProblems, weekOf } from './hours';
import { longest, runsOf } from './derive';
import { NotesField } from './notes';
import { fromDataUrl } from './image';
import { imagesIn, PictureField, usePictures } from './picture-field';
import { usePicture } from './pictures';
import { post, type Candidate, type Comparison, type Criterion, type FoundPlace, type Rates, type ReadResult, type Value } from './api';
import { checkEmail, checkPhone, LENGTHS } from '../shared/values.cjs';
import { asNumber, date, list, quoted, t, typedNumber } from './i18n';
import { regionOf } from './regions';
import { isMap, isShort, platformOf } from '../shared/platforms.cjs';
import { siteName } from './platforms';
import { isShared } from '../shared/lines.cjs';
import { criterionName, said, stayClocks, TypeIcon } from './booking-type';
import { flushSync } from 'react-dom';
import { bookingType, momentOf, momentsFit, partsOf } from '../shared/booking-types.cjs';

type Texts = Record<
  | 'name'
  | 'website'
  | 'address'
  | 'phone'
  | 'email'
  | 'notes'
  | 'check_in'
  | 'check_in_end'
  | 'check_out'
  | 'date'
  | 'time'
  | 'end_date'
  | 'end_time',
  string
>;
// The fields as TREK has them, which puts a date and a time into one. As in its own form, an end without a date is on the first day.
function sent({ name, website, address, phone, email, notes, check_in, check_in_end, check_out, date, time, end_date, end_time }: Texts) {
  const plain = { name, website, address, phone, email, notes, check_in, check_in_end, check_out };
  return {
    ...(Object.fromEntries(Object.entries(plain).map(([key, text]) => [key, text.trim() || null])) as Record<
      keyof typeof plain,
      string | null
    >),
    reservation_time: momentOf(date, time),
    reservation_end_time: momentOf(end_date || (end_time && date), end_time),
  };
}

const degrees = (value?: number | null) => (value == null ? '' : typedNumber(value));

export function CandidateForm({
  trip,
  comparison: live,
  candidate,
  days,
  at,
  rates,
  phone,
  onArchive,
  onClose,
  onSaved,
}: {
  trip: string;
  comparison: Comparison;
  candidate: Candidate | null;
  days: Bounds;
  // What it was opened to change: a criterion, a picture, or one of the parts named below.
  at?: string;
  rates: Rates;
  phone: boolean;
  // Not for one that is new or already archived.
  onArchive?: () => void;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  // What the form was opened with. It stays the same while it is filled in, whatever others change.
  const [comparison] = useState(live);
  const booking = bookingType(comparison.type);
  const currencies = currenciesFrom(rates, comparison);
  const draft = (criterion: Criterion, value?: Value) => draftOf(criterion, value, comparison, currencies[0].id);
  const [from, to] = [candidate?.reservation_time, candidate?.reservation_end_time].map((at) => partsOf(at ?? null));
  const initial = () => ({
    fields: {
      name: candidate?.name ?? '',
      website: candidate?.website ?? '',
      address: candidate?.address ?? '',
      phone: candidate?.phone ?? '',
      email: candidate?.email ?? '',
      notes: candidate?.notes ?? '',
      check_in: candidate?.check_in ?? '',
      check_in_end: candidate?.check_in_end ?? '',
      check_out: candidate?.check_out ?? '',
      date: from.date ?? '',
      time: from.time ?? '',
      end_date: to.date ?? '',
      end_time: to.time ?? '',
      lat: degrees(candidate?.lat),
      lng: degrees(candidate?.lng),
    },
    drafts: Object.fromEntries(
      comparison.criteria.map((criterion) => [criterion.id, draft(criterion, candidate?.values[criterion.id])]),
    ),
    hours: entriesOf(candidate?.opening_hours ?? null),
    // What came from a page: fields, and the `score` and `source` of a rating. What a person changes is theirs from then on.
    read: [] as string[],
  });
  const [form, setForm] = useState(initial);
  // What the server has, which is what a change is told from.
  const [first, setFirst] = useState(form);
  const saved = useRef(candidate?.id);
  const pictures = usePictures(trip, candidate);
  const [problems, setProblems] = useState<Record<string, string>>({});
  // Of the criteria, by their ids.
  const [unfit, setUnfit] = useState<Record<string, Problem>>({});
  const { fields, drafts } = form;
  type Fields = typeof fields;
  const [found, setFound] = useState<Reading['found']>(null);
  const [reading, setReading] = useState(false);
  const [pulled, setPulled] = useState(false);
  // What to search for, when a map gave a place without its coordinates.
  const [sought, setSought] = useState<{ name: string } | null>(null);
  const { busy, run } = useTask();
  // What the form holds by now, for what comes back later.
  const now = useRef(form);
  now.current = form;
  const change = (part: Partial<Fields>) =>
    setForm((old) => ({
      ...old,
      fields: { ...old.fields, ...part },
      read: old.read.filter((name) => !(name in part)),
    }));
  const put = (name: keyof Fields, value: string) => change({ [name]: value });

  const [rated, price] = (['rating', 'money'] as const).map((wanted) => comparison.criteria.find(({ type }) => type === wanted));
  const others = comparison.candidates.filter(({ id }) => id !== candidate?.id);
  // By the candidate as it is typed, so a link or a place changes what is offered at once.
  const sources: Sources = {
    link: isLink(fields.website) ? fields.website.trim() : null,
    used: sourcesFrom({ ...comparison, candidates: others }),
    region: regionOf({ lat: asNumber(fields.lat), lng: asNumber(fields.lng), words: fields.name + fields.address }, others, rates.base),
    type: comparison.type,
  };

  // What a page has to say, part by part: which fields it fills, or what `of` a criterion.
  type Part = { key: string; label: string; fields?: Partial<Fields>; of?: string; draft?: Record<string, string> };
  function pageParts(url: string, page?: ReadResult): Part[] {
    const rating = page?.rating && rated ? draft(rated, { ...page.rating, source: null }) : null;
    const all: Part[] = [
      { key: 'name', label: t('名称', 'Name'), fields: { name: page?.name ?? '' } },
      { key: 'address', label: t('地址', 'Address'), fields: { address: page?.address ?? '' } },
      { key: 'lat', label: t('坐标', 'Coordinates'), fields: { lat: degrees(page?.lat), lng: degrees(page?.lng) } },
      { key: 'phone', label: t('电话', 'Phone'), fields: { phone: page?.phone ?? '' } },
      { key: 'email', label: t('邮箱', 'Email'), fields: { email: page?.email ?? '' } },
      { key: 'website', label: t('链接', 'Link'), fields: { website: url } },
    ];
    if (rated && rating) {
      const { score, max, count } = rating;
      all.push({ key: `${rated.id}:score`, label: criterionName(rated), of: rated.id, draft: { score, max, count } });
    }
    const site = { source: url && siteName(url) };
    // Nothing is sold on a map, and it is only known to be where a rating is from if it gave one.
    const map = !!url && isMap(url);
    if (rated && (!map || rating))
      all.push({ key: `${rated.id}:source`, label: t('评分来源', 'Rating source'), of: rated.id, draft: site });
    if (price && !map) all.push({ key: `${price.id}:source`, label: t('价格来源', 'Price source'), of: price.id, draft: site });
    return all.filter((part) => Object.values(part.fields ?? part.draft!).some(Boolean));
  }
  // What the form has where a part would go.
  const there = ({ fields: names, of, draft }: Part) =>
    names
      ? Object.keys(names).map((name) => now.current.fields[name as keyof Fields])
      : Object.keys(draft!).map((name) => now.current.drafts[of!][name]);
  const isGap = (part: Part) => !there(part).some(Boolean);
  // A site goes with its score, so without another score there is no other site. A page has no price, so that of a price is never another.
  const differs = (part: Part, _at: number, all: Part[]) => {
    const alone = part.key.endsWith(':source') && !(part.of === rated?.id && all.some(({ key }) => key.endsWith(':score')));
    return !isGap(part) && !alone && there(part).join('\n') !== Object.values(part.fields ?? part.draft!).join('\n');
  };
  function take(parts: Part[]) {
    setForm((old) => ({
      ...old,
      fields: Object.assign({ ...old.fields }, ...parts.map((part) => part.fields)),
      drafts: parts.reduce((all, { of, draft }) => (of ? { ...all, [of]: { ...all[of], ...draft } } : all), old.drafts),
      read: [...new Set([...old.read, ...parts.flatMap(({ key, fields: names }) => (names ? Object.keys(names) : [key]))])],
    }));
  }

  // A page fills the gaps only: what an earlier one left was cleared before this one was asked. Where it differs from what is there, the
  // person is asked, and about the link apart: that one is known even where nothing could be read.
  function conclude(url: string, known: Part[], outcome: { page: ReadResult } | { problem: string }, shared?: Shared) {
    const page = 'page' in outcome ? outcome.page : undefined;
    const placed = !!page && (!!page.name || !!page.address || page.lat !== null);
    const good = !!page && !page.failed && !!page.platform && (page.platform !== 'share' || placed);
    const site = url && siteName(url);
    const told = !!shared && page?.platform === 'share';
    const map = !!url && isMap(url);
    const parts = pageParts(url, page);
    const rest = (link: boolean) => pageParts(url, page).filter(differs).filter(({ key }) => (key === 'website') === link);
    const gaps = parts.filter(isGap);
    const [differing, relinked] = [rest(false), rest(true).length > 0];
    take(gaps);
    const drawn = !!page?.image && !pictures.chosen();
    try {
      if (drawn) void pictures.add([fromDataUrl(page.image!)], true);
    } catch {
      // The form is complete without one.
    }
    const read: [string, unknown][] = [
      [t('名称', 'Name'), page?.name],
      [t('地址', 'Address'), page?.address],
      [t('坐标', 'Coordinates'), page?.lat != null],
      ...(rated ? [[criterionName(rated), page?.rating] as [string, unknown]] : []),
      [t('图片', 'Pictures'), page?.image],
      // Few have these, so nobody is told where they are missing.
      ...(page?.phone ? [[t('电话', 'Phone'), true] as [string, unknown]] : []),
      ...(page?.email ? [[t('邮箱', 'Email'), true] as [string, unknown]] : []),
    ];
    const count = read.filter(([, value]) => value).length;
    // Only what is still to be filled in is worth a word.
    const { fields, drafts } = now.current;
    const held = [fields.name, fields.address, fields.lat, ...(rated ? [drafts[rated.id].score] : []), pictures.chosen()];
    const missing = read.filter(([, value], index) => !value && !held[index]).map(([label]) => label);
    const same = !gaps.length && !differing.length && !drawn;
    const lacking = !fields.lat.trim() && !fields.lng.trim() && page?.lat == null;
    // A map that told nothing can still be made up for with the name that is there.
    const seek = lacking && (told || (map && !good)) ? page?.name || fields.name.trim() : '';
    if (seek) setSought({ name: seek });
    const notes = told ? [
      shared.doubt === 'shifted' &&
        t(
          'Google 地图在中国大陆的坐标可能偏移几百米，请核对。',
          'In mainland China, coordinates from Google Maps can be a few hundred meters off. Check them.',
        ),
      good && same && t('内容与已填写的相同。', 'This matches what you already have.'),
    ] : [
      good && missing.length > 0 && t('没有读到：{names}。', 'Not found: {names}.', { names: list(missing) }),
      good && !!page.image && !drawn && t('保留了原来的图片。', 'Kept the pictures you had.'),
      good && same && t('读到的内容与已填写的相同。', 'Everything found matches what you already have.'),
    ];
    const got = read.filter(([, value]) => value).map(([label]) => label);
    // Chinese has a space only next to Latin letters, so its sentences have the site as `named`.
    const sites = { site, named: site.replace(/^(?=\w)|(?<=\w)$/g, ' ') };
    const search = map && lacking;
    const taken = shared?.text
      ? t('已从分享文字取得{names}', 'From the shared text: {names}', { names: list(got) })
      : t('已从链接取得{names}', 'From the link: {names}', { names: list(got) });
    // Why the coordinates of a link are not taken, and what to do instead.
    function doubted() {
      if (!told) return '';
      if (shared.doubt === 'far')
        return lacking
          ? t('链接里的坐标超出范围，请在“地点”中搜索', 'The coordinates in the link are out of range. Search under “Place” instead')
          : t('链接里的坐标超出范围，保留了原来的坐标', 'The coordinates in the link are out of range. Your coordinates were kept');
      if (shared.doubt !== 'centre') return '';
      return lacking
        ? t('链接里只有地图中心，请在“地点”中搜索', 'The link only gives the center of the map. Search under “Place” instead')
        : t('链接里只有地图中心，保留了原来的坐标', 'The link only gives the center of the map. Your coordinates were kept');
    }
    // What came of it and what to do next, in one sentence.
    function outcomeText() {
      if ('problem' in outcome) return outcome.problem;
      if (good && !told)
        return t('已从{named}读取 {n} 项', 'Read {n, plural, one {# detail} other {# details}} from {site}', { ...sites, n: count });
      const doubt = doubted();
      if (good) {
        if (doubt) return t('{taken}，但{doubt}', '{taken}. {doubt}', { taken, doubt });
        return lacking ? t('{taken}，坐标请在“地点”中搜索', '{taken}. For coordinates, search under “Place”', { taken }) : taken;
      }
      if (doubt) return doubt;
      if (map && platformOf(url)?.id === 'naver')
        return t('NAVER Map 暂时不提供坐标，请在“地点”中搜索', 'NAVER Map does not provide coordinates for now. Search under “Place” instead');
      if (told)
        return search
          ? t('这个{named}链接不含地点信息，请在“地点”中搜索', 'This {site} link does not say which place it is. Search under “Place” instead', sites)
          : t('这个{named}链接不含地点信息，请手动填写', 'This {site} link does not say which place it is. Fill in the form by hand', sites);
      if (page!.failed)
        return search
          ? t('未能读取这个{named}链接，请在“地点”中搜索', 'This {site} link could not be read. Search under “Place” instead', sites)
          : t('未能读取这个{named}链接，请手动填写', 'This {site} link could not be read. Fill in the form by hand', sites);
      return search
        ? t('不支持自动读取这个{named}链接，请在“地点”中搜索', 'This {site} link cannot be read automatically. Search under “Place” instead', sites)
        : t('不支持自动读取这个{named}链接，请手动填写', 'This {site} link cannot be read automatically. Fill in the form by hand', sites);
    }
    const offer = (key: string, text: string, action: string) => ({
      text,
      action,
      run: () => {
        take(rest(key === 'link'));
        setFound((old) => old && { ...old, offers: old.offers.filter((one) => one.action !== action) });
      },
    });
    const names = list(differing.map(({ label }) => label));
    // Only what the page itself had. That its link and its site went in along with it is no news.
    const fresh = gaps.filter(({ key }) => !known.some((one) => one.key === key));
    const filled = [...fresh.map(({ label }) => label), ...(drawn ? [t('图片', 'Pictures')] : [])];
    const kept = told
      ? t('已填写的{names}与分享的不同，未改动。', 'Not changed, because what was shared is different: {names}.', { names })
      : t('已填写的{names}与网页不同，未改动。', 'Not changed, because the web page is different: {names}.', { names });
    const instead = told ? t('改用分享的内容', 'Use what was shared instead') : t('改用网页内容', 'Use the web page instead');
    setFound({
      good,
      text: outcomeText(),
      placed: lacking && (told || (map && page)) ? (good ? taken : '') : undefined,
      // The words above say it already, unless some of it was there before.
      filled: told && filled.length === got.length ? [] : filled,
      notes: notes.filter((note) => typeof note === 'string'),
      offers: [
        ...(names ? [offer('page', kept, instead)] : []),
        ...(relinked ? [offer('link', t('保留了原来的链接。', 'Kept the link you had.'), t('改用这个链接', 'Use this link'))] : []),
      ],
    });
    // It makes way for what it filled in, unless there is something left to decide or to read.
    if (good && !names && !relinked) setPulled(false);
  }

  // Only the page asked for last is waited for; an answer for an earlier one comes too late.
  const turn = useRef(0);
  async function readPage(url: string, clip?: ReadResult, shared?: Shared) {
    const mine = ++turn.current;
    setFound(null);
    setSought(null);
    setReading(true);
    pictures.dropRead();
    // At once, as nothing below may see what the last page left.
    flushSync(() =>
      setForm((old) => {
        const cleared = Object.fromEntries(old.read.filter((name) => name in old.fields).map((name) => [name, '']));
        const emptied = Object.entries(old.drafts).map(([id, draft]) => [
          id,
          {
            ...draft,
            ...(old.read.includes(`${id}:score`) && { score: '', max: '', count: '' }),
            ...(old.read.includes(`${id}:source`) && { source: '' }),
          },
        ]);
        return { ...old, fields: { ...old.fields, ...cleared }, drafts: Object.fromEntries(emptied), read: [] };
      }),
    );
    // The link and its site are known whatever comes of the page.
    const known = pageParts(url).filter(isGap);
    take(known);
    // What was shared stands in for a page that is not read: that of a map never is, only where a short link leads; another may not be
    // readable.
    const say = (one: Shared): ReadResult => ({ ...one, platform: 'share', site: '' });
    const told = shared && say(shared);
    const instead = shared?.name ? told : undefined;
    try {
      const page = clip ?? (told && (!url || (isMap(url) && !isShort(url))) ? told : await post<ReadResult>('read', trip, { url }));
      if (mine !== turn.current) return;
      const led = shared && page.target ? ledTo(shared, page.target) : shared;
      conclude(url, known, { page: led !== shared ? say(led!) : page.failed || !page.platform ? (instead ?? page) : page }, led);
    } catch (error) {
      if (mine === turn.current) conclude(url, known, instead ? { page: instead } : { problem: (error as Error).message }, shared);
    } finally {
      if (mine === turn.current) setReading(false);
    }
  }
  // A link written by hand names the site of a rating and of a price that have none.
  function nameSite() {
    if (!isLink(fields.website)) return;
    take(pageParts(fields.website.trim()).filter((part) => part.of && (isGap(part) || form.read.includes(part.key))));
  }

  // The place is what was searched for, so it goes in as it is; the name only where there is none. What somebody wrote or shared stays
  // until told otherwise, which is the answer: an address that was shared is that of the place itself, and so is any phone or email but
  // those of the place chosen before.
  const picked = useRef({ phone: '', email: '' });
  function settle({ name, address, lat, lng, phone, email }: FoundPlace) {
    const kept: Kept = {};
    if (sought && address && fields.address.trim() && address !== fields.address.trim()) kept.address = address;
    const contact: Partial<typeof picked.current> = {};
    for (const [part, text] of Object.entries({ phone, email }) as ['phone' | 'email', string][]) {
      const mine = fields[part].trim();
      if (!mine || mine === picked.current[part]) contact[part] = text;
      else if (text && text !== mine) kept[part] = text;
    }
    picked.current = { phone, email };
    change({
      lat: degrees(lat),
      lng: degrees(lng),
      ...(address && !kept.address && { address }),
      ...(!fields.name.trim() && { name }),
      ...contact,
    });
    return kept;
  }

  // Pictures may be pasted or dropped anywhere on the form.
  function drop(event: React.ClipboardEvent | React.DragEvent, list: DataTransfer) {
    const images = imagesIn(list);
    if (!images.length) return;
    event.preventDefault();
    if (!busy) void pictures.add(images);
  }

  function check() {
    const found: Record<string, string> = {};
    if (!fields.name.trim()) found.name = t('请填写名称', 'Give it a name');
    const badLink = fields.website.trim() && linkProblem(fields.website);
    if (badLink) found.website = badLink;
    if (fields.phone.trim() && !checkPhone(fields.phone)) found.phone = t(
      '最多 {max} 个字符',
      'At most {max} characters',
      { max: LENGTHS.phone },
    );
    if (fields.email.trim() && !checkEmail(fields.email))
      found.email = t('请填写完整的邮箱，例如 name@example.com', 'Enter a full email address, such as name@example.com');
    if (fields.lat.trim() || fields.lng.trim())
      for (const [name, most] of [['lat', 90], ['lng', 180]] as const)
        if (Math.abs(asNumber(fields[name]) ?? Infinity) > most)
          found[name] = fields[name].trim()
            ? t('请填写 -{most} 到 {most}', 'Enter a number from -{most} to {most}', { most })
            : t('请同时填写纬度和经度', 'Enter both latitude and longitude');
    for (const name of ['date', 'end_date'] as const)
      if (fields[name] !== first.fields[name]) Object.assign(found, outside(name, fields[name], days));
    const [mine, before] = [sent(fields), sent(first.fields)];
    const moved = (['reservation_time', 'reservation_end_time'] as const).some((name) => mine[name] !== before[name]);
    if (moved && !momentsFit(mine, comparison)) {
      const timed = !!fields.end_time;
      found[timed ? 'end_time' : 'end_date'] = timed
        ? t('须晚于开始时间，跨夜时请填写结束日期', 'Must be after the start. If it ends the next day, add an end date')
        : t('结束日期不能早于开始日期', 'The end date cannot be before the start date');
    }
    if (booking.hours) Object.assign(found, hoursProblems(form.hours));
    const bad: Record<string, Problem> = {};
    for (const criterion of comparison.criteria.filter(isChanged)) {
      const problem = problemOf(criterion, drafts[criterion.id], booking, form.read.includes(`${criterion.id}:source`));
      if (problem) bad[criterion.id] = problem;
    }
    setUnfit(bad);
    const wrong = Object.keys({ ...found, ...bad }).length > 0;
    setProblems(found);
    return !wrong;
  }

  const isChanged = ({ id }: Criterion) => JSON.stringify(drafts[id]) !== JSON.stringify(first.drafts[id]);
  const hoursChanged = JSON.stringify(weekOf(form.hours)) !== JSON.stringify(weekOf(first.hours));
  // Only what changed is sent, so someone else's edit to another field survives. The answer names what no longer has a place.
  async function saveFields() {
    const id = saved.current;
    const fits = ({ id, type }: Criterion) => live.criteria.some((one) => one.id === id && one.type === type);
    const values: Record<string, Value | null> = {};
    for (const criterion of comparison.criteria.filter((one) => fits(one) && (!id || isChanged(one)))) {
      const value = valueOf(criterion, drafts[criterion.id]);
      if (value !== null || id) values[criterion.id] = value;
    }
    const placeless = (unsaved: string[]) =>
      comparison.criteria
        .filter((one) => isChanged(one) && valueOf(one, drafts[one.id]) !== null && (!fits(one) || unsaved.includes(one.id)))
        .map(criterionName);
    const body: Record<string, unknown> = {};
    const [mine, before] = [sent(fields), sent(first.fields)];
    for (const name of Object.keys(mine) as (keyof typeof mine)[])
      if (!id || mine[name] !== before[name]) body[name] = mine[name];
    if (!id || fields.lat !== first.fields.lat || fields.lng !== first.fields.lng)
      Object.assign(body, { lat: asNumber(fields.lat), lng: asNumber(fields.lng) });
    if (hoursChanged) body.opening_hours = weekOf(form.hours);
    if (id && !Object.keys(body).length && !Object.keys(values).length) return placeless([]);
    const answer = await post<{ id: string; unsaved: string[] }>('save-candidate', trip, {
      ...(id ? { id } : { comparison_id: comparison.id }),
      ...body,
      values,
    });
    saved.current = answer.id;
    setFirst(form);
    return placeless(answer.unsaved);
  }

  const save = () =>
    check() &&
    run(async () => {
      const placeless = await saveFields();
      // The candidate is there from now on, whatever becomes of its pictures.
      const all = await pictures.send(saved.current!);
      await onSaved();
      if (placeless.length)
        notify(
          'error',
          t(
            '{quoted}已被其他成员删除或更改类型，填写的内容未保存。',
            'Another member deleted these criteria or changed their type, so what you entered was not saved: {names}.',
            { quoted: list(placeless.map(quoted)), names: list(placeless) },
          ),
        );
      if (all) onClose();
    });
  const retry = (key: string) =>
    run(async () => {
      await pictures.send(saved.current!, key);
      await onSaved();
    });

  // Beside opening hours, the time it is booked for says so.
  const booked = booking.hours;
  const times: [keyof Fields, string][] = booking.stay
    ? stayClocks()
    : [
        ['time', booked ? said(booked.time, 'booked for') : t('开始时间', 'Start time')],
        ['end_time', t('结束时间', 'End time')],
      ];
  const inputOf = (criterion: Criterion) => (
    <ValueInput
      key={criterion.id}
      criterion={criterion}
      draft={drafts[criterion.id]}
      booking={booking}
      currencies={currencies}
      sources={sources}
      near={comparison.date_from ?? undefined}
      problem={unfit[criterion.id]}
      onChange={(typed) =>
        setForm((old) => ({
          ...old,
          drafts: { ...old.drafts, [criterion.id]: { ...old.drafts[criterion.id], ...typed } },
          read: old.read.filter((part) => part !== `${criterion.id}:${'source' in typed ? 'source' : 'score'}`),
        }))
      }
    />
  );
  // As they are when the form opens, so that nothing moves under the hand while it is filled in.
  const [runs] = useState(() => runsOf(comparison.criteria, comparison.candidates));
  // Somebody put criteria side by side here, so the names stand above everywhere and the lines share their columns.
  const arranged = comparison.criteria.some(({ line }) => isShared(line));
  const cellOf = (criterion: Criterion) => (
    <div key={criterion.id}>
      {inputOf(criterion)}
      {/* As wide as the words that were there when the form opened, so a long text has a line of its own where there is little room. */}
      {criterion.type === 'text' && <i data-text={first.drafts[criterion.id].value} aria-hidden="true" />}
    </div>
  );
  const uploading = pictures.tiles.filter(({ state }) => state === 'sending' || state === 'waiting').length;
  const cover = pictures.tiles[0];
  const stored = usePicture(trip, cover?.file ? undefined : cover?.id);
  const face = cover?.file?.thumb ?? stored;
  // Said until there are some, wherever they come from.
  const located = fields.lat.trim() || fields.lng.trim();
  const told = found && { ...found, text: (located ? found.placed : undefined) ?? found.text };
  return (
    <Dialog
      wide
      at={at}
      does={candidate ? t('编辑候选', 'Edit candidate') : t('添加候选', 'Add a candidate')}
      about={comparison.title}
      tile={face ? <img src={face} alt="" /> : <TypeIcon type={booking} />}
      tint={booking.color}
      name={{
        value: fields.name,
        onChange: (value) => put('name', value),
        placeholder: t('{type}名称', 'Name ({type})', { type: said(booking.name, 'type') }),
        max: LENGTHS.name,
        error: problems.name,
        first: !candidate,
      }}
      guard={hoursChanged || JSON.stringify([fields, drafts]) !== JSON.stringify([first.fields, first.drafts]) || pictures.changed}
      busy={reading || pictures.reading}
      saving={busy}
      extra={busy && uploading > 0 && t('正在上传图片，还剩 {n} 张', 'Uploading pictures, {n} to go', { n: uploading })}
      aside={
        onArchive && { label: t('归档', 'Archive'), icon: 'archive', leaves: true, run: onArchive }
      }
      action={candidate ? t('保存', 'Save') : t('添加', 'Add')}
      drawer={{
        open: pulled,
        close: () => setPulled(false),
        content: (
          <LinkReader
            link={fields.website}
            phone={phone}
            open={pulled}
            onOpen={setPulled}
            reading={{
              busy: reading,
              found: told,
              read: (url, from) => void readPage(url, from?.clip, from?.shared),
              refuse: (text) => setFound({ good: false, text, filled: [], notes: [], offers: [] }),
            }}
          />
        ),
      }}
      onSave={save}
      onClose={onClose}
    >
      <div
        className="parts-of"
        onPaste={(event) => drop(event, event.clipboardData)}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => drop(event, event.dataTransfer)}
      >
        <PlaceField
          {...{ trip, fields, problems, sought }}
          comparisonId={comparison.id}
          onChange={change}
          onPick={settle}
          onLink={nameSite}
        />
        <PictureField {...{ trip, comparison, pictures, busy }} onRetry={(key) => void retry(key)} />
        <Section icon="clock" title={t('时间', 'Times')} part="times">
          {booking.hours && (
            <HoursField
              entries={form.hours}
              meals={booking.hours.meals}
              problems={problems}
              onChange={(hours) => setForm((old) => ({ ...old, hours }))}
            />
          )}
          <div className={booking.hours ? 'row apart' : 'row'}>
            {!booking.stay && (
              <Dates
                trip={days}
                near={comparison.date_from ?? undefined}
                ends={[
                  {
                    label: booked ? said(booked.date, 'booked for') : t('日期', 'Date'),
                    value: fields.date,
                    wrong: problems.date,
                    onChange: (day) => put('date', day),
                  },
                  {
                    label: t('结束日期', 'End date'),
                    value: fields.end_date,
                    wrong: problems.end_date,
                    onChange: (day) => put('end_date', day),
                  },
                ]}
              />
            )}
            {times.map(([name, label]) => (
              <Field key={name} label={label} error={problems[name]}>
                <Time label={label} wrong={!!problems[name]} value={fields[name]} onChange={(time) => put(name, time)} />
              </Field>
            ))}
          </div>
          {!booking.stay && !fields.date && comparison.date_from && (
            <p className="sub">
              {t(
                '未填写日期时，按对比的 {date}',
                'If you leave the date empty, the comparison\'s date applies: {date}',
                { date: date(comparison.date_from) },
              )}
            </p>
          )}
        </Section>
        {runs.length > 0 && (
          <Section icon="criteria" title={t('比较项', 'Criteria')}>
            <div
              className={arranged ? 'props above' : 'props'}
              style={{ '--letters': longest(comparison.criteria.map(criterionName)) } as CSSProperties}
            >
              {runs.map(({ kind, criteria }) =>
                kind === 'whole' ? (
                  criteria.map(inputOf)
                ) : arranged && kind !== 'ticks' ? (
                  <div key={criteria[0].id} className="beside" style={{ '--of': criteria.length } as CSSProperties}>
                    {criteria.map(cellOf)}
                  </div>
                ) : (
                  <div key={criteria[0].id} className={kind}>{criteria.map(inputOf)}</div>
                ),
              )}
            </div>
          </Section>
        )}
        <Section icon="note" title={t('备注', 'Notes')} part="notes">
          <NotesField
            bare={phone}
            aria-label={t('备注', 'Notes')}
            maxLength={LENGTHS.notes}
            placeholder={t('例如：需要爬坡，但有山景', 'For example: uphill, but with a mountain view')}
            value={fields.notes}
            onChange={(value) => put('notes', value)}
          />
        </Section>
      </div>
    </Dialog>
  );
}
