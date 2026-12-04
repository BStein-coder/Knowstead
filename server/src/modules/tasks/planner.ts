/**
 * Stammdaten der Projektplanung: Standorte, Teams (Gruppen mit dem Häkchen „Team“) und Wochenstunden.
 */
import type { Services } from '../../services.ts';
import type { AuthContext } from '../../core/permissions.ts';
import type { UserRow } from '../../core/types.ts';
import { Db, nowIso } from '../../db/database.ts';
import { badRequest, conflict, notFound } from '../../core/errors.ts';

export interface TeamRef {
  id: number;
  name: string;
}

export interface LocationRef {
  id: number;
  name: string;
}

export interface LocationDto extends LocationRef {
  description: string;
  /** Aufgaben und Pläne, die den Standort verwenden */
  usage: number;
}

export interface CapacityDto {
  defaultWeeklyHours: number;
  users: { id: number; username: string; displayName: string; avatarColor: string | null; weeklyHours: number | null }[];
}

export const MAX_LOCATIONS = 20;
const MAX_WEEKLY_HOURS = 80;

type Owner = 'task' | 'board';

export class PlannerService {
  private readonly s: Services;

  constructor(s: Services) {
    this.s = s;
  }

  private requireManage(auth: AuthContext): void {
    this.s.perms.requireGlobal(auth, 'planner.manage');
  }

  /* ---------------------------------- Teams --------------------------------- */

  teams(): TeamRef[] {
    return this.s.db.all<TeamRef>('SELECT id, name FROM groups WHERE is_team = 1 ORDER BY name COLLATE NOCASE');
  }

  teamRefs(ids: (number | null)[]): Map<number, TeamRef> {
    const unique = [...new Set(ids.filter((id): id is number => !!id))];
    if (!unique.length) return new Map();
    return new Map(this.s.db.all<TeamRef>(`SELECT id, name FROM groups WHERE id IN ${Db.placeholders(unique.length)}`, ...unique).map((t) => [t.id, t]));
  }

  /** Neu gewählt werden kann nur ein Team; ein schon eingetragenes bleibt, auch wenn die Gruppe das Häkchen verloren hat. */
  validTeam(id: number | null | undefined, current: number | null = null): number | null {
    if (id === null || id === undefined) return null;
    if (id === current) return current;
    if (!this.s.db.value('SELECT 1 FROM groups WHERE id = ? AND is_team = 1', id)) throw badRequest('Dieses Team gibt es nicht');
    return id;
  }

  /* -------------------------------- Standorte ------------------------------- */

  locations(): LocationDto[] {
    return this.s.db.all<LocationDto>(
      `SELECT l.id, l.name, l.description,
              (SELECT COUNT(*) FROM task_locations t JOIN tasks k ON k.id = t.task_id AND k.deleted_at IS NULL WHERE t.location_id = l.id)
              + (SELECT COUNT(*) FROM board_locations b WHERE b.location_id = l.id) AS usage
         FROM locations l ORDER BY l.name COLLATE NOCASE`,
    );
  }

  private cleanName(name: string, except = 0): string {
    const clean = name.trim().replace(/\s+/g, ' ');
    if (!clean || clean.length > 80) throw badRequest('Der Name des Standorts muss 1–80 Zeichen lang sein');
    if (this.s.db.value('SELECT 1 FROM locations WHERE name = ? COLLATE NOCASE AND id != ?', clean, except)) throw conflict('Diesen Standort gibt es schon');
    return clean;
  }

  private location(id: number): { id: number; name: string; description: string } {
    const row = this.s.db.get<{ id: number; name: string; description: string }>('SELECT id, name, description FROM locations WHERE id = ?', id);
    if (!row) throw notFound('Standort nicht gefunden');
    return row;
  }

  createLocation(auth: AuthContext, input: { name: string; description?: string }): LocationDto {
    this.requireManage(auth);
    const name = this.cleanName(input.name);
    const res = this.s.db.run('INSERT INTO locations (name, description, created_at) VALUES (?, ?, ?)', name, (input.description ?? '').trim().slice(0, 300), nowIso());
    this.s.emit(auth, { type: 'planner.location_changed', target: { type: 'location', id: res.lastInsertRowid, label: name }, data: { action: 'created' } });
    return this.locations().find((l) => l.id === res.lastInsertRowid)!;
  }

  updateLocation(auth: AuthContext, id: number, input: { name?: string; description?: string }): LocationDto {
    this.requireManage(auth);
    const row = this.location(id);
    const name = input.name === undefined ? row.name : this.cleanName(input.name, id);
    this.s.db.run('UPDATE locations SET name = ?, description = ? WHERE id = ?', name, input.description === undefined ? row.description : input.description.trim().slice(0, 300), id);
    this.s.emit(auth, { type: 'planner.location_changed', target: { type: 'location', id, label: name }, data: { action: 'updated' } });
    return this.locations().find((l) => l.id === id)!;
  }

  /** Entfernt den Standort auch aus allen Aufgaben und Plänen (Fremdschlüssel). */
  deleteLocation(auth: AuthContext, id: number): void {
    this.requireManage(auth);
    const row = this.location(id);
    this.s.db.run('DELETE FROM locations WHERE id = ?', id);
    this.s.emit(auth, { type: 'planner.location_changed', target: { type: 'location', id, label: row.name }, data: { action: 'deleted' } });
  }

  validLocations(ids: number[]): number[] {
    const unique = [...new Set(ids)];
    if (unique.length > MAX_LOCATIONS) throw badRequest(`Höchstens ${MAX_LOCATIONS} Standorte`);
    if (unique.length && (this.s.db.value<number>(`SELECT COUNT(*) FROM locations WHERE id IN ${Db.placeholders(unique.length)}`, ...unique) ?? 0) !== unique.length) {
      throw badRequest('Einen der Standorte gibt es nicht mehr');
    }
    return unique;
  }

  /** Standorte mehrerer Aufgaben bzw. Pläne in einer Abfrage. */
  locationsOf(owner: Owner, ids: number[]): Map<number, LocationRef[]> {
    const map = new Map<number, LocationRef[]>();
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      const rows = this.s.db.all<{ owner: number; id: number; name: string }>(
        `SELECT x.${owner}_id AS owner, l.id, l.name FROM ${owner}_locations x JOIN locations l ON l.id = x.location_id
          WHERE x.${owner}_id IN ${Db.placeholders(chunk.length)} ORDER BY l.name COLLATE NOCASE`,
        ...chunk,
      );
      for (const r of rows) {
        const list = map.get(r.owner) ?? [];
        list.push({ id: r.id, name: r.name });
        map.set(r.owner, list);
      }
    }
    return map;
  }

  setLocations(owner: Owner, ownerId: number, ids: number[]): void {
    this.s.db.run(`DELETE FROM ${owner}_locations WHERE ${owner}_id = ?`, ownerId);
    for (const id of ids) this.s.db.run(`INSERT INTO ${owner}_locations (${owner}_id, location_id) VALUES (?, ?)`, ownerId, id);
  }

  /* ------------------------------ Wochenstunden ----------------------------- */

  defaultWeeklyHours(): number {
    return cleanHours(this.s.settings.get('plannerWeeklyHours')) ?? 40;
  }

  capacity(auth: AuthContext): CapacityDto {
    this.requireManage(auth);
    const users = this.s.db.all<UserRow>("SELECT * FROM users WHERE status = 'active' AND kind = 'user' ORDER BY display_name COLLATE NOCASE");
    return {
      defaultWeeklyHours: this.defaultWeeklyHours(),
      users: users.map((u) => ({ ...this.s.users.ref(u), weeklyHours: u.weekly_hours })),
    };
  }

  setCapacity(auth: AuthContext, input: { defaultWeeklyHours?: number; users?: { id: number; weeklyHours: number | null }[] }): CapacityDto {
    this.requireManage(auth);
    const changed: number[] = [];
    this.s.db.transaction(() => {
      if (input.defaultWeeklyHours !== undefined) {
        const hours = cleanHours(input.defaultWeeklyHours);
        if (hours === null) throw badRequest(`Wochenstunden müssen zwischen 0 und ${MAX_WEEKLY_HOURS} liegen`);
        this.s.settings.update({ plannerWeeklyHours: hours });
      }
      for (const entry of input.users ?? []) {
        this.s.users.require(entry.id);
        const hours = entry.weeklyHours === null ? null : cleanHours(entry.weeklyHours);
        if (entry.weeklyHours !== null && hours === null) throw badRequest(`Wochenstunden müssen zwischen 0 und ${MAX_WEEKLY_HOURS} liegen`);
        this.s.db.run('UPDATE users SET weekly_hours = ? WHERE id = ?', hours, entry.id);
        changed.push(entry.id);
      }
    });
    this.s.emit(auth, { type: 'planner.capacity_changed', data: { default: input.defaultWeeklyHours, users: changed } });
    return this.capacity(auth);
  }
}

function cleanHours(value: unknown): number | null {
  const hours = Number(value);
  return Number.isFinite(hours) && hours >= 0 && hours <= MAX_WEEKLY_HOURS ? Math.round(hours * 4) / 4 : null;
}
