import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, Flag, FolderKanban, Plus, Search, ShieldAlert, Target } from 'lucide-react';
import { api } from '../../api/client';
import { useSpaces } from '../../api/hooks';
import type { Project } from '../../api/types';
import { localeTag, useI18n } from '../../i18n';
import { useCountUp } from '../../lib/motion';
import { Avatar, Badge, Button, EmptyState, ErrorView, Input, Loading, Modal, PageHeader, Select, cx } from '../../components/ui';
import { ymd } from './TaskCalendar';
import { LocationBadge, RiskBadge, TeamBadge } from './PlannerFields';

type Status = 'planning' | 'active' | 'paused' | 'done';
type Filter = 'all' | Status;

const STATUS_KEY = { planning: 'Planning', active: 'Active', paused: 'Paused', done: 'Done' } as const;

/**
 * Der von Hand gesetzte Projektstatus gilt. Ohne ihn ist ein Projekt „in Planung“, solange nichts begonnen ist,
 * „abgeschlossen“, wenn alles erledigt ist – dazwischen „in Arbeit“.
 */
export function projectStatus(project: Pick<Project, 'counts' | 'summary' | 'status'>): Status {
  if (project.status) return project.status;
  const { total, done } = project.counts;
  if (total === 0) return 'planning';
  if (done === total) return 'done';
  return done > 0 || project.summary.doing > 0 ? 'active' : 'planning';
}

const percent = (project: Pick<Project, 'counts'>) => (project.counts.total ? Math.round((project.counts.done / project.counts.total) * 100) : 0);
const dayDiff = (date: string) => Math.round((new Date(`${date}T00:00:00`).getTime() - new Date(`${ymd(new Date())}T00:00:00`).getTime()) / 86400000);

/** „Projekte“: alle Pläne der sichtbaren Bereiche als Karten – mit Fortschrittsring, nächstem Termin und Beteiligten. */
export default function ProjectsPage() {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [teamFilter, setTeamFilter] = useState(0);
  const [locationFilter, setLocationFilter] = useState(0);
  const [choosing, setChoosing] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ['projects'],
    queryFn: () => api.get<{ items: Project[] }>('/api/v1/projects'),
  });

  const items = useMemo(() => {
    const list = (data?.items ?? []).map((project) => ({ project, status: projectStatus(project) }));
    const order: Record<Status, number> = { active: 0, planning: 1, paused: 2, done: 3 };
    // In Arbeit zuerst, innerhalb davon der nächste Termin vorn; Abgeschlossene zuletzt
    return list.sort((a, b) => order[a.status] - order[b.status] || (a.project.summary.nextTask?.dueDate ?? '9999').localeCompare(b.project.summary.nextTask?.dueDate ?? '9999') || a.project.name.localeCompare(b.project.name));
  }, [data]);

  const counts = useMemo(() => {
    const of = (status: Status) => items.filter((x) => x.status === status).length;
    return { all: items.length, active: of('active'), planning: of('planning'), paused: of('paused'), done: of('done') };
  }, [items]);
  const monthEnd = ymd(new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0));
  const monthStart = ymd(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const running = items.filter((x) => x.status !== 'done' && x.status !== 'paused');
  const troubled = (p: Project) => p.counts.overdue > 0 || p.summary.targetState === 'late' || p.summary.targetState === 'atRisk';
  const onTrack = running.length ? Math.round((running.filter((x) => !troubled(x.project)).length / running.length) * 100) : 100;
  const dueThisMonth = running.filter((x) => x.project.summary.dueDate && x.project.summary.dueDate >= monthStart && x.project.summary.dueDate <= monthEnd).length;

  const needle = query.trim().toLowerCase();
  const named = (list: { id: number; name: string }[]) => [...new Map(list.map((x) => [x.id, x])).values()].sort((a, b) => a.name.localeCompare(b.name));
  const teams = named(items.flatMap((x) => (x.project.team ? [x.project.team] : [])));
  const locations = named(items.flatMap((x) => x.project.locations));
  const haystack = (p: Project) =>
    [p.name, p.spaceName, p.description, p.team?.name, ...p.locations.map((l) => l.name), ...p.leads.map((u) => u.displayName), ...p.leadTeams.map((x) => x.name)].join(' ').toLowerCase();
  const shown = items.filter(
    (x) =>
      (filter === 'all' || x.status === filter) &&
      (!teamFilter || x.project.team?.id === teamFilter) &&
      (!locationFilter || x.project.locations.some((l) => l.id === locationFilter)) &&
      (!needle || haystack(x.project).includes(needle)),
  );

  if (isLoading) return <Loading />;
  if (error) return <ErrorView error={error} />;

  return (
    <div className="container container-wide projects-page">
      <PageHeader
        icon={FolderKanban}
        title={t('planner.projects.title')}
        subtitle={t('planner.projects.subtitle')}
        actions={
          <Button variant="primary" icon={Plus} onClick={() => setChoosing(true)}>
            {t('planner.projects.newProject')}
          </Button>
        }
      />

      {items.length === 0 ? (
        <EmptyState icon={FolderKanban} title={t('planner.projects.empty')} text={t('planner.projects.emptyHint')} />
      ) : (
        <>
          <div className="plan-stats stagger">
            <Stat label={t('planner.projects.statActive')} value={counts.active} />
            <Stat label={t('planner.projects.statDone')} value={counts.done} />
            <Stat label={t('planner.projects.statOnTrack')} value={onTrack} suffix=" %" />
            <Stat label={t('planner.projects.statDueMonth')} value={dueThisMonth} />
          </div>

          <div className="projects-bar">
            <div className="cal-modes" role="group" aria-label={t('planner.projects.title')}>
              {(['all', 'active', 'planning', 'paused', 'done'] as const)
                // „Pausiert“ erscheint nur, wenn es so ein Projekt gibt
                .filter((value) => value !== 'paused' || counts.paused > 0 || filter === 'paused')
                .map((value) => (
                  <button key={value} type="button" className={cx('cal-mode', filter === value && 'active')} aria-pressed={filter === value} onClick={() => setFilter(value)}>
                    {t(`planner.projects.filter${value === 'all' ? 'All' : STATUS_KEY[value]}`)}
                    <span className="cal-mode-count">{counts[value]}</span>
                  </button>
                ))}
            </div>
            {teams.length > 0 && (
              <Select value={String(teamFilter)} onChange={(e) => setTeamFilter(Number(e.target.value))} aria-label={t('planning.filterTeam')} className="board-filter">
                <option value="0">{t('planning.allTeams')}</option>
                {teams.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </Select>
            )}
            {locations.length > 0 && (
              <Select value={String(locationFilter)} onChange={(e) => setLocationFilter(Number(e.target.value))} aria-label={t('planning.filterLocation')} className="board-filter">
                <option value="0">{t('planning.allLocations')}</option>
                {locations.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </Select>
            )}
            <label className="projects-search">
              <Search size={15} aria-hidden="true" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('planner.projects.search')} aria-label={t('planner.projects.searchLabel')} />
            </label>
          </div>

          {shown.length === 0 ? (
            <p className="muted">{t('planner.projects.noMatch')}</p>
          ) : (
            <div className="project-grid">
              {shown.map(({ project, status }, index) => (
                <ProjectCard key={project.id} project={project} status={status} index={index} locale={locale} />
              ))}
            </div>
          )}
        </>
      )}

      {choosing && (
        <ChooseSpaceForPlan
          onClose={() => setChoosing(false)}
          onChoose={(key) => {
            setChoosing(false);
            navigate(`/s/${encodeURIComponent(key)}/tasks?new=1`);
          }}
        />
      )}
    </div>
  );
}

function Stat({ label, value, suffix = '' }: { label: string; value: number; suffix?: string }) {
  return (
    <div className="plan-stat">
      <span className="plan-stat-label">{label}</span>
      <CountedValue value={value} suffix={suffix} />
    </div>
  );
}

function CountedValue({ value, suffix }: { value: number; suffix: string }) {
  const shown = useCountUp(value, 700) ?? value;
  return (
    <span className="plan-stat-value">
      {shown}
      {suffix}
    </span>
  );
}

/** Fortschrittsring: der Bogen zeichnet sich beim Erscheinen von null bis zum Wert. */
function Ring({ value, done }: { value: number; done: boolean }) {
  const radius = 21;
  const circumference = 2 * Math.PI * radius;
  const shown = useCountUp(value, 900) ?? value;
  return (
    <span className={cx('ring', done && 'is-done')} role="img" aria-label={`${value} %`}>
      <svg viewBox="0 0 52 52" aria-hidden="true">
        <circle className="ring-track" cx="26" cy="26" r={radius} />
        <circle className="ring-arc" cx="26" cy="26" r={radius} strokeDasharray={circumference} strokeDashoffset={circumference * (1 - value / 100)} transform="rotate(-90 26 26)" />
      </svg>
      <span className="ring-text" aria-hidden="true">
        {shown}%
      </span>
    </span>
  );
}

function ProjectCard({ project, status, index, locale }: { project: Project; status: Status; index: number; locale: 'de' | 'en' }) {
  const { t } = useI18n();
  const tag = localeTag(locale);
  const value = percent(project);
  const next = project.summary.nextTask;
  const when = (date: string) => {
    const diff = dayDiff(date);
    if (diff < 0) return diff === -1 ? t('planner.projects.overdueOneDay') : t('planner.projects.overdueDays', { n: -diff });
    if (diff === 0) return t('planner.projects.todayDue');
    return diff === 1 ? t('planner.projects.inOneDay') : t('planner.projects.inDays', { n: diff });
  };
  const fmt = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString(tag, { day: 'numeric', month: 'short' });
  const target = project.summary.targetState;
  const late = project.counts.overdue > 0 || target === 'late';
  const leads = [...project.leads.map((u) => u.displayName), ...project.leadTeams.map((x) => x.name)];
  const facts = project.priority !== 'normal' || !!project.risk || !!project.team || project.locations.length > 0 || !!project.targetDate || project.summary.highRisk > 0;

  return (
    <Link
      to={`/s/${encodeURIComponent(project.spaceKey)}/tasks?board=${project.id}`}
      className={cx('project-card', `status-${status}`, late && status !== 'done' && 'late')}
      style={{ ['--i' as string]: Math.min(index, 10), ['--space-color' as string]: project.spaceColor ?? undefined }}
      aria-label={`${project.name} – ${t('planner.projects.open')}`}
      data-spot=""
    >
      <div className="project-head">
        <span className="project-icon" aria-hidden="true">
          {project.spaceIcon ?? '📘'}
        </span>
        <div className="project-title">
          <span className="project-name">{project.name}</span>
          <span className="project-meta">
            <span className={cx('project-status', `status-${status}`)}>
              <i aria-hidden="true" />
              {t(`planner.projects.status${STATUS_KEY[status]}`)}
            </span>
            <span className="project-space">{project.spaceName}</span>
          </span>
        </div>
      </div>

      <p className="project-desc">{project.description || ' '}</p>

      {facts && (
        <div className="project-badges">
          {project.targetDate && (
            <Badge color={target === 'late' ? 'red' : target === 'atRisk' ? 'yellow' : 'gray'} title={target === 'late' ? t('planning.targetLate') : target === 'atRisk' ? t('planning.targetAtRisk') : undefined}>
              <Target size={11} aria-hidden="true" /> {t('planning.targetDate')}: {fmt(project.targetDate)}
              {(target === 'late' || target === 'atRisk') && <span className="sr-only"> – {target === 'late' ? t('planning.targetLate') : t('planning.targetAtRisk')}</span>}
            </Badge>
          )}
          {project.priority !== 'normal' && (
            <Badge color={project.priority === 'urgent' ? 'red' : project.priority === 'high' ? 'yellow' : 'gray'}>
              <Flag size={11} aria-hidden="true" /> {t(`tasks.priorities.${project.priority}`)}
            </Badge>
          )}
          <RiskBadge risk={project.risk} note={project.riskNote} />
          {project.summary.highRisk > 0 && (
            <Badge color="red">
              <ShieldAlert size={11} aria-hidden="true" /> {project.summary.highRisk === 1 ? t('planning.highRiskOne') : t('planning.highRiskMany', { n: project.summary.highRisk })}
            </Badge>
          )}
          <TeamBadge team={project.team} />
          <LocationBadge locations={project.locations} />
        </div>
      )}
      {leads.length > 0 && (
        <p className="project-lead-line small truncate" title={leads.join(', ')}>
          <span className="muted">{t('planning.leads')}:</span> {leads.join(', ')}
        </p>
      )}

      <div className="project-next">
        <Ring value={value} done={status === 'done'} />
        <div className="project-next-body">
          <span className="project-next-label">{status === 'done' ? t('planner.projects.allDone') : t('planner.projects.nextDate')}</span>
          {status === 'done' ? (
            <span className="project-next-title">{t('planner.projects.progress', { n: 100 })}</span>
          ) : next ? (
            <>
              <span className="project-next-title" title={next.title}>
                {next.title}
              </span>
              <span className={cx('project-next-date', dayDiff(next.dueDate) < 0 && 'danger')}>
                {fmt(next.dueDate)} · {when(next.dueDate)}
              </span>
            </>
          ) : (
            <span className="project-next-title muted">{project.counts.total ? t('planner.projects.noDate') : t('planner.projects.noTasks')}</span>
          )}
        </div>
      </div>

      <div className="project-foot">
        <span className="avatar-stack">
          {project.summary.assignees.map((user) => (
            <Avatar key={user.id} user={user} size={26} title={user.displayName} />
          ))}
          {project.summary.assigneeCount > project.summary.assignees.length && (
            <span className="avatar avatar-more" style={{ width: 26, height: 26 }} title={t('planner.projects.people', { n: project.summary.assigneeCount })}>
              +{project.summary.assigneeCount - project.summary.assignees.length}
            </span>
          )}
        </span>
        <span className="project-count">{t('planner.projects.tasks', { done: project.counts.done, total: project.counts.total })}</span>
        {project.summary.dueDate && (
          <span className="project-end">
            <CalendarDays size={13} aria-hidden="true" /> {fmt(project.summary.dueDate)}
          </span>
        )}
      </div>
    </Link>
  );
}

/** Auswahl des Bereichs für einen neuen Plan – dort öffnet sich der Dialog „Neuer Plan“. */
function ChooseSpaceForPlan({ onClose, onChoose }: { onClose: () => void; onChoose: (key: string) => void }) {
  const { t } = useI18n();
  const { data, isLoading } = useSpaces({}, true);
  const spaces = (data ?? []).filter((s) => s.can.create && !s.archivedAt);
  return (
    <Modal open onClose={onClose} title={t('planner.projects.newProject')} size="sm">
      <p className="muted mb-2">{t('planner.projects.chooseSpace')}</p>
      {isLoading && <Loading />}
      {!isLoading && spaces.length === 0 && <EmptyState compact title={t('planner.projects.noSpace')} />}
      <div className="list">
        {spaces.map((s) => (
          <button key={s.key} type="button" className="list-item" onClick={() => onChoose(s.key)}>
            <span className="space-icon" style={{ width: 30, height: 30, fontSize: 16 }}>
              {s.icon ?? '📘'}
            </span>
            <span className="list-item-body">
              <div className="list-item-title">{s.name}</div>
              <div className="list-item-meta">{s.kind === 'personal' ? t('spaces.personal') : s.key}</div>
            </span>
          </button>
        ))}
      </div>
    </Modal>
  );
}
