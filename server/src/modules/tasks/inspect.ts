/**
 * „Anwender prüfen“ für die Administration: Welche Rechte hat eine Person, woher, und welche Aufgaben sieht sie?
 *
 * Ausgewertet wird mit demselben Rechtekontext, den die Person bei einer Anmeldung bekäme – nichts wird nachgebaut.
 * Die Ansicht ist nur lesend; niemand meldet sich als jemand anderes an. Jedes Öffnen steht im Audit-Log.
 * Verknüpfte Seiten erscheinen nur, wenn auch die Administration sie lesen darf (fremde Entwürfe bleiben privat).
 */
import type { Services } from '../../services.ts';
import { GLOBAL_PERMISSIONS, ROLE_RANK, type AuthContext, type SpaceRole } from '../../core/permissions.ts';
import type { SpaceRow, UserRef, UserRow } from '../../core/types.ts';
import { forbidden, unauthorized } from '../../core/errors.ts';
import { parseJson } from '../../db/database.ts';
import type { ProjectRole, RoleMode } from './access.ts';
import type { BoardRow, TaskDto } from './service.ts';

export type RoleSource = { type: 'admin' | 'owner' | 'authenticated' | 'anonymous' | 'user' | 'group'; name: string };

export interface AccessReport {
  user: UserRef & { status: 'active' | 'disabled'; isAdmin: boolean; email: string | null };
  groups: { id: number; name: string; isTeam: boolean; permissions: string[] }[];
  /** Systemweite Rechte und die Gruppen, aus denen sie stammen */
  permissions: { key: string; via: string[] }[];
  spaces: { key: string; name: string; icon: string | null; kind: 'team' | 'personal'; archived: boolean; role: SpaceRole; via: RoleSource[] }[];
  /** Pläne der sichtbaren Bereiche mit den Rechten dieser Person */
  projects: {
    id: number;
    name: string;
    spaceKey: string;
    spaceName: string;
    roleMode: RoleMode;
    role: ProjectRole | null;
    canEdit: boolean;
    canManage: boolean;
    canAssign: boolean;
    canComment: boolean;
    /** offene Aufgaben, die die Person sieht */
    openTasks: number;
  }[];
}

export type TaskScope = 'involved' | 'team' | 'all';

export class AccessInspector {
  private readonly s: Services;

  constructor(s: Services) {
    this.s = s;
  }

  private target(auth: AuthContext, userId: number): { row: UserRow; context: AuthContext } {
    if (!auth.user) throw unauthorized();
    if (!auth.isAdmin) throw forbidden('Nur Administratoren dürfen die Sicht anderer Personen prüfen');
    const row = this.s.users.require(userId);
    return { row, context: this.s.perms.forUser(row) };
  }

  private audit(auth: AuthContext, row: UserRow, view: 'access' | 'tasks'): void {
    if (row.id === auth.user?.id) return;
    this.s.emit(auth, { type: 'user.access_viewed', target: { type: 'user', id: row.id, label: row.username }, data: { view } });
  }

  report(auth: AuthContext, userId: number): AccessReport {
    const { row, context } = this.target(auth, userId);
    const groups = context.groupIds.map((id) => this.s.groups.require(id)).sort((a, b) => a.name.localeCompare(b.name));
    const permissions = Object.keys(GLOBAL_PERMISSIONS)
      .map((key) => ({ key, via: groups.filter((g) => parseJson<string[]>(g.permissions, []).includes(key)).map((g) => g.name) }))
      .filter((p) => p.via.length);

    const spaces = this.s.db.all<SpaceRow>('SELECT * FROM spaces ORDER BY name COLLATE NOCASE');
    this.s.perms.preloadRoles(context, spaces);
    const anonymousAccess = this.s.settings.get('anonymousAccess');
    const visible: AccessReport['spaces'] = [];
    for (const space of spaces) {
      if (!this.s.perms.canSpace(context, space, 'view')) continue;
      const role = this.s.perms.spaceRole(context, space)!;
      const via: RoleSource[] = [];
      if (context.isAdmin) via.push({ type: 'admin', name: '' });
      else {
        if (space.kind === 'personal' && space.owner_id === row.id) via.push({ type: 'owner', name: '' });
        const grants = this.s.db.all<{ subject_type: string; subject_id: number; role: SpaceRole }>('SELECT subject_type, subject_id, role FROM space_permissions WHERE space_id = ?', space.id);
        for (const grant of grants) {
          // Nur die Einträge, aus denen die wirksame (höchste) Rolle folgt
          if (ROLE_RANK[grant.role] !== ROLE_RANK[role]) continue;
          if (grant.subject_type === 'authenticated') via.push({ type: 'authenticated', name: '' });
          else if (grant.subject_type === 'anonymous' && anonymousAccess) via.push({ type: 'anonymous', name: '' });
          else if (grant.subject_type === 'user' && grant.subject_id === row.id) via.push({ type: 'user', name: row.display_name });
          else if (grant.subject_type === 'group' && context.groupIds.includes(grant.subject_id)) via.push({ type: 'group', name: groups.find((g) => g.id === grant.subject_id)?.name ?? '' });
        }
      }
      visible.push({ key: space.key, name: space.name, icon: space.icon, kind: space.kind, archived: !!space.archived_at, role, via });
    }

    const byId = new Map(spaces.map((s) => [s.id, s]));
    const ids = this.s.perms.viewableSpaceIds(context);
    const boards = ids.length ? this.s.db.all<BoardRow>(`SELECT * FROM task_boards WHERE space_id IN (${ids.map(() => '?').join(',')}) ORDER BY name COLLATE NOCASE`, ...ids) : [];
    const open = new Map(
      this.s.db.all<{ board_id: number; n: number }>("SELECT board_id, COUNT(*) AS n FROM tasks WHERE deleted_at IS NULL AND status != 'done' GROUP BY board_id").map((r) => [r.board_id, r.n]),
    );
    const projects = boards.map((board) => {
      const space = byId.get(board.space_id)!;
      const access = this.s.projectAccess.of(context, board, space);
      return {
        id: board.id,
        name: board.name,
        spaceKey: space.key,
        spaceName: space.name,
        roleMode: board.role_mode,
        role: access.role,
        canEdit: access.edit,
        canManage: access.manage,
        canAssign: access.assign,
        canComment: access.comment,
        openTasks: open.get(board.id) ?? 0,
      };
    });

    this.audit(auth, row, 'access');
    return {
      user: { ...this.s.users.ref(row), status: row.status, isAdmin: context.isAdmin, email: row.email },
      groups: groups.map((g) => ({ id: g.id, name: g.name, isTeam: !!g.is_team, permissions: parseJson<string[]>(g.permissions, []) })),
      permissions,
      spaces: visible,
      projects,
    };
  }

  tasks(auth: AuthContext, userId: number, options: { scope?: TaskScope; done?: boolean; boardId?: number } = {}): { items: TaskDto[]; limited: boolean } {
    const { row, context } = this.target(auth, userId);
    const scope = options.scope ?? 'involved';
    const limit = 500;
    const items = this.s.tasks.query(context, {
      assignee: scope === 'involved' ? row.id : undefined,
      teamOpen: scope === 'team',
      boardId: options.boardId,
      status: options.done ? undefined : 'open-all',
      limit,
    });
    // Seitentitel nur, wenn die Administration die Seite selbst lesen darf
    const safe = items.map((task) => {
      if (!task.page) return task;
      const page = this.s.pages.get(task.page.id);
      const space = page ? this.s.spaces.get(page.space_id) : undefined;
      return page && space && this.s.perms.canViewPage(auth, page, space) ? task : { ...task, page: null };
    });
    this.audit(auth, row, 'tasks');
    return { items: safe, limited: items.length >= limit };
  }
}
