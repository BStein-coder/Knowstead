import type { Migration } from '../migrate.ts';

/**
 * Der Status einer Aufgabe folgt jetzt ihrer Spalte (erste = offen, letzte = erledigt, dazwischen = in Arbeit) –
 * vorhandene Aufgaben werden einmal angeglichen. Erledigtes bleibt erledigt und rückt in die letzte Spalte; offene
 * Aufgaben bleiben, wo sie sind, und bekommen den Status ihrer Spalte. Pläne mit nur einer Spalte bleiben unverändert.
 */
export const migration026: Migration = {
  version: 26,
  name: 'task_status_from_column',
  up: (db) => {
    for (const board of db.all<{ id: number; buckets: string }>('SELECT id, buckets FROM task_boards')) {
      const columns = columnIds(board.buckets);
      if (columns.length < 2) continue;
      const first = columns[0]!;
      const last = columns[columns.length - 1]!;
      db.run("UPDATE tasks SET bucket = ? WHERE board_id = ? AND status = 'done' AND bucket != ?", last, board.id, last);
      db.run("UPDATE tasks SET status = CASE WHEN bucket = ? THEN 'open' ELSE 'doing' END WHERE board_id = ? AND status != 'done'", first, board.id);
    }
  },
};

/** Spaltenkennungen eines Plans; Unlesbares gilt als „keine Spalten“, damit das Update nicht daran scheitert. */
function columnIds(json: string): string[] {
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) ? value.map((b) => (b as { id?: unknown } | null)?.id).filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}
