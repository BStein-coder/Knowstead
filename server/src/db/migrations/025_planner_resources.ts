import type { Migration } from '../migrate.ts';

/**
 * Projektplanung: Risiko, Team, Standorte, Mitwirkende und Aufwand je Aufgabe; Projektangaben je Plan
 * (Status, Priorität, Risiko, Zieltermin, Team, Standorte) und Projektrollen; Wochenstunden je Person.
 *
 * Bestehende Pläne verhalten sich unverändert: Ihre Rechte kommen weiter vom Bereich (`role_mode = 'space'`),
 * Projektrollen vergibt niemand automatisch. Vorhandene eigene Gruppen gelten als Teams.
 */
export const migration025: Migration = {
  version: 25,
  name: 'planner_resources',
  up: (db) => {
    db.exec(`
      ALTER TABLE tasks ADD COLUMN risk TEXT NOT NULL DEFAULT '' CHECK (risk IN ('', 'low', 'medium', 'high'));
      ALTER TABLE tasks ADD COLUMN risk_note TEXT NOT NULL DEFAULT '';
      ALTER TABLE tasks ADD COLUMN team_id INTEGER REFERENCES groups(id) ON DELETE SET NULL;
      ALTER TABLE tasks ADD COLUMN effort_hours REAL;
      CREATE INDEX idx_tasks_team ON tasks(team_id) WHERE team_id IS NOT NULL;

      ALTER TABLE task_boards ADD COLUMN status TEXT NOT NULL DEFAULT '' CHECK (status IN ('', 'planning', 'active', 'paused', 'done'));
      ALTER TABLE task_boards ADD COLUMN priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent'));
      ALTER TABLE task_boards ADD COLUMN risk TEXT NOT NULL DEFAULT '' CHECK (risk IN ('', 'low', 'medium', 'high'));
      ALTER TABLE task_boards ADD COLUMN risk_note TEXT NOT NULL DEFAULT '';
      ALTER TABLE task_boards ADD COLUMN target_date TEXT;
      ALTER TABLE task_boards ADD COLUMN team_id INTEGER REFERENCES groups(id) ON DELETE SET NULL;
      -- 'space': wer im Bereich bearbeiten darf, darf planen; 'roles': nur Projektrollen (und die Bereichsverwaltung)
      ALTER TABLE task_boards ADD COLUMN role_mode TEXT NOT NULL DEFAULT 'space' CHECK (role_mode IN ('space', 'roles'));

      CREATE TABLE board_roles (
        board_id INTEGER NOT NULL REFERENCES task_boards(id) ON DELETE CASCADE,
        subject_type TEXT NOT NULL CHECK (subject_type IN ('user', 'group')),
        subject_id INTEGER NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('lead', 'member', 'contributor')),
        added_at TEXT NOT NULL,
        PRIMARY KEY (board_id, subject_type, subject_id)
      ) WITHOUT ROWID;
      CREATE INDEX idx_board_roles_subject ON board_roles(subject_type, subject_id);

      CREATE TABLE locations (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
      CREATE TABLE task_locations (
        task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        location_id INTEGER NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
        PRIMARY KEY (task_id, location_id)
      ) WITHOUT ROWID;
      CREATE INDEX idx_task_locations_location ON task_locations(location_id);
      CREATE TABLE board_locations (
        board_id INTEGER NOT NULL REFERENCES task_boards(id) ON DELETE CASCADE,
        location_id INTEGER NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
        PRIMARY KEY (board_id, location_id)
      ) WITHOUT ROWID;

      -- Mitwirkende neben der verantwortlichen Person
      CREATE TABLE task_members (
        task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        PRIMARY KEY (task_id, user_id)
      ) WITHOUT ROWID;
      CREATE INDEX idx_task_members_user ON task_members(user_id);

      -- Wochenstunden für die Auslastung (NULL = Vorgabe aus den Einstellungen)
      ALTER TABLE users ADD COLUMN weekly_hours REAL;
      -- Gruppen, die in Aufgaben und Auslastung als Team erscheinen
      ALTER TABLE groups ADD COLUMN is_team INTEGER NOT NULL DEFAULT 0;
      UPDATE groups SET is_team = 1 WHERE is_system = 0;
    `);
  },
};
