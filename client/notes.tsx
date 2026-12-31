import { createContext, memo, useContext, useRef, type ChangeEvent, type ComponentProps } from 'react';
import { flushSync } from 'react-dom';
import Markdown, { type Components, type ExtraProps } from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import { copyContact } from './contact';
import { t, tFor } from './i18n';
import { Icon, tip, type IconName } from './ui';

const Linked = createContext(false);

// The frame TREK runs a plugin in opens no links itself. Those that TREK does not open either are only words.
function Anchor({ node: _, href = '', children, ...rest }: ComponentProps<'a'> & ExtraProps) {
  const email = /^mailto:([^?]+)/i.exec(href)?.[1];
  if (!email && !/^https?:\/\//i.test(href)) return children;
  return (
    <a
      {...rest}
      {...(email && tip(t('复制邮箱', 'Copy email')))}
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      onClick={(event) => {
        event.preventDefault();
        if (email) copyContact('email', decodeURIComponent(email), event.currentTarget);
        else window.trek.openExternal(href);
      }}
    >
      <Linked value>{children}</Linked>
    </a>
  );
}

// Pictures from elsewhere are not let into the frame, so a link leads to them.
function Picture({ src, alt }: ComponentProps<'img'>) {
  const words = (
    <>
      <Icon name="picture" />
      {alt || src}
    </>
  );
  return useContext(Linked) ? words : <Anchor href={String(src ?? '')}>{words}</Anchor>;
}

const components: Components = {
  a: Anchor,
  img: ({ src, alt }) => <Picture src={src} alt={alt} />,
  table: ({ node: _, ...rest }) => (
    <div className="wide">
      <table {...rest} />
    </div>
  ),
};

// As TREK shows the notes of a place (`PlaceInspector.tsx` in 5.0.0 and 5.3.1): the same library, plugins and styles.
export const Notes = memo(({ text }: { text: string }) => (
  <div className="md">
    <Markdown remarkPlugins={[remarkGfm, remarkBreaks]} components={components}>
      {text}
    </Markdown>
  </div>
));

const MARKS = {
  bullet: [/^- /, () => '- '],
  number: [/^\d+\. /, (n: number) => `${n}. `],
  quote: [/^> /, () => '> '],
} as const;

// Puts a mark before each line that is selected, or takes it away where all of them have it. Numbers go on from the line above.
function marked(value: string, start: number, end: number, kind: keyof typeof MARKS) {
  const [mark, make] = MARKS[kind];
  const from = value.lastIndexOf('\n', start - 1) + 1;
  // A selection that ends behind a line break does not reach the next line.
  const last = value.indexOf('\n', end > start && value[end - 1] === '\n' ? end - 1 : end);
  const to = last < 0 ? value.length : last;
  const lines = value.slice(from, to).split('\n');
  const counts = (line: string) => lines.length === 1 || !!line.trim();
  const takes = lines.filter(counts).every((line) => mark.test(line));
  let n = Number(/(?:^|\n)(\d+)\. .*\n$/.exec(value.slice(0, from))?.[1] ?? 0);
  const next = lines.map((line) => (!counts(line) ? line : takes ? line.replace(mark, '') : make(++n) + line.replace(mark, ''))).join('\n');
  const by = next.length - (to - from);
  const at = lines.length > 1 ? [from, from + next.length] : [start, end].map((place) => Math.max(from, place + by));
  return { next: value.slice(0, from) + next + value.slice(to), at };
}

function wrapped(value: string, start: number, end: number, [before, after]: readonly [string, string]) {
  const next = value.slice(0, start) + before + value.slice(start, end) + after + value.slice(end);
  return { next, at: [start, end].map((place) => place + before.length) };
}

type Does = [string, string] | keyof typeof MARKS;
// The bar TREK has at the notes of a place on a computer, with the same buttons in the same order.
const tools = () =>
  [
    [tFor('format', '加粗', 'Bold'), 'bold', ['**', '**']],
    [tFor('format', '斜体', 'Italic'), 'italic', ['_', '_']],
    [tFor('format', '删除线', 'Strikethrough'), 'strike', ['~~', '~~']],
    [tFor('format', '代码', 'Code'), 'code', ['`', '`']],
    [tFor('format', '链接', 'Link'), 'link', ['[', '](https://)']],
    [tFor('format', '项目符号列表', 'Bulleted list'), 'bullets', 'bullet'],
    [tFor('format', '编号列表', 'Numbered list'), 'numbers', 'number'],
    [tFor('format', '引用', 'Quote'), 'quote', 'quote'],
  ] as [string, IconName, Does][];

type Field = Omit<ComponentProps<'textarea'>, 'onChange'> & { value: string; onChange: (value: string) => void; bare: boolean };
export function NotesField({ value, onChange, bare, ...rest }: Field) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const typed = (event: ChangeEvent<HTMLTextAreaElement>) => onChange(event.target.value);
  const field = <textarea {...rest} {...{ ref, value }} className="trek-input" rows={3} onChange={typed} />;
  if (bare) return field;
  const press = (does: Does) => {
    const area = ref.current!;
    const { selectionStart: start, selectionEnd: end } = area;
    const { next, at } = typeof does === 'string' ? marked(value, start, end, does) : wrapped(value, start, end, does);
    if (next.length > area.maxLength) return;
    flushSync(() => onChange(next));
    area.focus();
    area.setSelectionRange(at[0], at[1]);
  };
  return (
    <div className="composer">
      {field}
      <div role="toolbar" aria-label={t('格式', 'Formatting')}>
        {tools().map(([label, icon, does]) => (
          // The field keeps the focus, and with it what is selected.
          <button
            key={label}
            type="button"
            aria-label={label}
            {...tip(label)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => press(does)}
          >
            <Icon name={icon} />
          </button>
        ))}
      </div>
    </div>
  );
}
