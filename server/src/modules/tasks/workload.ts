/**
 * Auslastung je Person und Team, wochenweise.
 *
 * Gerechnet wird mit dem **Restaufwand** offener Aufgaben (Aufwand × offener Anteil). Er verteilt sich gleichmäßig
 * auf die Arbeitstage (Montag–Freitag) zwischen heute bzw. dem Beginn und der Fälligkeit und gleichmäßig auf alle
 * Beteiligten (verantwortlich und mitwirkend). Überfälliges zählt in die laufende Woche; am Wochenende beginnt alles
 * Anstehende am Montag, und die Ansicht startet mit der kommenden Woche. Aufgaben ohne Termin erscheinen gesondert,
 * Aufgaben ohne Schätzung zählen in ihren Wochen als Anzahl mit 0 Stunden. Weil sich der Rest auf die verbleibenden
 * Tage verteilt, nennt jede Woche ihre **verbleibenden Arbeitstage** – die laufende Woche hat entsprechend weniger
 * Kapazität. Feiertage und Abwesenheiten sind nicht berücksichtigt. Pläne mit Status „Pausiert“ oder
 * „Abgeschlossen“ und archivierte Bereiche zählen nicht.
 *
 * Wer die Auslastung anderer sehen darf („Auslastung einsehen“), bekommt die **Summen** auch aus Bereichen ohne
 * Leserecht – sonst wirkte jemand frei, der es nicht ist. Titel (`weekTasks`, `taskRefs`) gibt es nur aus Bereichen,
 * die die abfragende Person lesen darf; Persönliche Bereiche zählen nur dann. Alle anderen sehen nur die eigene Zeile.
 */
import type { Services } from '../../services.ts';
import type { AuthContext } from '../../core/permissions.ts';
import type { SpaceRow, UserRef, UserRow } from '../../core/types.ts';
import { Db } from '../../db/database.ts';
import { localDay } from '../../core/day.ts';
import { badRequest } from '../../core/errors.ts';
import { shiftDay } from './service.ts';

export interface WorkloadEntry {
  /** Stunden je Woche (Restaufwand) */
  hours: number[];
  /** Aufgaben, deren Zeitraum die Woche berührt */
  tasks: number[];
  /** davon in dieser Woche fällig (Überfälliges zählt hier nicht) */
  tasksDue: number[];
  /** davon ohne Aufwandsschätzung – ihre Stunden fehlen in der Woche */
  tasksUnestimated: number[];
  /** offene Aufgaben insgesamt */
  open: number;
  overdue: number;
  /** ohne Beginn und Fälligkeit */
  unscheduled: { tasks: number; hours: number };
  /** offene Aufgaben ohne Aufwandsschätzung */
  unestimated: number;
  /**
   * je Woche die Aufgaben dahinter, soweit die abfragende Person sie lesen darf (nach Fälligkeit sortiert): Restaufwand
   * in dieser Woche, `null` = nicht geschätzt. Die übrigen zählen nur in `tasks`.
   */
  weekTasks: { id: number; hours: number | null }[][];
}

/** Titel und Ort einer Aufgabe aus `weekTasks` */
export interface WorkloadTaskRef {
  id: number;
  title: string;
  spaceKey: string;
  spaceName: string;
  boardId: number;
  boardName: string;
  dueDate: string | null;
  priority: string;
}

export interface WorkloadPerson extends WorkloadEntry {
  user: UserRef;
  /** Wochenstunden */
  capacity: number;
  teamIds: number[];
  /** davon in Bereichen, die die abfragende Person nicht lesen darf */
  hidden: number;
}

export interface WorkloadTeam extends WorkloadEntry {
  id: number;
  name: string;
  memberIds: number[];
  capacity: number;
  /** offene Aufgaben des Teams ohne verantwortliche Person (in den Zahlen oben enthalten) */
  unassigned: number;
}

export interface Workload {
  /** `workdays`: noch verbleibende Arbeitstage (0–5) – vergangene Wochen 0, kommende 5 */
  weeks: { start: string; end: string; workdays: number }[];
  /** Sieht die abfragende Person alle? Sonst nur sich selbst. */
  all: boolean;
  people: WorkloadPerson[];
  teams: WorkloadTeam[];
  /** offene Aufgaben ohne Person und ohne Team */
  unassigned: { tasks: number; hours: number };
  /** Titel und Ort aller Aufgaben, die in `weekTasks` vorkommen */
  taskRefs: Record<number, WorkloadTaskRef>;
}

interface Row {
  id: number;
  title: string;
  priority: string;
  board_id: number;
  board_name: string;
  assignee_id: number | null;
  team_id: number | null;
  start_date: string | null;
  due_date: string | null;
  progress: number;
  effort_hours: number | null;
  space_id: number;
}

/** Eine Aufgabe, auf die Wochen verteilt – für eine einzelne beteiligte Stelle */
interface Spread {
  row: Row;
  /** Restaufwand insgesamt; null = nicht geschätzt */
  hours: number | null;
  /** Anteil der Stunden je angezeigter Woche (Index → Stunden), auch mit 0 Stunden eingetragen */
  weeks: Map<number, number>;
  /** Index der angezeigten Woche, in der die Aufgabe fällig wird */
  dueWeek: number | null;
  scheduled: boolean;
  overdue: boolean;
}

const MAX_WEEKS = 26;

function weekday(day: string): number {
  return new Date(`${day}T00:00:00.000Z`).getUTCDay();
}

export function mondayOf(day: string): string {
  return shiftDay(day, -((weekday(day) + 6) % 7));
}

/** Arbeitstage eines Zeitraums; liegt er ganz am Wochenende, zählt sein letzter Tag. */
function workingDays(from: string, to: string): string[] {
  const days: string[] = [];
  // Sehr lange Zeiträume begrenzen – mehr als zehn Jahre verteilt niemand sinnvoll
  for (let day = from, guard = 0; day <= to && guard < 3700; day = shiftDay(day, 1), guard++) {
    const w = weekday(day);
    if (w !== 0 && w !== 6) days.push(day);
  }
  return days.length ? days : [to];
}

/** Der Tag selbst, am Wochenende der folgende Montag. */
export function nextWorkday(day: string): string {
  const w = weekday(day);
  return w === 6 ? shiftDay(day, 2) : w === 0 ? shiftDay(day, 1) : day;
}

/** Arbeitstage (Montag–Freitag) der Woche ab `monday`, die heute oder später liegen. */
export function workdaysLeft(monday: string, today: string): number {
  return [0, 1, 2, 3, 4].filter((offset) => shiftDay(monday, offset) >= today).length;
}

export function spreadTask(row: { start_date: string | null; due_date: string | null; progress: number; effort_hours: number | null }, today: string, weekStarts: string[]): Omit<Spread, 'row'> {
  const hours = row.effort_hours === null ? null : Math.max(0, (row.effort_hours * (100 - row.progress)) / 100);
  const weeks = new Map<number, number>();
  const { start_date: start, due_date: due } = row;
  if (!start && !due) return { hours, weeks, dueWeek: null, scheduled: false, overdue: false };
  const overdue = !!due && due < today;
  // Der nächste Tag, an dem gearbeitet wird – sonst landete am Wochenende alles Anstehende in der abgelaufenen Woche
  const now = nextWorkday(today);
  let begin = start && start > now ? start : now;
  // Nur mit Beginn: eine Arbeitswoche ab dann
  let end = due ?? shiftDay(begin, 4);
  // Überfälliges (und am Wochenende Fälliges) ist als Erstes zu tun
  const pressing = !!due && due < now;
  if (pressing) {
    begin = now;
    end = now;
  }
  if (begin > end) begin = end;
  const days = workingDays(begin, end);
  const perDay = (hours ?? 0) / days.length;
  const first = weekStarts[0];
  for (const day of days) {
    const monday = mondayOf(day);
    if (monday < first) continue;
    const index = weekStarts.indexOf(monday);
    if (index < 0) continue;
    weeks.set(index, (weeks.get(index) ?? 0) + perDay);
  }
  const dueIndex = due && !pressing ? weekStarts.indexOf(mondayOf(due)) : -1;
  return { hours, weeks, dueWeek: dueIndex < 0 ? null : dueIndex, scheduled: true, overdue };
}

const round = (n: number) => Math.round(n * 100) / 100;

/** `visible`: Darf die abfragende Person die Aufgabe lesen? Nur dann steht sie in `weekTasks`. */
function summarize(items: { spread: Spread; share: number }[], weekCount: number, visible: (row: Row) => boolean): WorkloadEntry {
  const zeros = (): number[] => Array(weekCount).fill(0);
  const entry: WorkloadEntry = { hours: zeros(), tasks: zeros(), tasksDue: zeros(), tasksUnestimated: zeros(), open: 0, overdue: 0, unscheduled: { tasks: 0, hours: 0 }, unestimated: 0, weekTasks: [] };
  const listed = Array.from({ length: weekCount }, () => new Map<number, { row: Row; hours: number | null }>());
  // Eine Aufgabe kann mehrfach vorkommen (zwei Teammitglieder) – gezählt wird sie einmal, ihre Stunden je Anteil
  const seen = new Set<number>();
  const seenWeek = new Set<string>();
  for (const { spread, share } of items) {
    const id = spread.row.id;
    const fresh = !seen.has(id);
    seen.add(id);
    if (fresh) {
      entry.open++;
      if (spread.overdue) entry.overdue++;
      if (spread.hours === null) entry.unestimated++;
      if (!spread.scheduled) entry.unscheduled.tasks++;
    }
    if (!spread.scheduled) entry.unscheduled.hours += (spread.hours ?? 0) * share;
    for (const [index, hours] of spread.weeks) {
      entry.hours[index] += hours * share;
      if (visible(spread.row)) {
        const known = listed[index].get(id);
        listed[index].set(id, { row: spread.row, hours: spread.hours === null ? null : (known?.hours ?? 0) + hours * share });
      }
      if (!seenWeek.has(`${index}:${id}`)) {
        seenWeek.add(`${index}:${id}`);
        entry.tasks[index]++;
        if (spread.dueWeek === index) entry.tasksDue[index]++;
        if (spread.hours === null) entry.tasksUnestimated[index]++;
      }
    }
  }
  entry.hours = entry.hours.map(round);
  entry.unscheduled.hours = round(entry.unscheduled.hours);
  // Was zuerst fällig ist, steht oben; ohne Fälligkeit (nur Beginn) zuletzt
  const order = (a: Row, b: Row) => (a.due_date ?? '9999-12-31').localeCompare(b.due_date ?? '9999-12-31') || a.id - b.id;
  entry.weekTasks = listed.map((week) =>
    [...week.values()].sort((a, b) => order(a.row, b.row)).map(({ row, hours }) => ({ id: row.id, hours: hours === null ? null : round(hours) })),
  );
  return entry;
}

export class WorkloadService {
  private readonly s: Services;

  constructor(s: Services) {
    this.s = s;
  }

  overview(auth: AuthContext, options: { from?: string; weeks?: number } = {}, today = localDay()): Workload {
    const viewer = this.s.perms.requireUser(auth);
    const all = this.s.perms.hasGlobal(auth, 'workload.view');
    const from = options.from ?? today;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || Number.isNaN(Date.parse(`${from}T00:00:00Z`)) || from < '1970-01-01' || from > '2199-12-31') {
      throw badRequest('Ungültiges Datum – bitte einen Tag zwischen 1970 und 2199 im Format JJJJ-MM-TT angeben');
    }
    const weekCount = Math.max(1, Math.min(MAX_WEEKS, Math.round(options.weeks ?? 6)));
    // Am Wochenende gibt es in der laufenden Woche nichts mehr zu planen: Die Ansicht beginnt mit der kommenden
    const first = mondayOf(from >= today ? nextWorkday(from) : from);
    const weekStarts = Array.from({ length: weekCount }, (_, i) => shiftDay(first, 7 * i));

    const spaces = this.s.db.all<SpaceRow>('SELECT * FROM spaces WHERE archived_at IS NULL');
    this.s.perms.preloadRoles(auth, spaces);
    const readable = new Set(spaces.filter((sp) => this.s.perms.canSpace(auth, sp, 'view')).map((sp) => sp.id));
    const counted = spaces.filter((sp) => readable.has(sp.id) || sp.kind !== 'personal').map((sp) => sp.id);

    const users = this.s.db.all<UserRow>(
      `SELECT * FROM users WHERE status = 'active' AND kind = 'user'${all ? '' : ' AND id = ?'} ORDER BY display_name COLLATE NOCASE`,
      ...(all ? [] : [viewer.id]),
    );
    const userIds = new Set(users.map((u) => u.id));

    const rows = counted.length
      ? this.s.db.all<Row>(
          `SELECT t.id, t.title, t.priority, t.board_id, b.name AS board_name, t.assignee_id, t.team_id, t.start_date, t.due_date,
                  t.progress, t.effort_hours, b.space_id
             FROM tasks t JOIN task_boards b ON b.id = t.board_id
            WHERE t.deleted_at IS NULL AND t.status != 'done' AND b.status NOT IN ('paused', 'done') AND b.space_id IN ${Db.placeholders(counted.length)}`,
          ...counted,
        )
      : [];
    const members = new Map<number, number[]>();
    for (const m of this.s.db.all<{ task_id: number; user_id: number }>(
      "SELECT m.task_id, m.user_id FROM task_members m JOIN tasks t ON t.id = m.task_id WHERE t.deleted_at IS NULL AND t.status != 'done'",
    )) {
      members.set(m.task_id, [...(members.get(m.task_id) ?? []), m.user_id]);
    }
    const active = new Set(this.s.db.all<{ id: number }>("SELECT id FROM users WHERE status = 'active'").map((u) => u.id));

    const visible = (row: Row) => readable.has(row.space_id);
    const byPerson = new Map<number, { spread: Spread; share: number }[]>();
    /** Aufgaben eines Teams, bei denen niemand eingetragen ist */
    const teamOpen = new Map<number, { spread: Spread; share: number }[]>();
    const nobody = { tasks: 0, hours: 0 };
    for (const row of rows) {
      const people = [...new Set([row.assignee_id, ...(members.get(row.id) ?? [])])].filter((id): id is number => !!id && active.has(id));
      const spread: Spread = { row, ...spreadTask(row, today, weekStarts) };
      if (!people.length) {
        if (row.team_id) teamOpen.set(row.team_id, [...(teamOpen.get(row.team_id) ?? []), { spread, share: 1 }]);
        else if (readable.has(row.space_id) || all) {
          nobody.tasks++;
          nobody.hours += spread.hours ?? 0;
        }
        continue;
      }
      for (const id of people) {
        if (!userIds.has(id)) continue;
        byPerson.set(id, [...(byPerson.get(id) ?? []), { spread, share: 1 / people.length }]);
      }
    }

    const teams = this.s.planner.teams();
    const memberships = this.s.db.all<{ group_id: number; user_id: number }>(
      "SELECT m.group_id, m.user_id FROM group_members m JOIN groups g ON g.id = m.group_id AND g.is_team = 1 JOIN users u ON u.id = m.user_id AND u.status = 'active' AND u.kind = 'user'",
    );
    const defaultHours = this.s.planner.defaultWeeklyHours();
    const allUsers = this.s.db.all<UserRow>("SELECT * FROM users WHERE status = 'active' AND kind = 'user'");
    const capacityOf = new Map(allUsers.map((u) => [u.id, u.weekly_hours ?? defaultHours]));

    const people: WorkloadPerson[] = users.map((u) => {
      const items = byPerson.get(u.id) ?? [];
      return {
        user: this.s.users.ref(u),
        capacity: u.weekly_hours ?? defaultHours,
        teamIds: memberships.filter((m) => m.user_id === u.id).map((m) => m.group_id),
        hidden: items.filter((i) => !visible(i.spread.row)).length,
        ...summarize(items, weekCount, visible),
      };
    });

    const teamRows: WorkloadTeam[] = all
      ? teams.map((team) => {
          const memberIds = memberships.filter((m) => m.group_id === team.id).map((m) => m.user_id);
          const own = teamOpen.get(team.id) ?? [];
          return {
            id: team.id,
            name: team.name,
            memberIds,
            capacity: memberIds.reduce((sum, id) => sum + (capacityOf.get(id) ?? 0), 0),
            unassigned: own.length,
            ...summarize([...memberIds.flatMap((id) => byPerson.get(id) ?? []), ...own], weekCount, visible),
          };
        })
      : [];

    // Titel und Ort einmal je Aufgabe statt in jeder Woche jeder Zeile
    const rowById = new Map(rows.map((r) => [r.id, r] as const));
    const spaceById = new Map(spaces.map((sp) => [sp.id, sp] as const));
    const taskRefs: Record<number, WorkloadTaskRef> = {};
    for (const entry of [...people, ...teamRows]) {
      for (const week of entry.weekTasks) {
        for (const { id } of week) {
          const row = rowById.get(id);
          const space = row && spaceById.get(row.space_id);
          if (taskRefs[id] || !row || !space) continue;
          taskRefs[id] = { id, title: row.title, spaceKey: space.key, spaceName: space.name, boardId: row.board_id, boardName: row.board_name, dueDate: row.due_date, priority: row.priority };
        }
      }
    }

    return {
      weeks: weekStarts.map((start) => ({ start, end: shiftDay(start, 6), workdays: workdaysLeft(start, today) })),
      all,
      people,
      teams: teamRows,
      unassigned: all ? { tasks: nobody.tasks, hours: round(nobody.hours) } : { tasks: 0, hours: 0 },
      taskRefs,
    };
  }
}
