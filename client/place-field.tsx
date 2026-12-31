import { Fragment, useEffect, useRef, useState } from 'react';
import { composing, Field, Icon, Input, Section, tip, Words } from './ui';
import { isLink } from './shared-place';
import { language, t, typedNumber } from './i18n';
import { inNaver, pointOf } from './maps';
import { LENGTHS } from '../shared/values.cjs';
import { post, type FoundPlace } from './api';

type Name = 'address' | 'lat' | 'lng' | 'website' | 'phone' | 'email';
// What stayed as it was, with what the place chosen has instead.
export type Kept = Partial<Record<'address' | 'phone' | 'email', string>>;
// `naver`: what to look for there instead, where that is likely to help.
type Search = { places: FoundPlace[]; note: string; naver?: string; kept?: Kept };

const CREDITS = { trek: 'Overture Maps Foundation', osm: '© OpenStreetMap contributors', amap: '高德地图' };
const nameOf = (source: FoundPlace['source']) => ({ trek: 'TREK', osm: 'OpenStreetMap', amap: t('高德地图', '高德地图 Amap') })[source];

const typedPoint = ([lat, lng]: readonly [string, string]) => ({ lat: typedNumber(Number(lat)), lng: typedNumber(Number(lng)) });

// The search and the fields of TREK's own place form, PlaceFormModal.tsx and PlaceFormLocation.tsx in TREK 5.3.1.
export function PlaceField({
  trip,
  comparisonId,
  fields,
  problems,
  sought,
  onChange,
  onPick,
  onLink,
}: {
  trip: string;
  comparisonId: string;
  fields: Record<Name, string>;
  problems: Record<string, string>;
  // A place whose coordinates are still to be found.
  sought: { name: string } | null;
  onChange: (part: Partial<Record<Name, string>>) => void;
  onPick: (place: FoundPlace) => Kept;
  // A link was written by hand, and is complete.
  onLink: () => void;
}) {
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Search | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  // An answer counts only for what was asked last.
  const turn = useRef(0);
  const say = (note: string, places: FoundPlace[] = [], naver?: string) => setFound({ note, places, naver });
  const box = useRef<HTMLDivElement>(null);
  const put = useRef('');
  // It goes into the box, and is looked up when somebody says so.
  useEffect(() => {
    const last = put.current;
    put.current = sought?.name.slice(0, LENGTHS.query) ?? '';
    if (!sought) return setQuery((typed) => (typed === last ? '' : typed));
    turn.current += 1;
    setBusy(false);
    setQuery(put.current);
    setFound(null);
    box.current!.scrollIntoView({ block: 'nearest' });
  }, [sought]);
  // Only when asked to: everyone shares one allowance, so nothing is looked up while it is typed.
  async function search() {
    const text = query.trim();
    if (!text || busy) return;
    const point = pointOf(text);
    if (point) {
      onChange(typedPoint(point));
      setQuery('');
      return say(t('已填入坐标', 'Coordinates filled in'));
    }
    if (isLink(text))
      return say(t('此处按名称或地址搜索，链接请用“从链接解析”。', 'Search here by name or address. For a link, use “Fill in from a link”.'));
    const mine = ++turn.current;
    setBusy(true);
    try {
      const asked = { comparison_id: comparisonId, query: text, lang: language() };
      const { places, naver } = await post<{ places: FoundPlace[]; naver: boolean }>('search', trip, asked);
      if (mine !== turn.current) return;
      const none = t(
        '未找到“{text}”。可以换用当地语言的名称，或在下方手动填写纬度和经度。',
        'Nothing found for “{text}”. Try its local name, or enter latitude and longitude below.',
        { text },
      );
      say(places.length ? '' : none, places, naver ? text : undefined);
    } catch (error) {
      if (mine === turn.current) say((error as Error).message, [], /[\uac00-\ud7af]/.test(text) ? text : undefined);
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  }
  function pick(place: FoundPlace) {
    const kept = onPick(place);
    setQuery('');
    const note = t('已填入“{name}”的位置', 'Filled in the location of “{name}”', { name: place.name });
    const credit = place.source === 'trek' ? '' : ` · ${CREDITS[place.source]}`;
    setFound({ note: note + credit, places: [], kept });
    button.current!.focus();
  }
  const half = (name: 'lat' | 'lng', label: string, example: string) => (
    <Field label={label} error={problems[name]}>
      <Input
        autoComplete="off"
        placeholder={example}
        wrong={!!problems[name]}
        value={fields[name]}
        onChange={(value) => onChange({ [name]: value })}
        onPaste={(event) => {
          // Maps copy both as one.
          const point = pointOf(event.clipboardData.getData('text'));
          if (!point) return;
          event.preventDefault();
          onChange(typedPoint(point));
        }}
      />
    </Field>
  );
  const placeless = !fields.lat.trim() && !fields.lng.trim();
  const unplaced = fields.address.trim() && placeless;
  const waiting = !busy && !found && placeless && !!sought && query === put.current;
  const link = isLink(fields.website) ? fields.website.trim() : '';
  return (
    <Section icon="map" title={t('地点', 'Place')}>
      <div className="with-button" ref={box}>
        <Input
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          aria-label={t('搜索地点', 'Search places')}
          placeholder={t('搜索名称或地址', 'Search by name or address')}
          maxLength={LENGTHS.query}
          value={query}
          onChange={setQuery}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.metaKey || event.ctrlKey || composing(event)) return;
            // Here it searches; it does not save the form.
            event.preventDefault();
            void search();
          }}
        />
        <button
          type="button"
          ref={button}
          className="trek-btn trek-btn--secondary square"
          aria-label={t('搜索', 'Search')}
          {...tip(t('搜索', 'Search'))}
          aria-busy={busy}
          disabled={busy}
          onClick={() => void search()}
        >
          <Icon name="search" />
        </button>
      </div>
      <div className="outcome" role="status">
        {busy ? <span className="sub">{t('正在搜索…', 'Searching…')}</span> : found?.note && <span className="sub">{found.note}</span>}
        {waiting && (
          <span className="sub">
            {t('还缺坐标。请搜索，再从结果中选择。', 'Coordinates are missing. Search, then choose a result.')}
          </span>
        )}
        {waiting && (
          <button type="button" className="link" onClick={() => void search()}>
            {t('搜索“{text}”', 'Search for “{text}”', { text: query })}
          </button>
        )}
        {(Object.entries(found?.kept ?? {}) as [keyof Kept, string][]).map(([part, text]) => (
          <Fragment key={part}>
            <span className="sub">
              {{
                address: t('保留了原来的地址。', 'Kept the address you had.'),
                phone: t('保留了原来的电话。', 'Kept the phone number you had.'),
                email: t('保留了原来的邮箱。', 'Kept the email you had.'),
              }[part]}
            </span>
            <button
              type="button"
              className="link"
              onClick={() => {
                onChange({ [part]: text });
                const { [part]: _, ...kept } = found!.kept!;
                setFound({ ...found!, kept });
              }}
            >
              {t('改用“{text}”', 'Use “{text}”', { text })}
            </button>
          </Fragment>
        ))}
      </div>
      {!busy && !!found?.places.length && (
        <div className="found">
          <ul aria-label={t('搜索结果', 'Search results')}>
            {found.places.map((place, index) => (
              <li key={index}>
                <button type="button" onClick={() => pick(place)}>
                  <span>
                    <b>{place.name}</b>
                    <span className="sub">
                      {[place.local, place.address].filter(Boolean).join(' · ') || `${place.lat.toFixed(4)}, ${place.lng.toFixed(4)}`}
                    </span>
                  </span>
                  <span className="chip">{nameOf(place.source)}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="sub">{[...new Set(found.places.map(({ source }) => CREDITS[source]))].join(' · ')}</p>
        </div>
      )}
      {!busy && found?.naver && (
        <div className="outcome">
          <button type="button" className="link" onClick={() => window.trek.openExternal(inNaver(found.naver!))}>
            {t('在 NAVER 地图中查找', 'Look it up in NAVER Map')}
            <Icon name="open" />
          </button>
        </div>
      )}
      <Field
        label={t('地址', 'Address')}
        part="address"
        hint={
          unplaced && !waiting
            ? t(
                '尚无坐标，加入行程后不会显示在地图上。可以搜索后选择，或填写纬度和经度。',
                'No coordinates yet, so the place will not show on the map. Search and choose a result, or enter latitude and longitude.',
              )
            : undefined
        }
      >
        <Words max={LENGTHS.address} value={fields.address} onChange={(value) => onChange({ address: value })} />
      </Field>
      <div className="row halves" data-part="coordinates">
        {half('lat', t('纬度', 'Latitude'), typedNumber(43.1))}
        {half('lng', t('经度', 'Longitude'), typedNumber(141.4))}
      </div>
      <Field label={t('链接', 'Link')} part="website" error={problems.website}>
        <span className="with-button">
          <Input
            kind="link"
            wrong={!!problems.website}
            placeholder="https://"
            value={fields.website}
            onChange={(value) => onChange({ website: value })}
            onBlur={onLink}
          />
          {link && (
            <button
              type="button"
              className="trek-btn trek-btn--secondary square"
              aria-label={t('打开链接', 'Open the link')}
              {...tip(t('打开链接', 'Open the link'))}
              onClick={() => window.trek.openExternal(link)}
            >
              <Icon name="open" />
            </button>
          )}
        </span>
      </Field>
      <div className="row">
        {(
          [
            ['phone', t('电话', 'Phone')],
            ['email', t('邮箱', 'Email')],
          ] as const
        ).map(([name, label]) => (
          <Field key={name} label={label} part={name} error={problems[name]}>
            <Input
              kind={name}
              autoComplete="off"
              autoCapitalize="none"
              wrong={!!problems[name]}
              value={fields[name]}
              onChange={(value) => onChange({ [name]: value })}
            />
          </Field>
        ))}
      </div>
    </Section>
  );
}
