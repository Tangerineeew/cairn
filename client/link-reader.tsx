import { useEffect, useRef, useState } from 'react';
import { composing } from './ui';
import { Drawer } from './drawer';
import { readClip } from './bookmark';
import { BookmarkHelp } from './bookmark-help';
import { readShared, type Shared, type Unread } from './shared-place';
import { list, t } from './i18n';
import manifest from '../trek-plugin.json';
import type { ReadResult } from './api';

export type Reading = {
  busy: boolean;
  // What came of it, what else there is to know, and what the person may still take from it.
  // `filled` names what went into the form. `placed` stands in for a text that asks for coordinates, once there are some.
  found: { good: boolean; text: string; placed?: string; filled: string[]; notes: string[]; offers: { text: string; action: string; run: () => void }[] } | null;
  // Reads the page of a link, or takes what the bookmark button read there or an app shared.
  read: (url: string, from?: { clip?: ReadResult; shared?: Shared }) => void;
  refuse: (why: string) => void;
};

const why = (unread: Unread) =>
  unread === 'several'
    ? t('这段文字里有多个链接，请一次只粘贴一个地点', 'There are several links in this text. Paste one place at a time')
    : t('没有从这段文字中认出地点，请粘贴分享链接', 'No place was found in this text. Paste a shared link instead');

// Fills in the form from a web page or from what a map shares. It is there for whoever has a link, and closed until then.
export function LinkReader({
  link,
  phone,
  reading,
  open,
  onOpen,
}: {
  link: string;
  phone: boolean;
  reading: Reading;
  open: boolean;
  onOpen: (open: boolean) => void;
}) {
  const { busy, found, read, refuse } = reading;
  const [text, setText] = useState('');
  const field = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open) setText((typed) => typed || link);
  }, [open]);
  function run(from = text) {
    if (!from.trim()) return;
    // The keyboard of a phone would cover what comes of it.
    if (phone) field.current!.closest('.drawer')!.querySelector('button')!.focus();
    const clip = readClip(from);
    if (clip) return read(clip.url, { clip });
    const shared = readShared(from);
    if (typeof shared === 'string') return refuse(why(shared));
    read(shared.url, { shared });
  }
  const chip = found?.text && <span className={`chip ${found.good ? 'good' : 'warn'}`}>{found.text}</span>;
  const says = busy ? (
    t('正在读取…', 'Reading…')
  ) : (
    found && (
      <>
        {chip}
        <span>
          {[
            found.filled.length > 0 && t('填入了{names}。', 'Filled in: {names}.', { names: list(found.filled) }),
            ...found.notes,
            ...found.offers.map(({ text }) => text),
          ]
            .filter(Boolean)
            .join(' ')}
        </span>
      </>
    )
  );
  return (
    <Drawer label={t('从链接解析', 'Fill in from a link')} icon="link" open={open} onOpen={onOpen} says={says}>
      <div
        className="part reader"
        // A press on a button must not take the focus first: the keyboard would go, and the button with it.
        onMouseDown={(event) => (event.target as Element).closest('button') && event.preventDefault()}
      >
        <div className="with-button" ref={field}>
          <textarea
            className="trek-input words"
            rows={1}
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="go"
            aria-label={t('链接或分享文字', 'Link or shared text')}
            placeholder={t('粘贴链接或分享文字', 'Paste a link or shared text')}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onPaste={(event) => {
              const pasted = event.clipboardData.getData('text');
              const clip = readClip(pasted);
              // Anything else may be a part of what is still being written.
              if (!clip && typeof readShared(pasted) === 'string') return;
              event.preventDefault();
              setText(clip?.url ?? pasted.trim());
              run(pasted);
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.metaKey || event.ctrlKey || composing(event)) return;
              // Here it reads the page; it does not save the form.
              event.preventDefault();
              if (!busy) run();
            }}
          />
          <button type="button" className="trek-btn trek-btn--secondary" disabled={!text.trim() || busy} onClick={() => run()}>
            {t('解析', 'Read')}
          </button>
        </div>
        <p className="sub">{t(
          '粘贴地图分享链接，{app} 会尝试解析并自动填写名称和坐标。',
          'Paste a link shared from a map, and {app} will try to read it and fill in the name and coordinates.',
          { app: manifest.name },
        )}</p>
        {/* The bar above it is what reads this out. */}
        <div className="outcome">
          {busy && <span className="sub">{t('正在读取…', 'Reading…')}</span>}
          {chip}
          {found?.notes.map((note) => <span key={note}>{note}</span>)}
          {found?.offers.map(({ text, action, run }) => (
            <span key={action}>
              {text}{' '}
              <button type="button" className="link" onClick={run}>
                {action}
              </button>
            </span>
          ))}
        </div>
        {!phone && <BookmarkHelp />}
      </div>
    </Drawer>
  );
}
