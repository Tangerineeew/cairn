import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { Adding, composing, Foot, Icon, Input, Required, Section, Segmented, Select, tip } from './ui';
import { criterionName, CriterionIcon, keptCriterion, keptOption, optionName, said, startingCriteria } from './booking-type';
import { Another, entered, split, thereAlready, tint, tooLong, tooMany } from './tags';
import { LayoutField } from './layout-field';
import { useSorting } from './sorting';
import { placed, removed } from './lines';
import { list, plain, quotedList, statements, t, tFor, typedList } from './i18n';
import { carried, LENGTHS, OPTIONS, RANKED, SELECTABLE } from '../shared/values.cjs';
import { AUTO, isShared } from '../shared/lines.cjs';
import type { BookingType } from '../shared/booking-types.cjs';
import type { Candidate, Criterion, CriterionDraft, CriterionType } from './api';

// An option as it reads here; `was` is what the server has it as, once it does.
type Tag = { key: string; text: string; colour: number; was?: string };
// A criterion as it stands in the form, with its name as it reads here, and `id` once the server has it.
export type Row = Omit<Criterion, 'id' | 'options' | 'colors'> & { key: string; id?: string; options: Tag[] };

const typeNames = (): [CriterionType, string][] => [
  ['text', t('文本', 'Text')],
  ['number', t('数字', 'Number')],
  ['stars', t('星级', 'Stars')],
  ['bool', t('复选框', 'Checkbox')],
  ['choice', t('单选', 'Select')],
  ['tags', t('标签', 'Tags')],
  ['date', t('日期', 'Date')],
  ['money', t('金额', 'Amount')],
  ['rating', tFor('kind of criterion', '分数', 'Score')],
  ['link', t('链接', 'Link')],
];
const betterNames = (type: CriterionType): ['' | 'low' | 'high', string][] => [
  ['', t('不标出最佳', 'Do not mark the best')],
  ['low', type === 'date' ? t('越早越好', 'Earlier is better') : t('越低越好', 'Lower is better')],
  ['high', type === 'date' ? t('越晚越好', 'Later is better') : t('越高越好', 'Higher is better')],
];

let made = 0;
const newKey = () => `new-${(made += 1)}`;
const newRow = ({ options, ...rest }: CriterionDraft): Row => ({
  ...rest,
  key: newKey(),
  options: options.map((text, index) => ({ key: newKey(), text, colour: index % OPTIONS.colours })),
});
const rowOf = ({ colors, ...criterion }: Criterion): Row => ({
  ...criterion,
  key: criterion.id,
  label: criterionName(criterion),
  options: criterion.options.map((was, index) => ({ key: was, was, text: optionName(criterion, was), colour: colors[index] ?? index })),
});
export const rowsOf = (criteria: Criterion[]) => criteria.map(rowOf);

// The criteria of this type that are not in the list, as they would be added.
const unused = (type: BookingType, rows: Row[]) =>
  startingCriteria(type)
    .map((one) => ({ ...one, label: criterionName(one), options: one.options.map((option) => optionName(one, option)) }))
    .filter(({ label }) => !rows.some((row) => plain(row.label) === plain(label)));
const isTaken = (rows: Row[], text: string) => rows.some(({ label }) => plain(label) === plain(text));
// With what is typed as another one: a criterion this type usually has, or a text.
export function withTyped(rows: Row[], typed: string, type: BookingType) {
  const offered = type.criteria.find(({ label }) => [...label, said(label, 'criterion')].some((word) => plain(word) === plain(typed)));
  const label = offered ? said(offered.label, 'criterion') : typed.trim();
  if (!label || isTaken(rows, label)) return rows;
  const known = unused(type, rows).find((one) => plain(one.label) === plain(label));
  return [...rows, newRow(known ?? { label, type: 'text', options: [], better: null, basis: null, unit: null, line: AUTO })];
}

// What becomes of a saved criterion: how the server is to have it, which options got another name, and whose content no longer fits.
function outcome(row: Row, criteria: Criterion[], candidates: Candidate[]) {
  const { key: _, id, options, ...rest } = row;
  const saved = criteria.find((one) => one.id === id);
  const colors = options.map(({ colour }) => colour);
  // As it stands in the form, and what of it came with Cairn as that is stored.
  const seen = { ...rest, label: rest.label.trim(), options: options.map(({ text }) => text) };
  const draft = { ...seen, label: keptCriterion(seen), options: seen.options.map((text) => keptOption(seen, text)), colors };
  if (!saved) return { fields: draft, renamed: [], lost: [] };
  const first = rowOf(saved);
  // A built-in word nobody touched stays in the language it was stored in.
  if (row.label === first.label && row.type === saved.type) draft.label = saved.label;
  draft.options = options.map(({ was, text }) => (was && text === optionName(saved, was) ? was : keptOption(seen, text)));
  // Under another name or among others it may be no built-in word any more, and then it is what it was read as.
  draft.options = draft.options.map((option, at) => (optionName(draft, option) === seen.options[at] ? option : seen.options[at]));
  // As a text, an option keeps the word it was read as.
  const now = SELECTABLE.includes(row.type)
    ? options.map(({ was }, at) => [was, draft.options[at]])
    : first.options.map(({ was, text }) => [was, text]);
  const renamed = now.filter(([was, text]) => was && was !== text) as [string, string][];
  const names = new Map<unknown, string>(renamed);
  const lost = candidates.filter(({ values }) => {
    if (!(saved.id in values) || (row.type === saved.type && !SELECTABLE.includes(row.type))) return false;
    return !carried(draft, values[saved.id], names).whole;
  });
  return { fields: { id: saved.id, ...draft }, renamed, lost };
}

// What the server is told: a row that did not change goes as its id alone, so an edit somebody else made to it survives, and one that only
// stands on another line with that. A line that changed goes with all who are on it, so it is as it was seen here. `criteria` are those
// the form was opened with, so what others added since is not taken for something removed here.
export function changesOf(rows: Row[], criteria: Criterion[], candidates: Candidate[]) {
  const first = rowsOf(criteria);
  const before = (row: Row) => first.find(({ id }) => id === row.id);
  const moved = new Set(rows.filter((row) => before(row)?.line !== row.line).map(({ line }) => line));
  return {
    criteria: rows.map((row) => {
      const was = before(row);
      const lined = (isShared(row.line) ? moved.has(row.line) : was?.line !== row.line) && { line: row.line };
      if (was && JSON.stringify({ ...row, line: was.line }) === JSON.stringify(was)) return { id: was.id, ...lined };
      const { fields: { line: _, ...fields }, renamed, lost } = outcome(row, criteria, candidates);
      return { ...fields, ...lined, ...(renamed.length && { renamed }), ...(lost.length && { clears: lost.map(({ id }) => id) }) };
    }),
    removed: first.filter(({ id }) => !rows.some((row) => row.id === id)).map(({ id }) => id),
  };
}

type Problem = { label?: string };
// Why the rows cannot be saved, by their keys.
export function problemsOf(rows: Row[]) {
  const found: Record<string, Problem> = {};
  for (const { key, label } of rows) if (!label.trim()) found[key] = { label: t('请填写名称', 'Give it a name') };
  return found;
}

// The options of a criterion, each a tag: typed and added with Enter, renamed by a press, sorted by dragging.
function Options({
  tags,
  first,
  onChange,
}: {
  tags: Tag[];
  // As they were, so one that is typed again after it was removed is the same one.
  first: Tag[];
  onChange: (tags: Tag[]) => void;
}) {
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState<{ key: string; text: string } | null>(null);
  const move = (key: string, to: number) => {
    if (to < 0 || to >= tags.length) return;
    const rest = tags.filter((tag) => tag.key !== key);
    onChange([...rest.slice(0, to), tags.find((tag) => tag.key === key)!, ...rest.slice(to)]);
  };
  const { held, list } = useSorting(tags.map(({ key }) => key), move, '.word');
  const focus = (at: number) => {
    const all = list.ref.current!.querySelectorAll<HTMLElement>('.word');
    (all[Math.min(at, all.length - 1)] ?? list.ref.current!.querySelector('input'))?.focus();
  };
  // A built-in one is there under both its names, as long as it has them.
  const names = ({ key, text, was }: Tag) => [text, first.some((tag) => tag.key === key && tag.text === text) && was];
  const taken = (text: string, among: Tag[]) => among.some((tag) => names(tag).some((name) => name && plain(name) === plain(text)));

  function add(texts: string[]) {
    const next = [...tags];
    const notes = new Set<string>();
    const left: string[] = [];
    for (const text of texts) {
      const back = first.find((tag) => plain(tag.text) === plain(text));
      if (taken(text, next)) notes.add(thereAlready(text));
      else if (text.length > LENGTHS.option || next.length >= OPTIONS.max) {
        left.push(text);
        notes.add(next.length >= OPTIONS.max ? tooMany() : tooLong());
      } else next.push(back ?? { key: newKey(), text, colour: next.length % OPTIONS.colours });
    }
    setDraft(typedList(left));
    setNote(statements([...notes]));
    if (next.length > tags.length) onChange(next);
  }
  function rename() {
    if (!editing) return;
    const text = editing.text.trim();
    const others = tags.filter(({ key }) => key !== editing.key);
    setEditing(null);
    if (!text) return;
    if (taken(text, others)) return setNote(thereAlready(text));
    setNote('');
    onChange(tags.map((tag) => (tag.key === editing.key ? { ...tag, text } : tag)));
  }
  const remove = (index: number) => {
    flushSync(() => onChange(tags.filter((_, at) => at !== index)));
    focus(index);
  };
  function keys(event: KeyboardEvent<HTMLElement>, index: number) {
    if (['Delete', 'Backspace'].includes(event.key)) {
      event.preventDefault();
      remove(index);
    }
    const way = getComputedStyle(event.currentTarget).direction === 'rtl' ? -1 : 1;
    const by = { ArrowLeft: -way, ArrowRight: way }[event.key];
    if (!by) return;
    event.preventDefault();
    move(tags[index].key, index + by);
  }
  return (
    <div className="choices">
      <ul {...list} aria-label={t('选项', 'Options')}>
        {tags.map(({ key, text, colour }, index) => (
          <li
            key={key}
            className="option"
            data-key={key}
            data-held={held?.key === key ? '' : undefined}
            style={{ ...tint(colour), ...(held?.key === key && { translate: `${held.x}px ${held.y}px` }) }}
          >
            {editing?.key === key ? (
              <input
                autoFocus
                aria-label={t('“{text}”改名为', 'Rename “{text}”', { text })}
                maxLength={LENGTHS.option}
                size={Math.max(4, editing.text.length)}
                value={editing.text}
                onFocus={(event) => event.target.select()}
                onChange={(event) => setEditing({ key, text: event.target.value })}
                onBlur={rename}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && !composing(event)) {
                    event.preventDefault();
                    event.stopPropagation();
                    flushSync(() => setEditing(null));
                    focus(index);
                  }
                  entered(event, rename);
                  if (event.key === 'Enter' && !composing(event)) focus(index);
                }}
              />
            ) : (
              <>
                <button
                  type="button"
                  className="word"
                  aria-label={t('选项“{text}”', 'Option “{text}”', { text })}
                  {...tip(t('点击改名，拖动排序', 'Press to rename, drag to sort'), 'ArrowLeft ArrowRight')}
                  onClick={() => setEditing({ key, text })}
                  onKeyDown={(event) => keys(event, index)}
                >
                  {text}
                </button>
                <button
                  type="button"
                  className="off"
                  aria-label={t('删除选项“{text}”', 'Remove the option “{text}”', { text })}
                  onClick={() => remove(index)}
                >
                  <Icon name="close" />
                </button>
              </>
            )}
          </li>
        ))}
        <Another
          aria-label={t('添加选项', 'Add an option')}
          placeholder={t('添加选项', 'Add an option')}
          text={draft}
          onText={(text) => {
            setDraft(text);
            setNote('');
          }}
          onAdd={() => add(split(draft))}
          onPaste={(event) => {
            const parts = split(event.clipboardData.getData('text'));
            if (parts.length < 2) return;
            event.preventDefault();
            add([...split(draft), ...parts]);
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Backspace' || draft || !tags.length || composing(event)) return;
            event.preventDefault();
            focus(tags.length - 1);
          }}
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

// With what is missing of `first` where it was.
const restored = (tags: Tag[], first: Tag[]) =>
  first.reduce((all, tag, at) => (all.some(({ key }) => key === tag.key) ? all : [...all.slice(0, at), tag, ...all.slice(at)]), tags);

const besideText = (labels: string[]) =>
  t('与{quoted}同一行', 'On the same line as {names}', { quoted: quotedList(labels), names: list(labels) });
function clearsText(candidates: Candidate[]) {
  const [all, n] = [candidates.map(({ name }) => name), candidates.length];
  return n > 3
    ? t(
        '保存后会清除{names}等 {n} 个候选在此处填写的内容。',
        'Saving will clear what is filled in here for {n, plural, one {# candidate} other {# candidates}}.',
        { names: list(all.slice(0, 2)), n },
      )
    : t('保存后会清除{names}在此处填写的内容。', 'Saving will clear what is filled in here for {names}.', { names: list(all) });
}

export function CriteriaField({
  criteria,
  candidates,
  type: booking,
  rows,
  typed,
  problems,
  onChange,
  onType,
}: {
  // As the form was opened with them, and what is filled in by now.
  criteria: Criterion[];
  candidates: Candidate[];
  type: BookingType;
  rows: Row[];
  // The name of another one, as far as it is typed.
  typed: string;
  problems: ReturnType<typeof problemsOf>;
  onChange: (rows: Row[]) => void;
  onType: (typed: string) => void;
}) {
  const [note, setNote] = useState('');
  const [view, setView] = useState<'list' | 'layout'>('list');
  // As long as the same one is moved on, it is from where it began, so the lines it only passes stay as they are.
  const moving = useRef<{ key: string; from: Row[]; made: Row[] } | null>(null);
  const move = (key: string, to: number) => {
    if (to < 0 || to >= rows.length) return;
    const from = moving.current?.key === key && moving.current.made === rows ? moving.current.from : rows;
    const made = placed(from, key, to);
    moving.current = { key, from, made };
    onChange(made);
  };
  const { held, list } = useSorting(rows.map(({ key }) => key), move, '.grip');
  useEffect(() => {
    if (!held) moving.current = null;
  }, [!held]);
  useEffect(() => {
    if (Object.keys(problems).length) setView('list');
  }, [problems]);
  async function remove({ key, id, label }: Row) {
    const filled = id ? candidates.filter(({ values }) => id in values).length : 0;
    const sure =
      !filled ||
      (await window.trek.confirm({
        message: t(
          '删除“{label}”？保存后，{n} 个候选中已填写的内容也会删除。',
          'Delete “{label}”? Saving will also delete what is filled in there for {n, plural, one {# candidate} other {# candidates}}.',
          { label, n: filled },
        ),
        confirmLabel: t('删除', 'Delete'),
        cancelLabel: t('取消', 'Cancel'),
        danger: true,
      }));
    if (sure) onChange(removed(rows, key));
  }
  function add(text: string) {
    const next = withTyped(rows, text, booking);
    setNote(next === rows && text.trim() ? thereAlready(text.trim()) : '');
    onType('');
    if (next !== rows) onChange(next);
  }
  const offers = unused(booking, rows).map(({ label, type }) => ({
    id: label,
    text: label,
    also: typeNames().find(([one]) => one === type)![1],
  }));
  return (
    <Section
      icon="criteria"
      title={t('比较项', 'Criteria')}
      part="criteria"
      beside={
        rows.length > 0 && (
          <Segmented
            label={t('编辑比较项的', 'What to edit in the criteria')}
            options={[['list', t('内容', 'Content')], ['layout', t('排版', 'Layout')]]}
            value={view}
            onChange={setView}
          />
        )
      }
    >
      {view === 'layout' && rows.length > 0 && <LayoutField {...{ rows, onChange, candidates }} />}
      <ul className="criteria" hidden={view === 'layout' && rows.length > 0} {...list}>
        {rows.map((row, index) => {
          const { key, id, label, type, options, better, basis, unit } = row;
          const set = (more: Partial<Row>) => onChange(rows.map((one) => (one === row ? { ...one, ...more } : one)));
          const saved = criteria.find((one) => one.id === id);
          const first = saved && rowOf(saved);
          const { lost } = outcome(row, criteria, candidates);
          const name = label || t('未命名', 'Unnamed');
          // As long as it is still so.
          const problem = problems[key] && problemsOf([row])[key];
          const mates = isShared(row.line) ? rows.filter((one) => one !== row && one.line === row.line) : [];
          const [begins, ends] = [rows[index - 1]?.line !== row.line, rows[index + 1]?.line !== row.line];
          return (
            <li
              key={key}
              data-key={key}
              data-part={id ?? key}
              data-held={held?.key === key ? '' : undefined}
              data-shared={mates.length ? (begins ? 'first' : ends ? 'last' : '') : undefined}
              style={held?.key === key ? { translate: `0 ${held.y}px` } : undefined}
            >
              {mates.length > 0 && (
                <span className="hide">
                  {besideText(mates.map((one) => one.label))}
                </span>
              )}
              <button
                type="button"
                className="grip"
                aria-label={t('调整“{name}”的顺序', 'Move “{name}”', { name })}
                {...tip(t('拖动排序', 'Drag to sort'), 'ArrowUp ArrowDown')}
                onKeyDown={(event) => {
                  const by = { ArrowUp: -1, ArrowDown: 1 }[event.key];
                  if (!by) return;
                  event.preventDefault();
                  move(key, index + by);
                }}
              >
                <Icon name="grip" />
              </button>
              <CriterionIcon criterion={row} typed />
              <Input
                aria-label={t('比较项名称', 'Criterion name')}
                aria-required
                wrong={!!problem?.label}
                maxLength={LENGTHS.label}
                autoComplete="off"
                value={label}
                onChange={(text) => set({ label: text })}
              />
              <Required />
              <Foot error={problem?.label} />
              <div className="kinds">
                <Select
                  label={t('“{name}”的类型', 'Type of “{name}”', { name })}
                  value={type}
                  options={typeNames()}
                  onChange={(next) => {
                    // Back to what it was, with all it had.
                    const { options, better, basis, unit } =
                      first?.type === next
                        ? first
                        : {
                            options: SELECTABLE.includes(next) ? row.options : [],
                            better: null,
                            basis: next === 'money' ? ('total' as const) : null,
                            unit: null,
                          };
                    if (next !== type) set({ type: next, options, better, basis, unit });
                  }}
                />
                {RANKED.includes(type) && (
                  <Select
                    label={t('“{name}”的最佳值', 'Best value of “{name}”', { name })}
                    value={better ?? ''}
                    options={betterNames(type)}
                    onChange={(next) => set({ better: next || null })}
                  />
                )}
                {type === 'number' && (
                  <Input
                    kind="unit"
                    aria-label={t('“{name}”的单位', 'Unit of “{name}”', { name })}
                    placeholder={t('单位', 'Unit')}
                    maxLength={LENGTHS.unit}
                    autoComplete="off"
                    value={unit ?? ''}
                    onChange={(text) => set({ unit: text.trim() ? text : null })}
                  />
                )}
                {type === 'money' && (
                  <Select
                    label={t('“{name}”的计价方式', 'How “{name}” is priced', { name })}
                    value={basis ?? 'total'}
                    options={[
                      ['total', t('按总价', 'As a total')],
                      ['person', tFor('kind of price', '按人均', 'Per person')],
                    ]}
                    onChange={(next) => set({ basis: next })}
                  />
                )}
              </div>
              <button
                type="button"
                className="round remove"
                aria-label={t('删除“{name}”', 'Delete “{name}”', { name })}
                {...tip(t('删除', 'Delete'))}
                onClick={() => void remove(row)}
              >
                <Icon name="delete" />
              </button>
              {SELECTABLE.includes(type) && (
                <Options tags={options} first={first?.options ?? []} onChange={(options) => set({ options })} />
              )}
              {lost.length > 0 && (
                <p className="losing" role="status">
                  <span>
                    {clearsText(lost)}
                  </span>
                  <button
                    type="button"
                    className="link"
                    onClick={() =>
                      set(
                        type === first!.type
                          ? { options: restored(options, first!.options) }
                          : { ...first!, label, line: row.line },
                      )
                    }
                  >
                    {t('撤销', 'Undo')}
                  </button>
                </p>
              )}
            </li>
          );
        })}
        <li className="adding">
          <Adding
            label={t('添加比较项', 'Add a criterion')}
            max={LENGTHS.label}
            options={offers}
            value={typed}
            onChange={(text) => {
              setNote('');
              onType(text);
            }}
            onAdd={add}
          />
          {note && (
            <em className="sub" role="status">
              {note}
            </em>
          )}
        </li>
      </ul>
    </Section>
  );
}
