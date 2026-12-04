import { useRef, useState } from 'react';
import { AlertTriangle, CalendarClock, Flag, Pencil, UserRound, X } from 'lucide-react';
import type { Task, TaskPriority, UserRef } from '../../api/types';
import { localeTag, useI18n, type Locale } from '../../i18n';
import { localDay } from '../../lib/utils';
import { Avatar, AvatarStack, Badge, IconButton, Input, Popover } from '../../components/ui';
import { useUserSearch } from '../../components/Pickers';

/**
 * Kleine Bausteine rund um Aufgaben, die auch Seiten ohne Aufgabendialog brauchen (Auslastung, Administration).
 * Sie liegen getrennt, damit dort nicht der ganze Dialog samt Chat mitgeladen wird.
 */

export const PRIORITY_COLORS: Record<TaskPriority, string> = { low: 'gray', normal: 'blue', high: 'yellow', urgent: 'red' };

/** Fälligkeit in Kurzform – „14. Okt.“ bzw. “14 Oct”, je nach Sprache der Oberfläche */
export function formatDue(date: string | null, locale: Locale): string {
  if (!date) return '';
  const d = new Date(`${date}T00:00:00`);
  return d.toLocaleDateString(localeTag(locale), { day: '2-digit', month: 'short' });
}

/** Fälligkeitsangabe: rot bei Überfälligkeit, gelb bei „heute/morgen“. */
export function DueBadge({ task }: { task: Pick<Task, 'dueDate' | 'status' | 'overdue'> }) {
  const { t, locale } = useI18n();
  if (!task.dueDate) return null;
  const color = task.status === 'done' ? 'gray' : task.overdue ? 'red' : task.dueDate === localDay() || task.dueDate === localDay(1) ? 'yellow' : 'gray';
  return (
    <Badge color={color} title={t('tasks.due')}>
      {task.overdue && task.status !== 'done' ? <AlertTriangle size={11} /> : <CalendarClock size={11} />} {formatDue(task.dueDate, locale)}
    </Badge>
  );
}

export function PriorityBadge({ priority }: { priority: TaskPriority }) {
  const { t } = useI18n();
  if (priority === 'normal') return null;
  return (
    <Badge color={PRIORITY_COLORS[priority]}>
      <Flag size={11} /> {t(`tasks.priorities.${priority}`)}
    </Badge>
  );
}

/** Verantwortliche Person, dahinter die Mitwirkenden. */
export function TaskPeople({ task, size = 22 }: { task: Task; size?: number }) {
  const { t } = useI18n();
  if (!task.members.length) return task.assignee ? <Avatar user={task.assignee} size={size} title={task.assignee.displayName} /> : <UserRound size={16} className="faint" />;
  const people = task.assignee ? [task.assignee, ...task.members] : task.members;
  const names = people.map((p) => p.displayName).join(', ');
  return (
    <span className="task-people" title={names}>
      <AvatarStack users={people} max={3} size={size} />
      <span className="sr-only">
        {t('planning.involved')}: {names}
      </span>
    </span>
  );
}

/* ------------------------------ Personenauswahl ------------------------------ */

export function AssigneePicker({ value, onChange, disabled }: { value: UserRef | null; onChange: (user: UserRef | null) => void; disabled?: boolean }) {
  const { t } = useI18n();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { data } = useUserSearch(q);
  if (disabled) {
    return value ? (
      <div className="subject-row">
        <Avatar user={value} size={24} />
        <span className="grow truncate">{value.displayName}</span>
      </div>
    ) : (
      <span className="faint">—</span>
    );
  }
  if (value && !open) {
    return (
      <div className="subject-row">
        <Avatar user={value} size={24} />
        <span className="grow truncate">{value.displayName}</span>
        <IconButton icon={X} label={t('common.remove')} onClick={() => onChange(null)} />
        <IconButton icon={Pencil} label={t('common.edit')} onClick={() => setOpen(true)} />
      </div>
    );
  }
  return (
    <div ref={ref}>
      <Input
        icon={UserRound}
        value={q}
        autoFocus={open}
        placeholder={t('tasks.assigneePlaceholder')}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
      />
      <Popover anchor={ref.current} open={open && (data?.length ?? 0) > 0} onClose={() => setOpen(false)} matchWidth>
        <div className="picker-list">
          {(data ?? []).map((u) => (
            <button
              key={u.id}
              type="button"
              className="picker-item"
              onClick={() => {
                onChange(u);
                setQ('');
                setOpen(false);
              }}
            >
              <Avatar user={u} size={24} />
              <span className="grow">
                <div>{u.displayName}</div>
                <div className="picker-sub">@{u.username}</div>
              </span>
            </button>
          ))}
        </div>
      </Popover>
    </div>
  );
}
