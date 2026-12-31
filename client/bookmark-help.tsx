import { useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { copyText, Icon, notify } from './ui';
import { bookmarkHref, bookmarkName, wordsOf } from './bookmark';
import { around, t } from './i18n';
import manifest from '../trek-plugin.json';

// Brings what has just opened into sight, as the drawer is low.
const reveal = ({ currentTarget }: SyntheticEvent<HTMLDetailsElement>) => currentTarget.open && currentTarget.scrollIntoView?.({ block: 'nearest' });

// For whoever cannot drag the button: each step as the browser at hand names it.
function ByHand({ href }: { href: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const name = bookmarkName();
  const { bar, add, url } = wordsOf(navigator.userAgent);
  const steps = add
    ? [
        t('在{bar}的空白处点击右键，选{add}。', 'Right-click an empty spot on the {bar} and choose {add}.', { bar, add }),
        t(
          '在弹出的窗口里，“名称”填“{name}”；把{url}一栏原有的内容全部删掉，再粘贴刚才复制的代码。',
          'In the window that opens, enter “{name}” under “Name”. Clear the {url} field, then paste the code you just copied.',
          { name, url },
        ),
        t(
          '点击“保存”。{bar}里出现“{name}”就装好了，接着做第 2 步。',
          'Click “Save”. Once “{name}” appears on the {bar}, it is installed. Go on to step 2.',
          { bar, name },
        ),
      ]
    : [
        t(
          '打开任意网页，选取“书签”>“添加书签”。位置选“个人收藏”，名称改为“{name}”，再点击“添加”。',
          'Open any web page and choose Bookmarks > Add Bookmark. Choose “Favorites” as the location, change the name to “{name}” and click “Add”.',
          { name },
        ),
        t('在{bar}里，右键点击“{name}”，选“编辑地址”。', 'On the {bar}, right-click “{name}” and choose “Edit Address”.', { bar, name }),
        t(
          '把原有的地址全部删掉，粘贴刚才复制的代码，再按回车。这样就装好了，接着做第 2 步。',
          'Delete the whole address, paste the code you just copied and press Return. It is now installed. Go on to step 2.',
        ),
      ];
  return (
    <details onToggle={reveal}>
      <summary>
        {t('拖不动？', 'Trouble dragging it?')}
        <span className="link">{t('查看手动添加的步骤', 'See how to add it by hand')}</span>
        <Icon name="down" />
      </summary>
      <ol>
        <li>
          {around(t('点击这里：{button}', 'Click here: {button}'), {
            button: (
              <button
                type="button"
                className="trek-btn trek-btn--secondary"
                onClick={({ currentTarget }) => setCopied(copyText(href, currentTarget))}
              >
                {t('复制代码', 'Copy the code')}
              </button>
            ),
          })}{' '}
          <span role="status" className={copied === false ? 'bad' : ''}>
            {copied === null ? '' : copied ? t('已复制', 'Copied') : t('复制失败，请再点击一次', 'Could not copy. Click again')}
          </span>
        </li>
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <p>
        {t(
          '代码要粘贴到书签的{url}一栏，不要粘贴到浏览器顶部的地址栏。',
          'Paste the code into the {url} field of the bookmark, not into the address bar at the top of the browser.',
          { url },
        )}
      </p>
    </details>
  );
}

export function BookmarkHelp() {
  const link = useRef<HTMLAnchorElement>(null);
  const href = bookmarkHref();
  // React refuses javascript: addresses, and this one is meant to be dragged away, not followed.
  useEffect(() => {
    link.current!.setAttribute('href', href);
  }, [href]);
  const name = bookmarkName();
  const { bar, hint } = wordsOf(navigator.userAgent);
  return (
    <details className="help" onToggle={reveal}>
      <summary>
        {t('用书签读取 Booking.com、Agoda 等网站', 'Use a bookmark for Booking.com, Agoda and similar sites')}
        <Icon name="down" />
      </summary>
      <p>
        {t(
          '这些网站不允许 {app} 直接读取。装好书签后，在酒店页面点一下，就能复制名称、地址、坐标、评分和图片，粘贴回来自动填写。',
          'These sites do not let {app} read them directly. With the bookmark, one click on a hotel page copies its name, address, coordinates, rating and picture. Paste them here to fill in the form.',
          { app: manifest.name },
        )}
      </p>
      <ol>
        <li>
          {t('把这个按钮拖到浏览器的{bar}，只需做一次：', 'Drag this button to your {bar}. You only need to do this once:', { bar })}{' '}
          <a
            ref={link}
            className="trek-btn trek-btn--secondary"
            onClick={(event) => {
              event.preventDefault();
              notify('success', t('请把它拖到{bar}', 'Drag it to your {bar}', { bar }));
            }}
          >
            {name}
          </a>
          <ol className="cases">
            <li>{hint}</li>
            <li>
              <ByHand href={href} />
            </li>
          </ol>
        </li>
        <li>{t('打开酒店页面，点击{bar}里的“{name}”。', 'Open a hotel page and click “{name}” on your {bar}.', { bar, name })}</li>
        <li>{t('回到这里，粘贴到上面的输入框。', 'Come back here and paste into the box above.')}</li>
      </ol>
    </details>
  );
}
