/**
 * Rechte in Plänen (Projekten): die Rolle im Bereich, ergänzt um Projektrollen.
 *
 * Grundregel: Ohne Leserecht im Bereich geht nichts. Darüber hinaus gilt
 *
 * - **Bereichsverwaltung** darf in jedem Plan alles.
 * - **Rechte-Modus „wie im Bereich“** (Vorgabe): Wer im Bereich bearbeiten darf, plant wie gewohnt.
 * - **Rechte-Modus „Projektrollen“**: Nur Projektrollen dürfen ändern; alle anderen lesen (und schreiben
 *   im Chat, wenn sie im Bereich kommentieren dürfen).
 * - **Projektrollen** gelten in beiden Modi zusätzlich – so kann auch mitarbeiten, wer im Bereich nur liest.
 *   Sie vergibt nur die Projektleitung oder die Bereichsverwaltung.
 *
 * Archivierte Bereiche sind für alle schreibgeschützt.
 */
import type { Services } from '../../services.ts';
import type { AuthContext } from '../../core/permissions.ts';
import type { SpaceRow } from '../../core/types.ts';
import { Db } from '../../db/database.ts';
import { forbidden, unauthorized } from '../../core/errors.ts';

export const PROJECT_ROLES = ['lead', 'member', 'contributor'] as const;
export type ProjectRole = (typeof PROJECT_ROLES)[number];

export type RoleMode = 'space' | 'roles';

const RANK: Record<ProjectRole, number> = { contributor: 1, member: 2, lead: 3 };

export const PROJECT_ROLE_LABELS: Record<ProjectRole, string> = {
  lead: 'Projektleitung',
  member: 'Mitarbeit',
  contributor: 'Nur eigene Aufgaben',
};

/** Was die Projektrollen dürfen – für die Rollenübersicht, damit sie nicht von der Prüfung unten abweicht. */
export const PROJECT_ROLE_CAPABILITIES: Record<ProjectRole, ProjectCapability[]> = {
  lead: ['view', 'comment', 'progress', 'edit', 'manage', 'assign'],
  member: ['view', 'comment', 'progress', 'edit'],
  contributor: ['view', 'comment', 'progress'],
};

export type ProjectCapability = 'view' | 'comment' | 'progress' | 'edit' | 'manage' | 'assign';

export interface ProjectAccess {
  view: boolean;
  /** Im Chat der Aufgaben schreiben */
  comment: boolean;
  /** Aufgaben anlegen, ändern, verschieben, in den Papierkorb legen */
  edit: boolean;
  /** Nur bei den eigenen Aufgaben: Status, Spalte, Fortschritt und Checklistenhaken */
  own: boolean;
  /** Name, Spalten und Projektangaben ändern */
  manage: boolean;
  /** Projektrollen vergeben und den Rechte-Modus wechseln */
  assign: boolean;
  /** Plan löschen, Aufgaben endgültig löschen */
  admin: boolean;
  /** Höchste eigene Projektrolle (selbst oder über eine Gruppe) */
  role: ProjectRole | null;
}

const NOTHING: ProjectAccess = { view: false, comment: false, edit: false, own: false, manage: false, assign: false, admin: false, role: null };

export interface AccessBoard {
  id: number;
  role_mode: RoleMode;
}

export class ProjectAccessService {
  private readonly s: Services;

  constructor(s: Services) {
    this.s = s;
  }

  /** Eigene Projektrollen in allen Plänen – eine Abfrage je Anfrage, auch für lange Listen. */
  rolesFor(auth: AuthContext): Map<number, ProjectRole> {
    const cached = auth.cache.get('projectRoles') as Map<number, ProjectRole> | undefined;
    if (cached) return cached;
    const roles = new Map<number, ProjectRole>();
    if (auth.user) {
      const groups = auth.groupIds.length ? ` OR (subject_type = 'group' AND subject_id IN ${Db.placeholders(auth.groupIds.length)})` : '';
      const rows = this.s.db.all<{ board_id: number; role: ProjectRole }>(
        `SELECT board_id, role FROM board_roles WHERE (subject_type = 'user' AND subject_id = ?)${groups}`,
        auth.user.id,
        ...auth.groupIds,
      );
      for (const r of rows) {
        const current = roles.get(r.board_id);
        if (!current || RANK[r.role] > RANK[current]) roles.set(r.board_id, r.role);
      }
    }
    auth.cache.set('projectRoles', roles);
    return roles;
  }

  of(auth: AuthContext, board: AccessBoard, space: SpaceRow): ProjectAccess {
    if (auth.via === 'system') return { view: true, comment: true, edit: true, own: true, manage: true, assign: true, admin: true, role: null };
    const perms = this.s.perms;
    if (!perms.canSpace(auth, space, 'view')) return NOTHING;
    // Anonyme Besucher dürfen niemals schreiben
    if (!auth.user) return { ...NOTHING, view: true };
    const spaceAdmin = perms.canSpace(auth, space, 'admin');
    const writable = !space.archived_at;
    const role = this.rolesFor(auth).get(board.id) ?? null;
    const full = spaceAdmin || role === 'lead';
    const fromSpace = board.role_mode === 'space' && perms.canSpace(auth, space, 'edit');
    const edit = writable && (full || fromSpace || role === 'member');
    return {
      view: true,
      comment: writable && (edit || role !== null || perms.canSpace(auth, space, 'comment')),
      edit,
      own: writable && (edit || role === 'contributor'),
      manage: writable && (full || fromSpace),
      assign: writable && full,
      admin: spaceAdmin,
      role,
    };
  }

  require(auth: AuthContext, board: AccessBoard, space: SpaceRow, capability: 'view' | 'comment' | 'edit' | 'manage' | 'assign'): ProjectAccess {
    const access = this.of(auth, board, space);
    if (access[capability]) return access;
    if (!auth.user) throw unauthorized();
    // Gleiche Meldungen wie bei Bereichsrechten; im Modus „Projektrollen“ mit dem passenden Hinweis
    if (space.archived_at && access.view) throw forbidden('Der Bereich ist archiviert und kann nicht bearbeitet werden');
    if (access.view && capability === 'assign') throw forbidden('Projektrollen vergibt nur die Projektleitung oder die Bereichsverwaltung');
    if (access.view && board.role_mode === 'roles') throw forbidden('In diesem Plan gelten Projektrollen – dafür fehlt dir die passende Rolle');
    throw forbidden('Dafür fehlt dir die Berechtigung in diesem Bereich');
  }
}
