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

// Copied instead of dialled: the frame TREK runs a plugin in follows neither tel: nor mailto:, and a press on one replaces the whole page
// with an error (seen in TREK 5.3.1 on 2026-12-31).
export const Contact = ({ label, text }: { label: string; text: string }) => (
  <button
    type="button"
    className="link"
    aria-label={t(`复制${label} ${text}`, `Copy ${label.toLowerCase()} ${text}`)}
    onClick={({ currentTarget }) =>
      copyText(text, currentTarget)
        ? notify('success', t(`已复制${label}`, `${label} copied`))
        : notify('error', t('复制失败，请再点一次', 'Could not copy. Please click again'))
    }
  >
    <span>{text}</span>
    <Icon name="copy" />
  </button>
);
