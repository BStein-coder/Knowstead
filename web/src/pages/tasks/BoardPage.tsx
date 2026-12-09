import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, CalendarPlus, Columns3, FileDown, Flag, GanttChart, KanbanSquare, List, ListTodo, Plus, Settings2, Target, UserCheck, X } from 'lucide-react';
import { api, download } from '../../api/client';
import type { Board, Risk, Task } from '../../api/types';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../i18n';
import { localDay } from '../../lib/utils';
import { useToast } from '../../lib/toast';
import { useFlash, useFlip } from '../../lib/flip';
import { useCountUp } from '../../lib/motion';
import { Avatar, AvatarStack, Badge, Button, EmptyState, ErrorView, IconButton, Input, Loading, PageHeader, Select, Tabs, cx } from '../../components/ui';
import { BulkBar, DueBadge, PriorityBadge, TaskCard, TaskDialog, TaskPeople, formatDue } from './TaskComponents';
import { BoardDialog } from './BoardDialog';
import { QuickChips, useQuickDraft, type QuickDraft } from './QuickTask';
import { LocationBadge, RiskBadge, TeamBadge } from './PlannerFields';
import { TaskTimeline } from './TaskTimeline';
import { TaskCalendar, ymd } from './TaskCalendar';
import { CalendarDialog } from './CalendarDialog';

type Filter = 'all' | 'mine' | 'overdue' | 'open';

/**
 * Aufgabenplaner eines Bereichs – angelehnt an Microsoft Planner:
 * Spalten („Buckets“), Karten per Drag & Drop, Filter, Listenansicht.
 */
export default function BoardPage() {
  const { spaceKey = '' } = useParams();
  const { t } = useI18n();
  const toast = useToast();
  const { user } = useAuth();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  // „Neuer Plan“ aus der Übersicht „Projekte“ öffnet den Dialog gleich
  const [creatingBoard, setCreatingBoard] = useState(params.get('new') === '1');
  const savedNew = useRef(false);

  const boards = useQuery({
    queryKey: ['boards', spaceKey],
    queryFn: () => api.get<{ items: Board[] }>(`/api/v1/spaces/${encodeURIComponent(spaceKey)}/boards`),
  });
  const list = boards.data?.items ?? [];
  const boardId = Number(params.get('board')) || list[0]?.id || 0;

  if (boards.isLoading) return <Loading />;
  if (boards.error) return <ErrorView error={boards.error} />;

  return (
    <div className="container container-wide board-page">
      <PageHeader
        icon={KanbanSquare}
        title={t('tasks.title')}
        subtitle={t('tasks.subtitle')}
        actions={
          <div className="row gap-sm">
            {list.length > 1 && (
              <Select value={String(boardId)} onChange={(e) => setParams({ board: e.target.value })} aria-label={t('tasks.board')}>
                {list.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            )}
            <Button icon={Plus} onClick={() => setCreatingBoard(true)}>
              {t('tasks.newBoard')}
            </Button>
          </div>
        }
      />
      {!list.length ? (
        <EmptyState
          icon={ListTodo}
          title={t('tasks.noBoards')}
          text={t('tasks.noBoardsHint')}
          action={
            <Button variant="primary" icon={Plus} onClick={() => setCreatingBoard(true)}>
              {t('tasks.newBoard')}
            </Button>
          }
        />
      ) : (
        <BoardView key={boardId} boardId={boardId} currentUserId={user?.id ?? 0} focusTaskId={Number(params.get('task')) || null} />
      )}
      {creatingBoard && (
        <BoardDialog
          spaceKey={spaceKey}
          board={null}
          onClose={() => {
            setCreatingBoard(false);
            // Beim Speichern setzt `onSaved` die Adresse selbst (der Dialog ruft danach noch onClose auf)
            if (params.has('new') && !savedNew.current) {
              const next = new URLSearchParams(params);
              next.delete('new');
              setParams(next, { replace: true });
            }
          }}
          onSaved={(b) => {
            savedNew.current = true;
            void qc.invalidateQueries({ queryKey: ['boards', spaceKey] });
            setParams({ board: String(b.id) });
            toast.success(t('tasks.boardCreated'));
          }}
        />
      )}
    </div>
  );
}

function BoardView({ boardId, currentUserId, focusTaskId }: { boardId: number; currentUserId: number; focusTaskId: number | null }) {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const [view, setView] = useState<'board' | 'list' | 'timeline' | 'calendar'>(() => {
    try {
      const stored = localStorage.getItem('knowstead.tasks.view');
      return stored === 'list' || stored === 'timeline' || stored === 'calendar' ? stored : 'board';
    } catch {
      return 'board';
    }
  });
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [teamFilter, setTeamFilter] = useState(0);
  const [locationFilter, setLocationFilter] = useState(0);
  const [riskFilter, setRiskFilter] = useState<Risk>('');
  const [openTask, setOpenTask] = useState<Task | null>(null);
  const [newIn, setNewIn] = useState<string | null>(null);
  const [quickTitle, setQuickTitle] = useState('');
  // Auch die Schnellerfassung in der Spalte versteht @Person, Termin, !Priorität und Aufwand
  const quickDraft = useQuickDraft(quickTitle);
  // Welche Karte gezogen wird, steht in einer Referenz: Die Ereignisse beim Ziehen kommen schneller, als React neu zeichnet –
  // mit einem Zustand sähen die ersten das alte „nichts wird gezogen“ (auf langsamen Rechnern fehlte dann die Einfügemarke)
  const dragId = useRef<number | null>(null);
  // Das Abdunkeln der gezogenen Karte folgt erst nach dem Start: Das Ziehbild, das der Browser beim Start macht, soll noch normal aussehen
  const [dragVisual, setDragVisual] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  // Einfügemarke beim Ziehen: Spalte und Abstand von oben, damit man sieht, wo die Karte landet
  const [dropLine, setDropLine] = useState<{ bucket: string; top: number } | null>(null);
  // Beim Öffnen einer Ansicht erscheinen die Karten nacheinander; später hinzukommende ohne Verzögerung
  const [intro, setIntro] = useState(true);
  const [editBoard, setEditBoard] = useState(false);
  // Mehrfachauswahl: Karten mit Strg/Cmd oder Umschalt anklicken, dann gemeinsam ändern
  const [selected, setSelected] = useState<number[]>([]);

  const { data, isLoading, error } = useQuery({
    queryKey: ['board', boardId],
    queryFn: () => api.get<{ board: Board; tasks: Task[] }>(`/api/v1/boards/${boardId}`),
    enabled: !!boardId,
  });

  useEffect(() => {
    try {
      localStorage.setItem('knowstead.tasks.view', view);
    } catch {
      /* ignorieren */
    }
  }, [view]);

  useEffect(() => {
    if (focusTaskId && data) setOpenTask(data.tasks.find((x) => x.id === focusTaskId) ?? null);
  }, [focusTaskId, data]);

  const [, setParams] = useSearchParams();
  const closeTask = () => {
    setOpenTask(null);
    if (!focusTaskId) return;
    // Per Verweis geöffnet (?task=…): Die Angabe verschwindet, sonst springt der Dialog beim nächsten Laden wieder auf
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('task');
        next.delete('comment');
        return next;
      },
      { replace: true },
    );
  };

  // Vorschau, bevor der Server antwortet: Die Karte gleitet sofort an den neuen Platz (useFlip); bei einem Fehler kehrt sie zurück
  const preview = async (change: (board: Board, all: Task[]) => Task[]) => {
    await qc.cancelQueries({ queryKey: ['board', boardId] });
    const previous = qc.getQueryData<{ board: Board; tasks: Task[] }>(['board', boardId]);
    if (previous) qc.setQueryData(['board', boardId], { ...previous, tasks: change(previous.board, previous.tasks) });
    return { previous };
  };
  const reconcile = {
    onError: (err: unknown, _vars: unknown, context: { previous?: { board: Board; tasks: Task[] } } | undefined) => {
      if (context?.previous) qc.setQueryData(['board', boardId], context.previous);
      toast.error(err);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['board', boardId] });
      void qc.invalidateQueries({ queryKey: ['tasks'] });
    },
  };

  const move = useMutation({
    mutationFn: ({ id, bucket, index }: { id: number; bucket: string; index: number }) => api.post<Task>(`/api/v1/tasks/${id}/move`, { bucket, index }),
    onMutate: ({ id, bucket, index }) => preview((b, all) => moveTask(b, all, id, bucket, index)),
    ...reconcile,
  });

  const complete = useMutation({
    mutationFn: (task: Task) => api.patch<Task>(`/api/v1/tasks/${task.id}`, { status: task.status === 'done' ? 'open' : 'done' }),
    onMutate: (task) => preview((b, all) => toggleDone(b, all, task)),
    ...reconcile,
  });

  const quickAdd = useMutation({
    mutationFn: ({ bucket, fields }: { bucket: string; fields: QuickDraft['fields'] }) => api.post<Task>(`/api/v1/boards/${boardId}/tasks`, { bucket, ...fields }),
    onSuccess: () => {
      setQuickTitle('');
      quickDraft.reset();
      void qc.invalidateQueries({ queryKey: ['board', boardId] });
    },
    onError: (err) => toast.error(err),
  });

  const tasks = useMemo(() => {
    const all = (data?.tasks ?? []).filter(
      (x) => (!teamFilter || x.team?.id === teamFilter) && (!locationFilter || x.locations.some((l) => l.id === locationFilter)) && (!riskFilter || x.risk === riskFilter),
    );
    switch (filter) {
      case 'mine':
        return all.filter((x) => x.assignee?.id === currentUserId || x.members.some((m) => m.id === currentUserId));
      case 'overdue':
        return all.filter((x) => x.overdue);
      case 'open':
        return all.filter((x) => x.status !== 'done');
      default:
        return all;
    }
  }, [data, filter, currentUserId, teamFilter, locationFilter, riskFilter]);

  const columnsRef = useRef<HTMLDivElement>(null);
  useFlip(columnsRef, [tasks, view]);
  useEffect(() => {
    setIntro(true);
    const id = window.setTimeout(() => setIntro(false), 900);
    return () => window.clearTimeout(id);
  }, [view, boardId]);

  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorView error={error} />;
  const { board } = data;
  // Auswahlfelder erscheinen nur, wenn der Plan die Angabe überhaupt verwendet
  const named = (list: { id: number; name: string }[]) => [...new Map(list.map((x) => [x.id, x])).values()].sort((a, b) => a.name.localeCompare(b.name));
  const usedTeams = named(data.tasks.flatMap((x) => (x.team ? [x.team] : [])));
  const usedLocations = named(data.tasks.flatMap((x) => x.locations));
  const usedRisk = data.tasks.some((x) => x.risk);
  const showTeam = usedTeams.length > 0;
  const showLocation = usedLocations.length > 0;
  const doneShare = board.counts.total ? Math.round((board.counts.done / board.counts.total) * 100) : 0;

  return (
    <>
      <PlanStats tasks={data.tasks} />
      <div className="board-toolbar">
        <div className="board-summary">
          <strong>{board.name}</strong>
          {board.description && <span className="muted small">{board.description}</span>}
          <span className="board-stats">
            <Badge color="gray">{t('tasks.countTotal', { n: board.counts.total })}</Badge>
            <Badge color="green">{doneShare} % {t('tasks.statuses.done')}</Badge>
            {board.counts.overdue > 0 && <Badge color="red">{t('tasks.countOverdue', { n: board.counts.overdue })}</Badge>}
          </span>
        </div>
        <span className="spacer" />
        {showTeam && (
          <Select value={String(teamFilter)} onChange={(e) => setTeamFilter(Number(e.target.value))} aria-label={t('planning.filterTeam')} className="board-filter">
            <option value="0">{t('planning.allTeams')}</option>
            {usedTeams.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </Select>
        )}
        {showLocation && (
          <Select value={String(locationFilter)} onChange={(e) => setLocationFilter(Number(e.target.value))} aria-label={t('planning.filterLocation')} className="board-filter">
            <option value="0">{t('planning.allLocations')}</option>
            {usedLocations.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </Select>
        )}
        {usedRisk && (
          <Select value={riskFilter} onChange={(e) => setRiskFilter(e.target.value as Risk)} aria-label={t('planning.filterRisk')} className="board-filter">
            <option value="">{t('planning.allRisks')}</option>
            {(['high', 'medium', 'low'] as const).map((level) => (
              <option key={level} value={level}>
                {t(`planning.risks.${level}`)}
              </option>
            ))}
          </Select>
        )}
        <Tabs
          value={filter}
          onChange={setFilter}
          items={[
            { value: 'all', label: t('tasks.filters.all') },
            { value: 'mine', label: t('tasks.filters.mine') },
            { value: 'open', label: t('tasks.filters.open') },
            { value: 'overdue', label: t('tasks.filters.overdue') },
          ]}
        />
        <div className="btn-group">
          <IconButton icon={Columns3} label={t('tasks.viewBoard')} active={view === 'board'} onClick={() => setView('board')} />
          <IconButton icon={List} label={t('tasks.viewList')} active={view === 'list'} onClick={() => setView('list')} />
          <IconButton icon={GanttChart} label={t('tasks.viewTimeline')} active={view === 'timeline'} onClick={() => setView('timeline')} />
          <IconButton icon={CalendarDays} label={t('tasks.viewCalendar')} active={view === 'calendar'} onClick={() => setView('calendar')} />
        </div>
        <IconButton icon={CalendarPlus} label={t('tasks.calendarTitle')} onClick={() => setCalendarOpen(true)} />
        <IconButton icon={FileDown} label={t('tasks.exportCsv')} onClick={() => download(`/api/v1/boards/${board.id}/export.csv`)} />
        {(board.canManage || board.canAssign) && <IconButton icon={Settings2} label={t('tasks.editBoard')} onClick={() => setEditBoard(true)} />}
      </div>

      <ProjectFacts board={board} tasks={data.tasks} />

      {selected.length > 0 && (
        <BulkBar
          board={board}
          ids={selected}
          onDone={() => {
            setSelected([]);
            void qc.invalidateQueries({ queryKey: ['board', boardId] });
            void qc.invalidateQueries({ queryKey: ['tasks'] });
          }}
          onCancel={() => setSelected([])}
        />
      )}
      <div key={view} className="view-enter">
        {view === 'timeline' ? (
          <TaskTimeline board={board} tasks={tasks} onOpen={setOpenTask} />
        ) : view === 'calendar' ? (
          <TaskCalendar tasks={tasks} onOpen={setOpenTask} onToggle={(task) => complete.mutate(task)} />
        ) : view === 'board' ? (
          <div className="board-columns" ref={columnsRef}>
            {board.buckets.map((bucket) => {
              const items = tasks.filter((x) => x.bucket === bucket.id);
              return (
                <section
                  key={bucket.id}
                  className={cx('board-column', dropTarget === bucket.id && 'drop')}
                  onDragOver={(e) => {
                    // Gezogen wird nur, was man verschieben darf (siehe `draggable`)
                    if (dragId.current === null) return;
                    e.preventDefault();
                    setDropTarget(bucket.id);
                    // Einfügemarke: zwischen den Karten, wo die gezogene Karte landen würde
                    const holder = e.currentTarget.querySelector<HTMLElement>('.board-cards');
                    if (!holder) return;
                    const cards = [...holder.querySelectorAll<HTMLElement>('.task-card')].filter((c) => c.dataset.taskId !== String(dragId.current));
                    const index = cards.filter((c) => c.getBoundingClientRect().top + c.offsetHeight / 2 < e.clientY).length;
                    const base = holder.getBoundingClientRect().top;
                    const top = index === 0 ? (cards[0] ? cards[0].getBoundingClientRect().top - base - 5 : 0) : cards[index - 1].getBoundingClientRect().bottom - base + 4;
                    setDropLine((current) => (current && current.bucket === bucket.id && current.top === top ? current : { bucket: bucket.id, top }));
                  }}
                  onDragLeave={(e) => {
                    // Das Ereignis kommt auch, wenn der Zeiger nur über eine Karte in der Spalte wandert
                    if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
                    setDropTarget((d) => (d === bucket.id ? null : d));
                    setDropLine((l) => (l?.bucket === bucket.id ? null : l));
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDropTarget(null);
                    setDropLine(null);
                    const moving = dragId.current;
                    if (moving === null) return;
                    // Einfügeposition anhand der Mausposition bestimmen.
                    const cards = [...e.currentTarget.querySelectorAll<HTMLElement>('.task-card')].filter((c) => c.dataset.taskId !== String(moving));
                    const index = cards.filter((c) => c.getBoundingClientRect().top + c.offsetHeight / 2 < e.clientY).length;
                    move.mutate({ id: moving, bucket: bucket.id, index });
                    dragId.current = null;
                    setDragVisual(null);
                  }}
                >
                  <header className="board-column-head" style={{ ['--bucket-color' as string]: bucket.color ?? 'var(--accent)' }}>
                    <span className="bucket-dot" />
                    <span className="truncate">{bucket.name}</span>
                    <ColumnCount n={items.length} />
                    <span className="spacer" />
                    {board.canEdit && <IconButton icon={Plus} label={t('tasks.addHere')} onClick={() => setNewIn(newIn === bucket.id ? null : bucket.id)} />}
                  </header>
                  {newIn === bucket.id && (
                    <form
                      className="board-quick-add"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (quickDraft.parsed.title.trim() && !quickDraft.pending && !quickAdd.isPending) quickAdd.mutate({ bucket: bucket.id, fields: quickDraft.fields });
                      }}
                    >
                      <Input value={quickTitle} onChange={(e) => setQuickTitle(e.target.value)} placeholder={t('tasks.quickPlaceholder')} autoFocus />
                      <QuickChips draft={quickDraft} />
                      <div className="row gap-xs">
                        <Button type="submit" size="sm" variant="primary" loading={quickAdd.isPending} disabled={!quickDraft.parsed.title.trim() || quickDraft.pending}>
                          {t('tasks.create')}
                        </Button>
                        <IconButton icon={X} label={t('common.cancel')} onClick={() => setNewIn(null)} />
                      </div>
                    </form>
                  )}
                  <div className="board-cards">
                    {dropLine?.bucket === bucket.id && <div className="drop-line" style={{ top: dropLine.top }} aria-hidden="true" />}
                    {items.map((task, index) => (
                      <TaskCard
                        key={task.id}
                        task={task}
                        index={intro ? index : 0}
                        dragging={dragVisual === task.id}
                        onToggleDone={task.can.progress ? (done) => complete.mutate(done) : undefined}
                        draggable={task.can.progress}
                        onDragStart={(e) => {
                          dragId.current = task.id;
                          window.requestAnimationFrame(() => setDragVisual(task.id));
                          e.dataTransfer.effectAllowed = 'move';
                          // Firefox startet das Ziehen nur mit gesetzten Daten
                          e.dataTransfer.setData('text/plain', task.title);
                        }}
                        onDragEnd={() => {
                          dragId.current = null;
                          setDragVisual(null);
                          setDropTarget(null);
                          setDropLine(null);
                        }}
                        selected={selected.includes(task.id)}
                        onOpen={(multi) => {
                          if (board.canEdit && (multi || selected.length)) {
                            setSelected((current) => (current.includes(task.id) ? current.filter((id) => id !== task.id) : [...current, task.id]));
                            return;
                          }
                          setOpenTask(task);
                        }}
                      />
                    ))}
                    {!items.length && <div className="board-empty">{t('tasks.columnEmpty')}</div>}
                  </div>
                </section>
              );
            })}
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table task-table">
              <thead>
                <tr>
                  <th>{t('tasks.task')}</th>
                  <th>{t('tasks.bucket')}</th>
                  <th>{t('tasks.assignee')}</th>
                  {showTeam && <th>{t('planning.team')}</th>}
                  {showLocation && <th>{t('planning.locations')}</th>}
                  <th>{t('tasks.due')}</th>
                  <th>{t('tasks.priority')}</th>
                  {usedRisk && <th>{t('planning.risk')}</th>}
                  <th>{t('tasks.progress')}</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((task) => (
                  <tr key={task.id} className={cx(task.status === 'done' && 'muted')} onClick={() => setOpenTask(task)} style={{ cursor: 'pointer' }}>
                    <td className={cx(task.status === 'done' && 'strike')}>{task.title}</td>
                    <td className="small">{board.buckets.find((b) => b.id === task.bucket)?.name}</td>
                    <td>
                      {task.assignee && !task.members.length ? (
                        <span className="row gap-xs small">
                          <Avatar user={task.assignee} size={20} /> {task.assignee.displayName}
                        </span>
                      ) : task.assignee || task.members.length ? (
                        <TaskPeople task={task} size={20} />
                      ) : (
                        <span className="faint">—</span>
                      )}
                    </td>
                    {showTeam && <td className="small">{task.team?.name ?? <span className="faint">—</span>}</td>}
                    {showLocation && <td className="small">{task.locations.map((l) => l.name).join(', ') || <span className="faint">—</span>}</td>}
                    <td>
                      <DueBadge task={task} />
                    </td>
                    <td>
                      <PriorityBadge priority={task.priority} />
                    </td>
                    {usedRisk && (
                      <td>
                        <RiskBadge risk={task.risk} note={task.riskNote} />
                      </td>
                    )}
                    <td style={{ minWidth: 90 }}>
                      <div className="task-progress">
                        <span style={{ width: `${task.status === 'done' ? 100 : task.progress}%` }} />
                      </div>
                    </td>
                  </tr>
                ))}
                {!tasks.length && (
                  <tr>
                    <td colSpan={6 + Number(showTeam) + Number(showLocation) + Number(usedRisk)} className="muted">
                      {t('tasks.noneFiltered')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {openTask && <TaskDialog board={board} task={openTask} onClose={closeTask} />}
      {calendarOpen && <CalendarDialog boardId={board.id} boardName={board.name} onClose={() => setCalendarOpen(false)} />}
      {editBoard && (
        <BoardDialog
          spaceKey={board.spaceKey}
          board={board}
          onClose={() => setEditBoard(false)}
          onSaved={() => {
            void qc.invalidateQueries({ queryKey: ['board', boardId] });
            void qc.invalidateQueries({ queryKey: ['boards', board.spaceKey] });
          }}
        />
      )}
    </>
  );
}

/* ------------------------------ Projektangaben ------------------------------ */

/** Was den Plan als Projekt beschreibt: Status, Zieltermin, Leitung, Team, Standorte, Risiko – und die eigene Rolle. */
function ProjectFacts({ board, tasks }: { board: Board; tasks: Task[] }) {
  const { t, locale } = useI18n();
  const leads = [...board.leads.map((u) => u.displayName), ...board.leadTeams.map((x) => x.name)];
  const open = tasks.filter((x) => x.status !== 'done');
  const finished = board.status === 'done' || (tasks.length > 0 && !open.length);
  const late = !!board.targetDate && !finished && board.targetDate < localDay();
  const atRisk = !!board.targetDate && !finished && !late && open.some((x) => !!x.dueDate && x.dueDate > board.targetDate!);
  const restricted = board.roleMode === 'roles';
  if (!board.status && board.priority === 'normal' && !board.risk && !board.targetDate && !board.team && !board.locations.length && !leads.length && !board.myRole && !restricted) return null;
  return (
    <div className="project-facts" role="group" aria-label={t('planning.tabProject')}>
      {board.status && <Badge color={board.status === 'done' ? 'green' : board.status === 'paused' ? 'yellow' : 'blue'}>{t(`planning.statuses.${board.status}`)}</Badge>}
      {board.priority !== 'normal' && (
        <Badge color={board.priority === 'urgent' ? 'red' : board.priority === 'high' ? 'yellow' : 'gray'}>
          <Flag size={11} aria-hidden="true" /> {t(`tasks.priorities.${board.priority}`)}
        </Badge>
      )}
      <RiskBadge risk={board.risk} note={board.riskNote} />
      {board.targetDate && (
        <Badge color={late ? 'red' : atRisk ? 'yellow' : 'gray'} title={late ? t('planning.targetLate') : atRisk ? t('planning.targetAtRisk') : undefined}>
          <Target size={11} aria-hidden="true" /> {t('planning.targetDate')}: {formatDue(board.targetDate, locale)}
          {(late || atRisk) && <span className="sr-only"> – {late ? t('planning.targetLate') : t('planning.targetAtRisk')}</span>}
        </Badge>
      )}
      {leads.length > 0 && (
        <span className="project-leads small" title={leads.join(', ')}>
          <span className="muted">{t('planning.leads')}:</span>
          {board.leads.length > 0 && <AvatarStack users={board.leads} max={3} size={20} />}
          <span className="truncate">{leads.join(', ')}</span>
        </span>
      )}
      <TeamBadge team={board.team} />
      <LocationBadge locations={board.locations} />
      <span className="spacer" />
      {restricted && <Badge color="gray" title={t('planning.roleModeHelp.roles')}>{t('planning.roleModes.roles')}</Badge>}
      {board.myRole && (
        <Badge color="accent" title={t(`planning.roleHelp.${board.myRole}`)}>
          <UserCheck size={11} aria-hidden="true" /> {t('planning.myRole', { role: t(`planning.roles.${board.myRole}`) })}
        </Badge>
      )}
    </div>
  );
}

/* ------------------------------ Vorschau beim Verschieben und Erledigen ------------------------------ */

/**
 * Zeigt ein Verschieben schon, bevor der Server geantwortet hat. Beim Spaltenwechsel folgt der Status wie auf dem
 * Server: erste Spalte offen, letzte erledigt, dazwischen in Arbeit.
 * `index` zählt unter den übrigen Karten der Zielspalte; ein zu großer Wert hängt die Karte hinten an.
 */
export function moveTask(board: Board, tasks: Task[], id: number, bucket: string, index: number): Task[] {
  const moving = tasks.find((x) => x.id === id);
  if (!moving) return tasks;
  const follows = board.buckets.length > 1 && bucket !== moving.bucket;
  const status = !follows ? moving.status : bucket === board.buckets[board.buckets.length - 1].id ? 'done' : bucket === board.buckets[0].id ? 'open' : 'doing';
  const done = status === 'done';
  const reopened = !done && moving.status === 'done';
  const moved: Task = { ...moving, bucket, status, progress: done ? 100 : reopened && moving.progress === 100 ? 0 : moving.progress, overdue: done ? false : moving.overdue };
  const rest = tasks.filter((x) => x.id !== id);
  const target = rest.filter((x) => x.bucket === bucket);
  const before = target[index];
  if (before) {
    rest.splice(rest.indexOf(before), 0, moved);
    return rest;
  }
  const last = target[target.length - 1];
  if (last) {
    rest.splice(rest.indexOf(last) + 1, 0, moved);
    return rest;
  }
  return [...rest, moved];
}

/** Haken auf der Karte: in die letzte Spalte, beim Wiederöffnen in die erste. Ohne zweite Spalte ändert sich nur der Status. */
export function toggleDone(board: Board, tasks: Task[], task: Task): Task[] {
  const first = board.buckets[0]?.id;
  const last = board.buckets.length > 1 ? board.buckets[board.buckets.length - 1].id : null;
  if (last && first) return moveTask(board, tasks, task.id, task.status === 'done' ? first : last, Infinity);
  return tasks.map((x) => (x.id === task.id ? { ...x, status: task.status === 'done' ? 'open' : 'done', progress: task.status === 'done' ? 0 : 100, overdue: false } : x));
}

/** Zähler im Kopf einer Spalte: leuchtet kurz auf, wenn Karten hinzukommen oder gehen. */
function ColumnCount({ n }: { n: number }) {
  const flash = useFlash(n);
  return <span className={cx('board-count', flash)}>{n}</span>;
}

/* ------------------------------ Kennzahlen des Plans ------------------------------ */

function StatValue({ value, tone }: { value: number; tone?: 'danger' }) {
  const shown = useCountUp(value, 700) ?? value;
  const flash = useFlash(value);
  return <span className={cx('plan-stat-value', tone === 'danger' && value > 0 && 'danger', flash)}>{shown}</span>;
}

/** Vier Kacheln über dem Plan: offen, diese Woche fällig, überfällig, diese Woche erledigt – die Zahlen zählen hoch. */
function PlanStats({ tasks }: { tasks: Task[] }) {
  const { t } = useI18n();
  const now = new Date();
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const from = ymd(monday);
  const to = ymd(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6));
  const open = tasks.filter((x) => x.status !== 'done');
  const stats: { key: string; label: string; value: number; tone?: 'danger' }[] = [
    { key: 'open', label: t('planner.stats.open'), value: open.length },
    { key: 'week', label: t('planner.stats.dueWeek'), value: open.filter((x) => x.dueDate && x.dueDate >= from && x.dueDate <= to).length },
    { key: 'overdue', label: t('planner.stats.overdue'), value: tasks.filter((x) => x.overdue).length, tone: 'danger' },
    { key: 'done', label: t('planner.stats.doneWeek'), value: tasks.filter((x) => x.status === 'done' && !!x.completedAt && x.completedAt.slice(0, 10) >= from).length },
  ];
  return (
    <div className="plan-stats stagger">
      {stats.map((stat) => (
        <div key={stat.key} className="plan-stat">
          <span className="plan-stat-label">{stat.label}</span>
          <StatValue value={stat.value} tone={stat.tone} />
        </div>
      ))}
    </div>
  );
}
