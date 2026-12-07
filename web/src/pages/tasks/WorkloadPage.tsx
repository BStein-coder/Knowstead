import { Fragment, createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ChevronDown, ChevronLeft, ChevronRight, Gauge, ShieldCheck, Users } from 'lucide-react';
import { api } from '../../api/client';
import type { Task, Workload, WorkloadEntry, WorkloadPerson, WorkloadTaskRef, WorkloadTeam } from '../../api/types';
import { useAuth } from '../../lib/auth';
import { localeTag, useI18n } from '../../i18n';
import { isoWeek, localDay } from '../../lib/utils';
import { Alert, Avatar, Button, EmptyState, ErrorView, IconButton, Loading, PageHeader, Popover, Select, Tabs, cx } from '../../components/ui';
import { DueBadge, PriorityBadge } from './TaskBasics';
import { RiskBadge } from './PlannerFields';

type View = 'people' | 'teams';
type Sort = 'load' | 'name';
type Week = Workload['weeks'][number];

/** Kapazität einer Woche: Wochenstunden, anteilig für die noch verbleibenden Arbeitstage. */
export const weekCapacity = (weekly: number, week: Week) => (weekly * week.workdays) / 5;

/** Stufe der Auslastung: leer, bis 50 %, bis 80 %, bis 100 % oder darüber. */
export function loadLevel(hours: number, capacity: number): 'none' | 'low' | 'mid' | 'high' | 'over' {
  if (hours <= 0) return 'none';
  if (capacity <= 0) return 'over';
  const ratio = hours / capacity;
  // Rundungsreste sollen eine genau volle Woche nicht als Überlast zeigen
  if (ratio > 1.001) return 'over';
  return ratio > 0.8 ? 'high' : ratio > 0.5 ? 'mid' : 'low';
}

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

/** Verplante Stunden im Zeitraum im Verhältnis zur Kapazität – Reihenfolge „höchste Auslastung zuerst“. */
function ratioOf(entry: WorkloadEntry, weekly: number, weeks: Week[]): number {
  const capacity = sum(weeks.map((w) => weekCapacity(weekly, w)));
  return capacity > 0 ? sum(entry.hours) / capacity : sum(entry.hours) > 0 ? Number.MAX_SAFE_INTEGER : 0;
}

const isOverloaded = (entry: WorkloadEntry, weekly: number, weeks: Week[]) => weeks.some((w, i) => loadLevel(entry.hours[i], weekCapacity(weekly, w)) === 'over');

/** Die Wochenzelle, deren Aufgaben gerade zu sehen sind */
interface Peek {
  key: string;
  anchor: HTMLElement;
  name: string;
  week: Week;
  summary: string;
  items: WorkloadEntry['weekTasks'][number];
  /** Aufgaben der Woche aus Bereichen, die ich nicht lesen darf */
  hidden: number;
  /** angeklickt: bleibt stehen, bis man es schließt */
  pinned: boolean;
  /** per Tastatur geöffnet: Der Fokus wandert zur ersten Aufgabe */
  focus: boolean;
}

type PeekTarget = Omit<Peek, 'pinned' | 'focus'>;

interface PeekControl {
  openKey: string | null;
  hover: (target: PeekTarget) => void;
  leave: () => void;
  stay: () => void;
  toggle: (target: PeekTarget, keyboard: boolean) => void;
  close: () => void;
}

const PeekContext = createContext<PeekControl | null>(null);

/**
 * Überfahren zeigt die Aufgaben einer Woche nach kurzem Zögern (sonst klappte beim Durchqueren der Tabelle alles
 * auf); ist schon eins offen, wechselt es sofort. Ein Klick hält es fest – so geht es auch mit Tastatur und Finger.
 */
function usePeek() {
  const [peek, setPeek] = useState<Peek | null>(null);
  const latest = useRef<Peek | null>(null);
  const timer = useRef(0);
  useEffect(() => {
    latest.current = peek;
  }, [peek]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const control = useMemo(() => {
    const later = (ms: number, run: () => void) => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(run, ms);
    };
    return {
      hover(target: PeekTarget) {
        const open = latest.current;
        if (open?.pinned) return;
        if (open?.key === target.key) return window.clearTimeout(timer.current);
        later(open ? 0 : 250, () => setPeek({ ...target, pinned: false, focus: false }));
      },
      leave() {
        if (latest.current?.pinned) return;
        later(200, () => setPeek((current) => (current?.pinned ? current : null)));
      },
      stay() {
        window.clearTimeout(timer.current);
      },
      toggle(target: PeekTarget, keyboard: boolean) {
        window.clearTimeout(timer.current);
        setPeek((current) => (current?.key === target.key && current.pinned ? null : { ...target, pinned: true, focus: keyboard }));
      },
      close() {
        window.clearTimeout(timer.current);
        setPeek(null);
      },
    };
  }, []);
  return { peek, control };
}

function useHours() {
  const { locale } = useI18n();
  return useMemo(() => {
    const format = new Intl.NumberFormat(localeTag(locale), { maximumFractionDigits: 1 });
    return (value: number) => format.format(value);
  }, [locale]);
}

/** „Auslastung“: Restaufwand je Person oder Team und Kalenderwoche im Verhältnis zur Wochenkapazität. */
export default function WorkloadPage() {
  const { t, locale } = useI18n();
  const hoursText = useHours();
  const [view, setView] = useState<View>('people');
  const [weekCount, setWeekCount] = useState(6);
  const [shift, setShift] = useState(0);
  const [teamFilter, setTeamFilter] = useState(0);
  const [sort, setSort] = useState<Sort>('load');
  const [expanded, setExpanded] = useState<string[]>([]);
  const { peek, control } = usePeek();
  const peekContext = useMemo<PeekControl>(() => ({ ...control, openKey: peek?.key ?? null }), [control, peek]);
  // Andere Ansicht, anderer Zeitraum: Die Zelle unter dem Fenster gibt es so nicht mehr
  useEffect(() => control.close(), [control, view, shift, weekCount, teamFilter, sort]);

  const from = localDay(shift * 7);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['planner', 'workload', from, weekCount],
    queryFn: () => api.get<Workload>('/api/v1/planner/workload', { from, weeks: weekCount }),
    placeholderData: (previous) => previous,
  });

  const weeks = useMemo(() => data?.weeks ?? [], [data]);
  const people = useMemo(() => {
    const list = (data?.people ?? []).filter((p) => !teamFilter || p.teamIds.includes(teamFilter));
    const byName = (a: WorkloadPerson, b: WorkloadPerson) => a.user.displayName.localeCompare(b.user.displayName);
    return [...list].sort(sort === 'name' ? byName : (a, b) => ratioOf(b, b.capacity, weeks) - ratioOf(a, a.capacity, weeks) || b.open - a.open || byName(a, b));
  }, [data, teamFilter, sort, weeks]);
  const teams = useMemo(() => {
    const byName = (a: WorkloadTeam, b: WorkloadTeam) => a.name.localeCompare(b.name);
    return [...(data?.teams ?? [])].sort(sort === 'name' ? byName : (a, b) => ratioOf(b, b.capacity, weeks) - ratioOf(a, a.capacity, weeks) || byName(a, b));
  }, [data, sort, weeks]);

  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorView error={error} onRetry={() => void refetch()} />;

  const showTeams = data.all && view === 'teams';
  const planned = sum(people.map((p) => sum(p.hours)));
  const capacity = sum(people.map((p) => sum(weeks.map((w) => weekCapacity(p.capacity, w)))));
  const overloaded = people.filter((p) => isOverloaded(p, p.capacity, weeks)).length;
  const unestimated = sum((showTeams ? teams : people).map((x) => x.unestimated));
  const toggle = (key: string) => setExpanded((current) => (current.includes(key) ? current.filter((k) => k !== key) : [...current, key]));

  return (
    <div className="container container-wide workload-page">
      <PageHeader icon={Gauge} title={t('planning.workload.title')} subtitle={t('planning.workload.subtitle')} />
      {!data.all && <Alert variant="info">{t('planning.workload.ownOnly')}</Alert>}

      <div className="plan-stats">
        <div className="plan-stat">
          <span className="plan-stat-label">{data.all ? t('planning.workload.statOverloaded') : t('planning.workload.statOverWeeks')}</span>
          <span className={cx('plan-stat-value', overloaded > 0 && 'danger')}>
            {data.all ? overloaded : weeks.filter((w, i) => people[0] && loadLevel(people[0].hours[i], weekCapacity(people[0].capacity, w)) === 'over').length}
          </span>
        </div>
        <div className="plan-stat">
          <span className="plan-stat-label">{t('planning.workload.statPlanned')}</span>
          <span className="plan-stat-value">
            {t('planning.workload.hoursShort', { n: hoursText(planned) })}
          </span>
          <span className="plan-stat-note">{t('planning.workload.ofCapacity', { n: hoursText(capacity) })}</span>
        </div>
        <div className="plan-stat">
          <span className="plan-stat-label">{t('planning.workload.statUnscheduled')}</span>
          <span className="plan-stat-value">{sum(people.map((p) => p.unscheduled.tasks))}</span>
          <span className="plan-stat-note">{t('planning.workload.unscheduledNote')}</span>
        </div>
        {data.all && (
          <div className="plan-stat">
            <span className="plan-stat-label">{t('planning.workload.statUnassigned')}</span>
            <span className="plan-stat-value">{data.unassigned.tasks}</span>
            <span className="plan-stat-note">{t('planning.workload.hoursShort', { n: hoursText(data.unassigned.hours) })}</span>
          </div>
        )}
      </div>

      <div className="workload-bar">
        {data.all && (
          <Tabs
            value={view}
            onChange={setView}
            items={[
              { value: 'people', label: t('planning.workload.people'), count: data.people.length },
              { value: 'teams', label: t('planning.workload.teams'), count: data.teams.length },
            ]}
          />
        )}
        {data.all && !showTeams && data.teams.length > 0 && (
          <Select value={String(teamFilter)} onChange={(e) => setTeamFilter(Number(e.target.value))} aria-label={t('planning.filterTeam')} className="board-filter">
            <option value="0">{t('planning.allTeams')}</option>
            {data.teams.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </Select>
        )}
        {data.all && (
          <Select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label={t('planning.workload.sort')} className="board-filter">
            <option value="load">{t('planning.workload.sortLoad')}</option>
            <option value="name">{t('planning.workload.sortName')}</option>
          </Select>
        )}
        <span className="spacer" />
        <Select value={String(weekCount)} onChange={(e) => setWeekCount(Number(e.target.value))} aria-label={t('planning.workload.range')} className="board-filter">
          {[4, 6, 8, 12].map((n) => (
            <option key={n} value={n}>
              {t('planning.workload.weeks', { n })}
            </option>
          ))}
        </Select>
        <div className="row gap-xs">
          <IconButton icon={ChevronLeft} label={t('planning.workload.earlier')} disabled={shift <= 0} onClick={() => setShift(Math.max(0, shift - weekCount))} />
          <Button size="sm" disabled={shift === 0} onClick={() => setShift(0)}>
            {t('planning.workload.now')}
          </Button>
          <IconButton icon={ChevronRight} label={t('planning.workload.later')} disabled={shift >= 104} onClick={() => setShift(shift + weekCount)} />
        </div>
      </div>

      {unestimated > 0 && <Alert variant="info">{unestimated === 1 ? t('planning.workload.unestimatedOne') : t('planning.workload.unestimated', { n: unestimated })}</Alert>}

      {(showTeams ? teams.length : people.length) === 0 ? (
        <EmptyState icon={Users} title={showTeams ? t('planning.workload.noTeams') : t('planning.workload.noPeople')} text={showTeams ? t('planning.workload.noTeamsHint') : undefined} />
      ) : (
        <div className="table-wrap workload-wrap">
          <PeekContext.Provider value={peekContext}>
            <table className="table workload-table">
              <caption className="sr-only">{t('planning.workload.caption')}</caption>
              <thead>
                <tr>
                  <th scope="col">{showTeams ? t('planning.team') : t('planning.workload.person')}</th>
                  {weeks.map((week) => (
                    <th scope="col" key={week.start} className="workload-week">
                      <span>{t('tasks.weekShort', { n: isoWeek(week.start) })}</span>
                      <span className="workload-week-days">{weekRange(week, localeTag(locale))}</span>
                      {week.workdays > 0 && week.workdays < 5 && <span className="workload-week-days">{week.workdays === 1 ? t('planning.workload.oneDayLeft') : t('planning.workload.daysLeft', { n: week.workdays })}</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {showTeams
                  ? teams.map((team) => {
                      const key = `team-${team.id}`;
                      const open = expanded.includes(key);
                      const members = data.people.filter((p) => team.memberIds.includes(p.user.id));
                      return (
                        <Fragment key={key}>
                          <LoadRow
                            rowKey={key}
                            entry={team}
                            weekly={team.capacity}
                            weeks={weeks}
                            open={open}
                            onToggle={() => toggle(key)}
                            name={team.name}
                            icon={
                              <span className="group-icon" style={{ width: 28, height: 28 }}>
                                <Users size={15} aria-hidden="true" />
                              </span>
                            }
                            facts={[
                              team.memberIds.length === 1 ? t('planning.workload.oneMember') : t('planning.workload.members', { n: team.memberIds.length }),
                              team.unassigned > 0 ? t('planning.workload.teamUnassigned', { n: team.unassigned }) : '',
                            ]}
                          />
                          {open && members.map((p) => <PersonRow key={`${key}-${p.user.id}`} person={p} weeks={weeks} nested expanded={expanded} onToggle={toggle} prefix={`${key}-`} />)}
                          {open && team.unassigned > 0 && (
                            <tr className="workload-detail">
                              <td colSpan={weeks.length + 1}>
                                <div className="workload-detail-body">
                                  <h4>{t('planning.workload.teamUnassignedTitle')}</h4>
                                  <TaskList query={{ team: team.id }} filter={(task) => !task.assignee && !task.members.length} />
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })
                  : people.map((p) => <PersonRow key={p.user.id} person={p} weeks={weeks} expanded={expanded} onToggle={toggle} />)}
              </tbody>
            </table>
          </PeekContext.Provider>
          {peek && <WeekPeek peek={peek} refs={data.taskRefs} control={control} />}
        </div>
      )}

      <ul className="workload-legend" aria-label={t('planning.workload.legend')}>
        {(['low', 'mid', 'high', 'over'] as const).map((level) => (
          <li key={level}>
            <span className={cx('load-swatch', `load-${level}`)} aria-hidden="true">
              {level === 'over' && <AlertTriangle size={10} />}
            </span>
            {t(`planning.workload.level.${level}`)}
          </li>
        ))}
        <li>
          <span className="load-swatch load-open" aria-hidden="true" />
          {t('planning.workload.legendOpen')}
        </li>
      </ul>
      <p className="small muted">
        {t('planning.workload.peekHint')} {t('planning.workload.method')}
      </p>
    </div>
  );
}

/** Die Aufgaben hinter einer Wochenzelle – nur, was ich lesen darf; der Rest als Anzahl. */
function WeekPeek({ peek, refs, control }: { peek: Peek; refs: Record<number, WorkloadTaskRef>; control: Omit<PeekControl, 'openKey'> }) {
  const { t, locale } = useI18n();
  const hoursText = useHours();
  const body = useRef<HTMLDivElement>(null);
  const tag = localeTag(locale);
  const today = localDay();
  useEffect(() => {
    if (!peek.focus) return;
    const frame = requestAnimationFrame(() => body.current?.querySelector<HTMLElement>('a')?.focus());
    return () => cancelAnimationFrame(frame);
  }, [peek]);
  const date = (day: string, weekday: boolean) =>
    new Date(`${day}T00:00:00Z`).toLocaleDateString(tag, { ...(weekday ? { weekday: 'short' as const } : {}), day: 'numeric', month: 'numeric', timeZone: 'UTC' });
  const close = () => {
    const inside = !!body.current?.contains(document.activeElement);
    control.close();
    if (inside) peek.anchor.focus();
  };
  const week = t('tasks.weekShort', { n: isoWeek(peek.week.start) });
  return (
    <Popover anchor={peek.anchor} open onClose={close} placement="bottom-start">
      <div
        ref={body}
        className="load-peek"
        role="dialog"
        aria-label={`${peek.name} · ${week}`}
        onPointerEnter={control.stay}
        onPointerLeave={(e) => e.pointerType === 'mouse' && control.leave()}
        onBlur={(e) => {
          // Mit der Tastatur hinausgewandert: schließen; landet der Fokus nirgends, zurück zur Woche
          const next = e.relatedTarget as Node | null;
          if (!peek.pinned || (next && (e.currentTarget.contains(next) || peek.anchor.contains(next)))) return;
          control.close();
          if (!next) peek.anchor.focus();
        }}
      >
        <div className="load-peek-head">
          <strong>{peek.name}</strong>
          <span className="muted small">
            {week} · {weekRange(peek.week, tag)}
          </span>
        </div>
        <p className="load-peek-summary">{peek.summary}</p>
        {peek.items.length > 0 && (
          <>
            <div className="load-peek-cols" aria-hidden="true">
              <span>{t('planning.workload.peekTask')}</span>
              <span>{t('planning.workload.peekWeekHours')}</span>
            </div>
            <ul className="load-peek-list">
              {peek.items.map(({ id, hours }) => {
                const ref = refs[id];
                if (!ref) return null;
                const overdue = !!ref.dueDate && ref.dueDate < today;
                const thisWeek = !!ref.dueDate && ref.dueDate >= peek.week.start && ref.dueDate <= peek.week.end;
                return (
                  <li key={id}>
                    <Link to={`/s/${encodeURIComponent(ref.spaceKey)}/tasks?board=${ref.boardId}&task=${id}`}>{ref.title}</Link>
                    <span className="load-peek-hours">
                      {hours === null ? <span className="faint">{t('planning.workload.noEffort')}</span> : t('planning.workload.hoursShort', { n: hoursText(hours) })}
                    </span>
                    <span className="load-peek-meta">
                      {(ref.priority === 'high' || ref.priority === 'urgent') && <PriorityBadge priority={ref.priority} />}
                      <span>
                        {ref.spaceName} · {ref.boardName}
                        {ref.dueDate && (
                          <span className={cx(overdue ? 'workload-overdue' : thisWeek && 'load-peek-due')}>
                            {' · '}
                            {overdue ? t('planning.workload.peekOverdue', { date: date(ref.dueDate, false) }) : t('planning.workload.peekDue', { date: date(ref.dueDate, thisWeek) })}
                          </span>
                        )}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        {peek.hidden > 0 && <p className="load-peek-hidden">{peek.hidden === 1 ? t('planning.workload.peekHiddenOne') : t('planning.workload.peekHidden', { n: peek.hidden })}</p>}
      </div>
    </Popover>
  );
}

function weekRange(week: Week, tag: string): string {
  const day = (value: string) => new Date(`${value}T00:00:00Z`).toLocaleDateString(tag, { day: 'numeric', month: 'numeric', timeZone: 'UTC' });
  // Gezeigt werden die Arbeitstage Montag bis Freitag
  const friday = new Date(Date.parse(`${week.start}T00:00:00Z`) + 4 * 86400000).toISOString().slice(0, 10);
  return `${day(week.start)} – ${day(friday)}`;
}

function PersonRow({ person, weeks, expanded, onToggle, nested, prefix = '' }: { person: WorkloadPerson; weeks: Week[]; expanded: string[]; onToggle: (key: string) => void; nested?: boolean; prefix?: string }) {
  const { t } = useI18n();
  const hoursText = useHours();
  const { isAdmin } = useAuth();
  const key = `${prefix}person-${person.user.id}`;
  const open = expanded.includes(key);
  return (
    <>
      <LoadRow
        rowKey={key}
        entry={person}
        weekly={person.capacity}
        weeks={weeks}
        open={open}
        nested={nested}
        onToggle={() => onToggle(key)}
        name={person.user.displayName}
        icon={<Avatar user={person.user} size={28} />}
        facts={[t('planning.workload.weeklyHours', { n: hoursText(person.capacity) })]}
      />
      {open && (
        <tr className="workload-detail">
          <td colSpan={weeks.length + 1}>
            <div className="workload-detail-body">
              <TaskList query={{ assignee: person.user.id }} />
              {person.hidden > 0 && <p className="small muted">{person.hidden === 1 ? t('planning.workload.hiddenOne') : t('planning.workload.hidden', { n: person.hidden })}</p>}
              {isAdmin && (
                <Link className="small" to={`/admin/access?user=${person.user.id}`}>
                  <ShieldCheck size={13} aria-hidden="true" /> {t('planning.workload.inspect')}
                </Link>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function LoadRow({
  rowKey,
  entry,
  weekly,
  weeks,
  open,
  onToggle,
  name,
  icon,
  facts,
  nested,
}: {
  rowKey: string;
  entry: WorkloadEntry;
  weekly: number;
  weeks: Week[];
  open: boolean;
  onToggle: () => void;
  name: string;
  icon: React.ReactNode;
  facts: string[];
  nested?: boolean;
}) {
  const { t } = useI18n();
  const hoursText = useHours();
  const peek = useContext(PeekContext);
  const line = [
    ...facts,
    entry.open === 1 ? t('planning.workload.openOne') : t('planning.workload.open', { n: entry.open }),
    entry.unestimated > 0 ? t('planning.workload.withoutEstimate', { n: entry.unestimated }) : '',
    entry.unscheduled.tasks > 0 ? t('planning.workload.unscheduled', { n: entry.unscheduled.tasks, h: hoursText(entry.unscheduled.hours) }) : '',
  ].filter(Boolean);
  return (
    <tr className={cx(nested && 'workload-nested')}>
      <th scope="row">
        <button type="button" className="workload-name" aria-expanded={open} onClick={onToggle}>
          <ChevronDown size={14} aria-hidden="true" className={cx('workload-chevron', open && 'open')} />
          {icon}
          <span className="workload-who">
            <span className="workload-title">{name}</span>
            <span className="workload-facts">
              {line.join(' · ')}
              {entry.overdue > 0 && <span className="workload-overdue"> · {t('planning.workload.overdue', { n: entry.overdue })}</span>}
            </span>
          </span>
        </button>
      </th>
      {weeks.map((week, i) => {
        const capacity = weekCapacity(weekly, week);
        const hours = entry.hours[i] ?? 0;
        const level = loadLevel(hours, capacity);
        const percent = capacity > 0 ? Math.round((hours / capacity) * 100) : null;
        const count = entry.tasks[i] ?? 0;
        const due = entry.tasksDue[i] ?? 0;
        const missing = entry.tasksUnestimated[i] ?? 0;
        const countText = count === 1 ? t('planning.workload.taskOne') : t('planning.workload.tasks', { n: count });
        const dueText = due > 0 ? t('planning.workload.dueInWeek', { n: due }) : '';
        const summary = [t('planning.workload.cell', { h: hoursText(hours), c: hoursText(capacity) }), countText, dueText, missing > 0 ? t('planning.workload.withoutEstimate', { n: missing }) : '']
          .filter(Boolean)
          .join(' · ');
        const detail = `${t('tasks.weekShort', { n: isoWeek(week.start) })}: ${summary}`;
        // Aufgaben ohne Schätzung ergeben keine Stunden – die Woche soll trotzdem nicht leer wirken
        const uncounted = level === 'none' && missing > 0;
        const content = (
          <>
            {uncounted ? (
              <span className="load-percent">{countText}</span>
            ) : level === 'none' ? (
              <span className="muted">{capacity > 0 ? '–' : ''}</span>
            ) : (
              <>
                <span className="load-percent">
                  {level === 'over' && <AlertTriangle size={12} aria-hidden="true" />}
                  {percent === null ? t('planning.workload.noCapacity') : `${percent} %`}
                  {level === 'over' && <span className="sr-only"> ({t('planning.workload.level.over')})</span>}
                </span>
                <span className="load-hours">{t('planning.workload.cellShort', { h: hoursText(hours), c: hoursText(capacity) })}</span>
                {missing > 0 && <span className="load-hours">{t('planning.workload.plusWithoutEstimate', { n: missing })}</span>}
              </>
            )}
            {dueText && <span className="load-due">{dueText}</span>}
          </>
        );
        const key = `${rowKey}:${week.start}`;
        const items = entry.weekTasks?.[i] ?? [];
        const target = (anchor: HTMLElement): PeekTarget => ({ key, anchor, name, week, summary, items, hidden: Math.max(0, count - items.length) });
        return (
          <td key={week.start} className={cx('load-cell', `load-${level}`, uncounted && 'load-open')} title={count > 0 && peek ? undefined : detail}>
            {count > 0 && peek ? (
              <button
                type="button"
                className="load-trigger"
                aria-label={level === 'none' || percent === null ? detail : `${detail} (${percent} %)`}
                aria-haspopup="dialog"
                aria-expanded={peek.openKey === key}
                onPointerEnter={(e) => e.pointerType === 'mouse' && peek.hover(target(e.currentTarget))}
                onPointerLeave={(e) => e.pointerType === 'mouse' && peek.leave()}
                onClick={(e) => peek.toggle(target(e.currentTarget), e.detail === 0)}
              >
                {content}
              </button>
            ) : (
              content
            )}
          </td>
        );
      })}
    </tr>
  );
}

/** Die offenen Aufgaben hinter einer Zeile – nur, was ich selbst lesen darf. */
function TaskList({ query, filter }: { query: { assignee?: number; team?: number }; filter?: (task: Task) => boolean }) {
  const { t } = useI18n();
  const hoursText = useHours();
  const { data, isLoading, error } = useQuery({
    queryKey: ['tasks', 'workload', query],
    queryFn: () => api.get<{ items: Task[] }>('/api/v1/tasks', { ...query, status: 'open-all', limit: 200 }),
  });
  if (isLoading) return <Loading inline />;
  if (error) return <ErrorView error={error} />;
  const items = (data?.items ?? []).filter((task) => !filter || filter(task));
  if (!items.length) return <p className="small muted">{t('planning.workload.noTasks')}</p>;
  return (
    <ul className="workload-tasks">
      {items.map((task) => (
        <li key={task.id}>
          <Link to={`/s/${encodeURIComponent(task.spaceKey)}/tasks?board=${task.boardId}&task=${task.id}`}>{task.title}</Link>
          <span className="muted small truncate">
            {task.spaceName} · {task.boardName}
          </span>
          <span className="spacer" />
          <PriorityBadge priority={task.priority} />
          <RiskBadge risk={task.risk} note={task.riskNote} />
          <DueBadge task={task} />
          <span className="workload-effort small">
            {task.effortHours === null ? <span className="faint">{t('planning.workload.noEffort')}</span> : t('planning.workload.remaining', { h: hoursText((task.effortHours * (100 - task.progress)) / 100) })}
          </span>
        </li>
      ))}
    </ul>
  );
}
