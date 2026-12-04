/**
 * Kalendertag (JJJJ-MM-TT) am Ort des Servers, also in dessen Zeitzone (`TZ`).
 *
 * Maßstab für alles, was „heute“ meint – Fälligkeiten, Vertretungen, Erinnerungen. `toISOString()` lieferte den Tag
 * in UTC: In Mitteleuropa galt dadurch nach Mitternacht noch bis zu zwei Stunden lang der Vortag.
 */
export function localDay(date: Date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
