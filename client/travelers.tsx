import { Avatar, Field, Icon, Opened, Tick, useOpened } from './ui';
import { t } from './i18n';
import type { Comparison, Member } from './api';

type For = Pick<Comparison, 'travelers'>;
export const isFor = ({ travelers }: For, id: number) => !travelers || travelers.includes(id);
// Whoever a comparison is for, out of all in the trip.
export const going = (of: For, members: Member[]) => members.filter(({ id }) => isFor(of, id));
// Those of them whose scores count, and who are waited for: a guest has no account to score with.
export const scorers = (of: For, members: Member[]) => going(of, members).filter(({ guest }) => !guest);
export const namesOf = (people: Member[]) => people.map(({ name }) => name).join(t('、', ', '));

// What adding a candidate to the trip has to say when only some come along: that everyone will see it, and who goes. TREK takes the
// travelers of a booking from nobody but its own form, so their names stand in the notes of one.
export function addingFor(of: For, members: Member[]) {
  if (!of.travelers) return null;
  const names = namesOf(going(of, members));
  return {
    seen: t('加入后，旅行的所有成员都看得到。', 'Once added, everyone in the trip can see it.'),
    ...(names && {
      line: t(`出行人：${names}`, `Travelers: ${names}`),
      written: t('出行人的名字写进备注。', ' The travelers are named in its notes.'),
    }),
  };
}

// As in TREK: a field with the faces and names of whoever comes along, which opens a list to tick them in. null is everyone, whoever joins
// the trip later included. `fixed` stays in it.
export function TravelersField({
  members,
  me,
  value,
  fixed,
  error,
  onChange,
}: {
  members: Member[];
  me: number;
  value: number[] | null;
  fixed?: number;
  error?: string;
  onChange: (value: number[] | null) => void;
}) {
  const { from, toggle, ...opened } = useOpened<HTMLButtonElement>();
  const label = t('出行人', 'Travelers');
  const chosen = going({ travelers: value }, members);
  const ids = value ?? members.map(({ id }) => id);
  const put = (next: number[]) => onChange(members.every(({ id }) => next.includes(id)) ? null : next);
  return (
    <Field part="travelers" label={label} hint={t('只有选中的人能看到这个对比。', 'Only those chosen can see this comparison.')} error={error}>
      <span className="select picks">
        <button
          type="button"
          ref={from}
          role="combobox"
          className="trek-input"
          aria-label={label}
          aria-invalid={!!error}
          aria-haspopup="dialog"
          aria-expanded={opened.open}
          onClick={toggle}
        >
          <span className="faces">
            {chosen.slice(0, 4).map((member) => (
              <Avatar key={member.id} member={member} bare />
            ))}
          </span>
          {chosen.length ? (
            <span>{value ? namesOf(chosen) : t(`全员（${members.length} 人）`, `Everyone (${members.length})`)}</span>
          ) : (
            <span className="sub">{t('选择出行人', 'Assign travelers')}</span>
          )}
        </button>
        <Icon name="down" />
        <Opened {...opened} from={from} title={label}>
          <div className="choosing">
            <Tick
              label={t('全员', 'Everyone')}
              checked={!value}
              mixed={!!value && chosen.length > 0}
              onChange={(on) => onChange(on ? null : members.filter(({ id }) => id === me).map(({ id }) => id))}
            />
            {members.map((member) => (
              <Tick
                key={member.id}
                icon={<Avatar member={member} bare />}
                label={
                  <>
                    {member.name}
                    {member.id === me && <span className="sub">{t('你', 'You')}</span>}
                    {member.guest && <span className="sub">{t('访客', 'Guest')}</span>}
                  </>
                }
                checked={ids.includes(member.id)}
                disabled={member.id === fixed}
                onChange={(on) => put(on ? [...ids, member.id] : ids.filter((id) => id !== member.id))}
              />
            ))}
            <p className="sub">{t('还没加入这次旅行的人，要先在 TREK 里邀请。', 'Anyone who is not in this trip yet has to be invited in TREK first.')}</p>
          </div>
        </Opened>
      </span>
    </Field>
  );
}

const FACES = 5;
// Whoever the open comparison is for. Many are a few and a number, and pressed it names them all. Whoever is `late` still has to score.
type PeopleProps = { comparison: Comparison; members: Member[]; late: Member[]; onEdit?: () => void };
export function People({ comparison, members, late, onEdit }: PeopleProps) {
  const { from, toggle, ...opened } = useOpened<HTMLButtonElement>();
  const people = going(comparison, members);
  const faces = (people.length > FACES ? people.slice(0, FACES - 1) : people).map((member) => (
    <Avatar key={member.id} member={member} late={late.includes(member)} />
  ));
  if (!people.length) return null;
  if (members.length === 1) return <span className="people">{faces}</span>;
  const label = t('出行人', 'Travelers');
  return (
    <>
      <button
        type="button"
        ref={from}
        className="people"
        aria-label={t(`${label}：${namesOf(people)}`, `${label}: ${namesOf(people)}`)}
        aria-haspopup="dialog"
        aria-expanded={opened.open}
        onClick={toggle}
      >
        {faces}
        {people.length > FACES && <b>+{people.length - faces.length}</b>}
      </button>
      <Opened {...opened} from={from} title={label}>
        <div className="going">
          <ul>
            {people.map((member) => (
              <li key={member.id}>
                <Avatar member={member} bare />
                <span>{member.name}</span>
                {late.includes(member) && <span className="sub">{t('尚未完成打分', 'Still scoring')}</span>}
              </li>
            ))}
          </ul>
          {comparison.travelers && <p className="sub">{t('只有出行人能看到这个对比。', 'Only its travelers can see this comparison.')}</p>}
          {onEdit && (
            <button
              type="button"
              className="link"
              onClick={() => {
                opened.onClose();
                onEdit();
              }}
            >
              {t('编辑出行人', 'Edit travelers')}
            </button>
          )}
        </div>
      </Opened>
    </>
  );
}

// Tells the owner of the trip why they see one that is for others.
export const Stranded = ({ onEdit }: { onEdit: () => void }) => (
  <p className="taken" role="status">
    <span className="grow">
      {t('出行人里已经没有能打开这个对比的人，现在只有你能看到它。', 'None of its travelers can open this comparison any more, so only you can see it.')}
    </span>
    <button type="button" className="tool" onClick={onEdit}>
      {t('重新选择出行人', 'Assign travelers again')}
    </button>
  </p>
);
