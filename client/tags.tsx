import { useState, type ComponentProps, type CSSProperties, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { composing } from './ui';
import { criterionName, keptOption, optionName } from './booking-type';
import { labelled, plain, statements, t, typedList } from './i18n';
import { LENGTHS, OPTIONS } from '../shared/values.cjs';
import type { Criterion } from './api';

const SEPARATORS = /[,，、;；،؛]/;
// Lines, or else what commas separate.
export const split = (text: string) =>
  text
    .split(/[\r\n]/.test(text.trim()) ? /[\r\n]+/ : SEPARATORS)
    .map((part) => part.trim())
    .filter(Boolean);

// Enter alone stays in the field. With Ctrl or ⌘ it saves the form, and what is typed goes along.
export const entered = (event: KeyboardEvent, run: () => void) => {
  if (event.key !== 'Enter' || composing(event)) return;
  event.preventDefault();
  flushSync(run);
};

// The place at the end of the options where another one is typed: Enter adds it, and so does leaving it.
type AnotherProps = Omit<ComponentProps<'input'>, 'onChange'> & { text: string; onText: (text: string) => void; onAdd: () => void };
export const Another = ({ text, onText, onAdd, onKeyDown, ...rest }: AnotherProps) => (
  <li className="another">
    <label>
      <input
        autoComplete="off"
        enterKeyHint="enter"
        value={text}
        onChange={(event) => onText(event.target.value)}
        onBlur={() => text.trim() && onAdd()}
        onKeyDown={(event) => {
          entered(event, onAdd);
          onKeyDown?.(event);
        }}
        {...rest}
      />
    </label>
  </li>
);

export const thereAlready = (text: string) => t('已有“{text}”', '“{text}” has already been added', { text });
export const tooMany = () => t('最多 {max} 个选项', 'Up to {max} options', { max: OPTIONS.max });
export const tooLong = () => t('每个选项最多 {max} 个字符', 'Up to {max} characters each', { max: LENGTHS.option });

export const tint = (colour: number) => ({ '--chip': `var(--chip-${colour % OPTIONS.colours})` }) as CSSProperties;

// The options of a criterion and, behind them, those of `chosen` it does not have yet, each with its colour.
function optionsOf({ options, colors }: Criterion, chosen: string[]) {
  const added = chosen.filter((option) => !options.includes(option));
  return [...options, ...added].map((option, index) => ({ option, colour: colors[index] ?? index }));
}

// What was chosen, in the order of the options.
export const Chips = ({ criterion, chosen }: { criterion: Criterion; chosen: string[] }) => (
  <span className="chips">
    {optionsOf(criterion, chosen)
      .filter(({ option }) => chosen.includes(option))
      .map(({ option, colour }) => (
        <span key={option} className="chip hue" style={tint(colour)}>
          {optionName(criterion, option)}
        </span>
      ))}
  </span>
);

// Pressed to choose, or typed: what the criterion does not have yet becomes one of its options once the candidate is saved.
type Picked = { criterion: Criterion; chosen: string[]; onChange: (chosen: string[]) => void };
export function TagPicker({ criterion, chosen, onChange }: Picked) {
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState('');
  const many = criterion.type === 'tags';
  const options = optionsOf(criterion, chosen);
  const toggle = (option: string) => {
    if (chosen.includes(option)) return onChange(chosen.filter((one) => one !== option));
    onChange(many ? [...chosen, option] : [option]);
  };
  function add(texts: string[]) {
    let next = chosen;
    const left: string[] = [];
    const notes = new Set<string>();
    for (const text of texts) {
      const all = optionsOf(criterion, next);
      const known = all.find(({ option }) => [option, optionName(criterion, option)].some((name) => plain(name) === plain(text)))?.option;
      if (!known && (text.length > LENGTHS.option || all.length >= OPTIONS.max)) {
        left.push(text);
        notes.add(text.length > LENGTHS.option ? tooLong() : tooMany());
      } else if (!many) next = [known ?? keptOption(criterion, text)];
      else if (!known || !next.includes(known)) next = [...next, known ?? keptOption(criterion, text)];
    }
    setDraft(typedList(left));
    setNote(statements([...notes]));
    if (next !== chosen) onChange(next);
  }
  const parts = (text: string) => (many ? split(text) : [text.trim()].filter(Boolean));
  const adds = many ? t('添加标签', 'Add a tag') : t('其他选项', 'Other option');
  return (
    <div className="choices">
      <ul>
        {options.map(({ option, colour }) => (
          <li key={option}>
            <button
              type="button"
              className="chip hue"
              style={tint(colour)}
              aria-pressed={chosen.includes(option)}
              onClick={() => toggle(option)}
            >
              {optionName(criterion, option)}
            </button>
          </li>
        ))}
        <Another
          aria-label={labelled(criterionName(criterion), adds)}
          placeholder={adds}
          text={draft}
          onText={(text) => {
            setDraft(text);
            setNote('');
          }}
          onAdd={() => add(parts(draft))}
        />
      </ul>
      {note && (
        <em className="sub" role="status">
          {note}
        </em>
      )}
    </div>
  );
}
