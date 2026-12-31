import { useContext, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { composing, Hanging, Icon, Input, Listed, matching, Phone, Presence, Sheet, useListing } from './ui';
import { offered, platformNamed, searchable, sourceKey, sourceName } from './platforms';
import { t, tFor } from './i18n';
import { LENGTHS } from '../shared/values.cjs';

// Bundled with the client, one file for each platform of the table that has a logo.
declare function require(file: string): string;
const logoOf = (id: string) => require(`./logos/${id}.webp`);

// The logo of a platform, or the room of one where the names beside it have theirs.
function Logo({ source, room }: { source: string; room?: boolean }) {
  const { id, logo } = platformNamed(source) ?? {};
  if (logo) return <img className="logo" data-plate={logo === 'plate' ? '' : undefined} src={logoOf(id!)} alt="" />;
  return room ? <i className="logo" /> : null;
}

// Where something comes from, with the logo of a platform that is known.
export const Site = ({ name }: { name: string }) => (
  <span className="site">
    <Logo source={name} />
    <span>{sourceName(name)}</span>
  </span>
);

// What the list of sources is made from.
export type Sources = Parameters<typeof offered>[0];

// A field for the site something was read on. It opens with the few that are likely, and typing searches all of them. Any other name is
// taken as it is typed.
type SourceProps = { label: string; sources: Sources; value: string; onChange: (value: string) => void };
export function SourceInput({ label, sources, value, onChange }: SourceProps) {
  const phone = useContext(Phone);
  const [open, setOpen] = useState(false);
  // What is searched for. What stands in the field when it is opened is an answer, not a search.
  const [wanted, setWanted] = useState('');
  // What was typed here stays as it is, also when it is the name of a platform in another language.
  const [typed, setTyped] = useState('');
  const box = useRef<HTMLSpanElement>(null);
  const drawn = <T extends { id: string }>(options: T[]) =>
    options.map((option) => ({ ...option, icon: <Logo source={option.id} room /> }));
  const likely = drawn(offered(sources));
  const all = drawn(searchable(sources));
  const found = wanted.trim() ? matching(all, wanted) : likely;
  // Marked however it was written.
  const chosen = found.find(({ id }) => value && sourceKey(id) === sourceKey(value))?.id;
  const pick = (name: string) => {
    onChange(name);
    setWanted('');
    setOpen(false);
    if (phone) box.current?.querySelector('button')?.focus();
  };
  const { list, keys, drives, setAt } = useListing({ options: found, value: chosen, label, open, onPick: pick });
  const shown = open && found.length > 0;
  if (phone)
    return (
      <span className="select source-field" ref={box}>
        <button
          type="button"
          role="combobox"
          className="trek-input"
          aria-label={label}
          aria-haspopup="dialog"
          aria-expanded={open}
          value={value}
          onClick={() => setOpen(true)}
        >
          {value ? <Site name={value} /> : <span className="sub">{t('选择或输入', 'Choose or type')}</span>}
        </button>
        <Icon name="down" />
        {createPortal(
          <Presence>
            {open && (
              <Sheet title={label} onClose={() => setOpen(false)}>
                <Listed
                  search
                  label={label}
                  options={[...likely, ...(value ? [{ id: '', text: t('不填写来源', 'No source'), icon: <Logo source="" room /> }] : [])]}
                  among={all}
                  own={(typed) => ({
                    id: typed,
                    text: tFor('site', '使用“{text}”', 'Use “{text}”', { text: typed }),
                    icon: <Icon name="plus" />,
                  })}
                  max={LENGTHS.source}
                  value={chosen ?? value}
                  onPick={pick}
                />
              </Sheet>
            )}
          </Presence>,
          box.current?.closest('dialog') ?? document.body,
        )}
      </span>
    );
  return (
    <span className="suggest source-field" ref={box}>
      <Logo source={value} />
      <Input
        kind="short"
        autoComplete="off"
        maxLength={LENGTHS.source}
        role="combobox"
        aria-label={label}
        aria-expanded={shown}
        aria-autocomplete="list"
        {...(shown && drives)}
        placeholder={t('选择或输入', 'Choose or type')}
        value={value === typed ? value : sourceName(value)}
        onChange={(text) => {
          setTyped(text);
          setAt(-1);
          setOpen(true);
          setWanted(text);
          onChange(text);
        }}
        onClick={() => {
          setWanted('');
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (shown) keys(event);
          else if (['ArrowDown', 'ArrowUp'].includes(event.key) && !composing(event)) {
            event.preventDefault();
            setWanted('');
            setOpen(true);
          }
        }}
      />
      {shown && (
        <Hanging className="listed sources" from={box} onClose={() => setOpen(false)}>
          {list}
        </Hanging>
      )}
    </span>
  );
}
