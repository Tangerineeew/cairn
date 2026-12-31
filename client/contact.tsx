import type { ReactNode } from 'react';
import { copyText, Icon, notify, type IconName } from './ui';
import { t } from './i18n';
import type { Candidate } from './api';

type Contact = { part: 'phone' | 'email'; icon: ReactNode; label: string; of: (candidate: Candidate) => string | null };

// A function, as the language may change.
export const contacts = (): Contact[] =>
  ([['phone', 'phone', t('电话', 'Phone')], ['email', 'mail', t('邮箱', 'Email')]] as ['phone' | 'email', IconName, string][]).map(
    ([part, icon, label]) => ({ part, icon: <Icon name={icon} />, label, of: (candidate) => candidate[part] }),
  );

export const copyContact = (part: Contact['part'], text: string, beside: HTMLElement) =>
  copyText(text, beside)
    ? notify('success', part === 'phone' ? t('已复制电话', 'Phone copied') : t('已复制邮箱', 'Email copied'))
    : notify('error', t('复制失败，请再点击一次', 'Could not copy. Click again'));

// Copied instead of dialled: the frame TREK runs a plugin in follows neither tel: nor mailto:, and a press on one replaces the whole page
// with an error (seen in TREK 5.3.1 on 2026-12-31).
export const Contact = ({ part, text }: { part: Contact['part']; text: string }) => (
  <button
    type="button"
    className="link"
    aria-label={part === 'phone' ? t('复制电话 {text}', 'Copy phone {text}', { text }) : t('复制邮箱 {text}', 'Copy email {text}', { text })}
    onClick={({ currentTarget }) => copyContact(part, text, currentTarget)}
  >
    <span>{text}</span>
    <Icon name="copy" />
  </button>
);
