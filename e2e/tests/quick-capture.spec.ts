import type { Page } from '@playwright/test';
import { test, expect, ready, expectAccessible } from './support/fixtures';
import { AUTH, EDITOR, unique } from './support/data';
import { isSelfMention, localIso, matchPeople, mentionQuery, parseQuickTask, splitSelection } from '../../web/src/lib/quickCapture';

/**
 * Schnellerfassung von Aufgaben: die Kurzschreibweise („@Person morgen !hoch 4h“) als reine Funktion, dann „Neue Aufgabe“
 * von überall, aus markiertem Seitentext (Lese- und Bearbeitungsansicht), in der Spalte eines Plans und in „Meine Aufgaben“.
 */
const HEADERS = { 'x-knowstead-client': 'e2e' };
const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const offsetDay = (days: number) => ymd(new Date(Date.now() + days * 86400000));

async function post(page: Page, url: string, data: Record<string, unknown>) {
  const res = await page.request.post(url, { headers: HEADERS, data });
  expect(res.ok(), await res.text()).toBeTruthy();
  return res.json();
}

/** Alle offenen Aufgaben eines Plans (Titel → Aufgabe) */
async function tasksOf(page: Page, boardId: number) {
  const res = await page.request.get(`/api/v1/boards/${boardId}`);
  expect(res.ok()).toBeTruthy();
  const data = (await res.json()) as { tasks: { title: string; assignee: { id: number } | null; dueDate: string | null; priority: string; effortHours: number | null; page: { id: number } | null; notes: string }[] };
  return data.tasks;
}

test.describe('Kurzschreibweise – Erkennung', () => {
  // Mittwoch, 9. Dezember 2026
  const today = new Date(2026, 11, 9);
  const parse = (text: string, dismissed: string[] = []) => parseQuickTask(text, { today, dismissed: new Set(dismissed) });

  test('Person, Termin, Priorität und Aufwand werden erkannt, der Rest bleibt Titel', () => {
    const r = parse('Switch im Lager tauschen @anna morgen !hoch 4h');
    expect(r.title).toBe('Switch im Lager tauschen');
    expect(r.mention?.name).toBe('anna');
    expect(r.due?.date).toBe('2026-12-10');
    expect(r.priority?.value).toBe('high');
    expect(r.effort?.hours).toBe(4);
  });

  test('Wochentage zählen ab morgen, Datumsangaben nach heutigem Stand', () => {
    expect(parse('Bericht Mittwoch').due?.date).toBe('2026-12-16');
    expect(parse('Bericht Freitag').due?.date).toBe('2026-12-11');
    expect(parse('Bericht heute').due?.date).toBe('2026-12-09');
    expect(parse('Bericht übermorgen').due?.date).toBe('2026-12-11');
    expect(parse('Bericht 12.12.').due?.date).toBe('2026-12-12');
    expect(parse('Bericht 3.1.').due?.date).toBe('2027-01-03');
    expect(parse('Bericht 24.12.2026').due?.date).toBe('2026-12-24');
    expect(parse('Bericht 2026-12-31').due?.date).toBe('2026-12-31');
    expect(parse('Report friday').due?.date).toBe('2026-12-11');
  });

  test('Vorwörter gehen mit dem Termin; „ab Montag“ bleibt Text', () => {
    expect(parse('Bericht bis Freitag schreiben').title).toBe('Bericht schreiben');
    expect(parse('Treffen am Montag vorbereiten').title).toBe('Treffen vorbereiten');
    const start = parse('Arbeiten ab Montag starten');
    expect(start.due).toBeNull();
    expect(start.title).toBe('Arbeiten ab Montag starten');
  });

  test('Zahlen mit Punkt, vergangene und ungültige Daten sind keine Termine', () => {
    for (const text of ['Version 2.5 prüfen', 'Version 2.5.1 prüfen', 'Version 2.5.10 prüfen', '31.2. Quatsch', 'Bericht 1.12.2020', 'Bericht 2020-01-01']) {
      expect(parse(text).due, text).toBeNull();
    }
  });

  test('Aufwand in Stunden und Minuten, Dezimalkomma, Satzzeichen am Wortende', () => {
    expect(parse('Aufgabe 1,5h').effort?.hours).toBe(1.5);
    expect(parse('Aufgabe 30min').effort?.hours).toBe(0.5);
    expect(parse('Aufgabe 2std').effort?.hours).toBe(2);
    expect(parse('Aufgabe 0h').effort).toBeNull();
    const r = parse('Bericht bis Freitag, @tom.');
    expect(r.mention?.name).toBe('tom');
    expect(r.due?.date).toBe('2026-12-11');
    expect(r.title).toBe('Bericht');
  });

  test('E-Mail-Adressen, unbekannte Ausrufe und doppelte Angaben bleiben im Titel', () => {
    expect(parse('Mail an info@example.com schicken').title).toBe('Mail an info@example.com schicken');
    expect(parse('Das ist !wichtig').priority).toBeNull();
    const twice = parse('Etwas @anna @tom morgen übermorgen');
    expect(twice.mention?.name).toBe('anna');
    expect(twice.title).toBe('Etwas @tom übermorgen');
  });

  test('Bestünde der Titel nur aus Angaben, zählt alles als Titel', () => {
    for (const text of ['morgen', '@anna', '!hoch 4h']) {
      const r = parse(text);
      expect(r.title).toBe(text);
      expect(r.mention ?? r.due ?? r.priority ?? r.effort).toBeNull();
    }
  });

  test('Aufgehobene Erkennungen bleiben Text', () => {
    const r = parse('Freitag Bericht', ['freitag']);
    expect(r.due).toBeNull();
    expect(r.title).toBe('Freitag Bericht');
  });

  test('Personen: Namensanfang, Benutzername, „ich“', () => {
    const users = [
      { username: 'anna', displayName: 'Anna Schmidt' },
      { username: 'hanna', displayName: 'Hanna Anders' },
      { username: 'tom.becker', displayName: 'Tom Becker' },
    ];
    expect(matchPeople('anna', users).matches).toHaveLength(1);
    expect(matchPeople('anna', users).exact?.displayName).toBe('Anna Schmidt');
    expect(matchPeople('becker', users).matches[0].displayName).toBe('Tom Becker');
    expect(matchPeople('tom.becker', users).exact?.displayName).toBe('Tom Becker');
    expect(matchPeople('nobody', users).matches).toHaveLength(0);
    expect(mentionQuery('anna.schmidt')).toBe('anna');
    expect(isSelfMention('Ich')).toBe(true);
    expect(isSelfMention('me')).toBe(true);
    expect(isSelfMention('anna')).toBe(false);
  });

  test('Markierter Text: erste Zeile als Titel, langer Text als Beschreibung', () => {
    expect(splitSelection('Firewall-Regeln prüfen')).toEqual({ title: 'Firewall-Regeln prüfen', notes: '' });
    const multi = splitSelection('Erste Zeile\nZweite Zeile');
    expect(multi.title).toBe('Erste Zeile');
    expect(multi.notes).toBe('Erste Zeile\nZweite Zeile');
    const long = splitSelection('wort '.repeat(80));
    expect(long.title.length).toBeLessThanOrEqual(142);
    expect(long.title.endsWith('…')).toBe(true);
    expect(long.notes.length).toBeGreaterThan(long.title.length);
  });

  test('Datum nach lokaler Zeit, nicht UTC', () => {
    expect(localIso(new Date(2026, 0, 1, 0, 30))).toBe('2026-01-01');
    expect(localIso(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
  });
});

test.describe('Schnellerfassung im Browser', () => {
  test.use({ storageState: AUTH.admin });
  test.describe.configure({ mode: 'serial' });

  const boardName = unique('Erfassung');
  const base = unique('qq').replace(/\s+/g, '');
  let boardId = 0;

  test.beforeAll(async ({ browser, seed }) => {
    const context = await browser.newContext({ storageState: AUTH.admin });
    const page = await context.newPage();
    boardId = (await post(page, `/api/v1/spaces/${seed.spaceKey}/boards`, { name: boardName })).id;
    // Zwei Personen, die auf dasselbe Kürzel passen
    for (const suffix of ['a', 'b']) {
      await post(page, '/api/v1/admin/users', { username: `${base}${suffix}`, displayName: `Quinn ${base}${suffix.toUpperCase()}`, email: `${base}${suffix}@example.com`, password: 'E2E-Quinn-geheim-1' });
    }
    await context.close();
  });

  test('„T“ öffnet „Neue Aufgabe“: Kürzel werden erkannt, Enter legt an', async ({ page }) => {
    const title = unique('Switch tauschen');
    await page.goto('/');
    await ready(page);
    await page.keyboard.press('t');
    const dialog = page.getByRole('dialog', { name: 'Neue Aufgabe' });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Plan').selectOption({ label: boardName });
    const input = dialog.getByLabel('Was ist zu tun?');
    await input.fill(`${title} @erika morgen !hoch 4h`);
    const chips = dialog.getByRole('group', { name: 'Erkannte Angaben' });
    await expect(chips).toContainText(`Verantwortlich: ${EDITOR.displayName}`);
    await expect(chips).toContainText('Priorität Hoch');
    await expect(chips).toContainText('4 h Aufwand');
    await expect(chips).toContainText('Fällig');
    await expect(dialog.getByText(`Titel: ${title}`)).toBeVisible();
    await expectAccessible(page, '[role="dialog"]');
    await input.press('Enter');
    await expect(page.locator('.toast', { hasText: 'Aufgabe angelegt' })).toBeVisible();
    await expect(dialog).toHaveCount(0);
    const created = (await tasksOf(page, boardId)).find((t) => t.title === title);
    expect(created, 'Aufgabe im Plan').toBeTruthy();
    expect(created!.priority).toBe('high');
    expect(created!.effortHours).toBe(4);
    expect(created!.dueDate).toBe(offsetDay(1));
    expect(created!.assignee).not.toBeNull();
  });

  test('Eine unklare Person sperrt das Anlegen – Auswahl oder Aufheben lösen es', async ({ page }) => {
    const title = unique('Rechnung prüfen');
    await page.goto('/');
    await ready(page);
    await page.getByRole('button', { name: 'Erstellen', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Neue Aufgabe' }).click();
    const dialog = page.getByRole('dialog', { name: 'Neue Aufgabe' });
    await dialog.getByLabel('Plan').selectOption({ label: boardName });
    await dialog.getByLabel('Was ist zu tun?').fill(`${title} @${base} Freitag`);
    const submit = dialog.getByRole('button', { name: 'Anlegen' });
    await expect(dialog.getByText(`Wer ist „@${base}“?`)).toBeVisible();
    await expect(submit).toBeDisabled();
    await dialog.getByRole('button', { name: new RegExp(`${base}B$`) }).click();
    await expect(dialog.getByRole('group', { name: 'Erkannte Angaben' })).toContainText(`Verantwortlich: Quinn ${base}B`);
    await expect(submit).toBeEnabled();
    // Den Wochentag wieder als Text behandeln
    await dialog.getByRole('button', { name: 'Erkennung aufheben: freitag' }).click();
    await expect(dialog.getByText(`Titel: ${title} Freitag`)).toBeVisible();
    await submit.click();
    await expect(dialog).toHaveCount(0);
    const created = (await tasksOf(page, boardId)).find((t) => t.title === `${title} Freitag`);
    expect(created, 'Aufgabe ohne Termin').toBeTruthy();
    expect(created!.dueDate).toBeNull();
    expect(created!.assignee).not.toBeNull();
  });

  test('Eine unbekannte Person sperrt das Anlegen, bis die Erkennung aufgehoben ist', async ({ page }) => {
    await page.goto('/');
    await ready(page);
    await page.keyboard.press('t');
    const dialog = page.getByRole('dialog', { name: 'Neue Aufgabe' });
    await dialog.getByLabel('Was ist zu tun?').fill('Etwas tun @zzzzniemand');
    await expect(dialog.getByText('„@zzzzniemand“ – niemand gefunden')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Anlegen' })).toBeDisabled();
    await dialog.getByRole('button', { name: 'Erkennung aufheben: @zzzzniemand' }).click();
    await expect(dialog.getByRole('button', { name: 'Anlegen' })).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });

  test('Aus markiertem Text einer Seite wird eine verknüpfte Aufgabe', async ({ page, seed }) => {
    const text = unique('Firewall-Regeln prüfen');
    const created = await post(page, '/api/v1/pages', { spaceKey: seed.spaceKey, title: unique('Netzkonzept'), content: `<p>${text}</p><p>Ein weiterer Absatz.</p>` });
    await page.goto(`/s/${seed.spaceKey}/p/${created.id}`);
    await ready(page);
    await page.evaluate((needle) => {
      const p = [...document.querySelectorAll('.page-content p')].find((el) => el.textContent?.includes(needle))!;
      const range = document.createRange();
      range.selectNodeContents(p);
      const sel = window.getSelection()!;
      sel.removeAllRanges();
      sel.addRange(range);
    }, text);
    await page.getByRole('button', { name: 'Als Aufgabe' }).click();
    const dialog = page.getByRole('dialog', { name: 'Als Aufgabe anlegen' });
    await expect(dialog.getByLabel('Was ist zu tun?')).toHaveValue(text);
    await expect(dialog.getByText(`Mit dieser Seite verknüpfen: ${created.title}`)).toBeVisible();
    await dialog.getByLabel('Plan').selectOption({ label: boardName });
    await dialog.getByLabel('Fällig').fill(offsetDay(5));
    await expectAccessible(page, '[role="dialog"]');
    await dialog.getByRole('button', { name: 'Anlegen' }).click();
    await expect(page.locator('.toast', { hasText: 'Aufgabe angelegt' })).toBeVisible();
    const task = (await tasksOf(page, boardId)).find((t) => t.title === text);
    expect(task, 'Aufgabe im Plan').toBeTruthy();
    expect(task!.page?.id).toBe(created.id);
    expect(task!.dueDate).toBe(offsetDay(5));
  });

  test('Auch im Editor: markieren, Knopf in der Leiste, ohne Verknüpfung anlegen', async ({ page, seed }) => {
    const text = unique('Backup-Konzept abstimmen');
    const created = await post(page, '/api/v1/pages', { spaceKey: seed.spaceKey, title: unique('Sicherung'), content: `<p>${text}</p>` });
    await page.goto(`/s/${seed.spaceKey}/edit/${created.id}`);
    await ready(page);
    await page.locator('.doc.editing p', { hasText: text }).click({ clickCount: 3 });
    await page.getByRole('button', { name: 'Markierten Text als Aufgabe anlegen' }).click();
    const dialog = page.getByRole('dialog', { name: 'Als Aufgabe anlegen' });
    await expect(dialog.getByLabel('Was ist zu tun?')).toHaveValue(text);
    // Aus dem Editor kennt der Dialog nur die Seitennummer – den Titel holt er selbst
    await expect(dialog.getByText(`Mit dieser Seite verknüpfen: ${created.title}`)).toBeVisible();
    await dialog.getByLabel('Plan').selectOption({ label: boardName });
    await dialog.getByLabel('Mit dieser Seite verknüpfen').uncheck();
    await dialog.getByRole('button', { name: 'Anlegen' }).click();
    await expect(dialog).toHaveCount(0);
    const task = (await tasksOf(page, boardId)).find((t) => t.title === text);
    expect(task, 'Aufgabe im Plan').toBeTruthy();
    expect(task!.page).toBeNull();
  });

  test('In der Spalte eines Plans gilt dieselbe Kurzschreibweise', async ({ page, seed }) => {
    const title = unique('Kabel beschriften');
    await page.addInitScript(() => localStorage.setItem('knowstead.tasks.view', 'board'));
    await page.goto(`/s/${seed.spaceKey}/tasks?board=${boardId}`);
    await ready(page);
    await page.getByRole('button', { name: 'Aufgabe hinzufügen' }).first().click();
    await page.getByPlaceholder('Was ist zu tun?').fill(`${title} @erika 2h`);
    const form = page.locator('.board-quick-add');
    await expect(form.getByRole('group', { name: 'Erkannte Angaben' })).toContainText(`Verantwortlich: ${EDITOR.displayName}`);
    await expect(form.getByRole('group', { name: 'Erkannte Angaben' })).toContainText('2 h Aufwand');
    await form.getByRole('button', { name: 'Anlegen' }).click();
    await expect(page.locator('.task-card', { hasText: title })).toBeVisible();
    const task = (await tasksOf(page, boardId)).find((t) => t.title === title);
    expect(task!.effortHours).toBe(2);
    expect(task!.assignee).not.toBeNull();
  });

  test('„Meine Aufgaben“: Neue Aufgabe ist für mich', async ({ page }) => {
    const title = unique('Eigene Aufgabe');
    await page.goto('/tasks');
    await ready(page);
    await page.getByRole('button', { name: 'Neue Aufgabe' }).click();
    const dialog = page.getByRole('dialog', { name: 'Neue Aufgabe' });
    await dialog.getByLabel('Plan').selectOption({ label: boardName });
    await dialog.getByLabel('Was ist zu tun?').fill(`${title} 30min`);
    await expect(dialog.getByRole('group', { name: 'Erkannte Angaben' })).toContainText('Mir zugewiesen');
    await dialog.getByRole('button', { name: 'Anlegen' }).click();
    await expect(page.getByText(title)).toBeVisible();
  });
});
