import type { Page } from '@playwright/test';
import { test, expect, ready, expectAccessible } from './support/fixtures';
import { AUTH, EDITOR, unique } from './support/data';

/**
 * Projektplanung von Anfang bis Ende: Standort anlegen, eine Aufgabe mit Mitwirkenden, Team, Standort, Risiko und
 * Aufwand pflegen, Projektrollen vergeben, die Sicht der eingeschränkten Rolle, Auslastung und „Anwender prüfen“.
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

test.describe('Projektplanung', () => {
  test.use({ storageState: AUTH.admin });
  // Die Schritte bauen aufeinander auf
  test.describe.configure({ mode: 'serial' });

  const location = unique('Standort');
  const team = unique('Team');
  const taskTitle = unique('Switch tauschen');
  let boardId = 0;

  test('Standort anlegen und eine Aufgabe mit allen Angaben pflegen', async ({ page, seed }) => {
    await page.goto('/admin/planning');
    await ready(page);
    await page.getByRole('button', { name: 'Neuer Standort' }).click();
    const form = page.getByRole('dialog', { name: 'Neuer Standort' });
    await form.getByLabel('Name').fill(location);
    await form.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByRole('cell', { name: location, exact: true })).toBeVisible();
    await expectAccessible(page, '.admin-layout');

    const group = await post(page, '/api/v1/admin/groups', { name: team });
    const members = await page.request.put(`/api/v1/admin/groups/${group.id}/members`, { headers: HEADERS, data: { userIds: [seed.editorId] } });
    expect(members.ok(), await members.text()).toBeTruthy();
    const board = await post(page, `/api/v1/spaces/${seed.spaceKey}/boards`, { name: unique('Netzumbau'), leadIds: [seed.adminId] });
    boardId = board.id;
    await post(page, `/api/v1/boards/${boardId}/tasks`, { title: taskTitle, assigneeId: seed.adminId, dueDate: offsetDay(10) });

    await page.addInitScript(() => localStorage.setItem('knowstead.tasks.view', 'board'));
    await page.goto(`/s/${seed.spaceKey}/tasks?board=${boardId}`);
    await ready(page);
    await expect(page.locator('.project-facts')).toContainText('Meine Rolle: Projektleitung');
    const card = page.locator('.task-card', { hasText: taskTitle });
    await card.click();
    const dialog = page.getByRole('dialog', { name: 'Aufgabe' });
    await dialog.getByRole('textbox', { name: 'Mitwirkende' }).fill('Erika');
    await page.locator('.picker-item', { hasText: EDITOR.displayName }).click();
    await dialog.getByLabel('Team', { exact: true }).selectOption({ label: team });
    await dialog.getByLabel('Aufwand (Stunden)').fill('24');
    await dialog.getByLabel('Risiko', { exact: true }).selectOption('high');
    await dialog.getByLabel('Risikobeschreibung').fill('Ersatzteil mit langer Lieferzeit');
    await dialog.getByLabel('Standort hinzufügen …').selectOption({ label: location });
    await expectAccessible(page, '.modal');
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await expect(dialog).toHaveCount(0);

    await expect(card).toContainText('Risiko hoch');
    await expect(card).toContainText(team);
    await expect(card).toContainText(location);
    await expect(card.locator('.task-people .avatar')).toHaveCount(2);

    // Filter und Liste zeigen die neuen Spalten
    await page.getByLabel('Nach Standort filtern').selectOption({ label: location });
    await expect(card).toBeVisible();
    await page.getByRole('button', { name: 'Liste', exact: true }).click();
    await expect(page.getByRole('columnheader', { name: 'Standorte' })).toBeVisible();
    await expect(page.getByRole('row', { name: new RegExp(taskTitle) })).toContainText(team);
  });

  test('Projektangaben und Rollen: „Nur Projektrollen“ mit einer Person für eigene Aufgaben', async ({ page, seed }) => {
    await page.goto(`/s/${seed.spaceKey}/tasks?board=${boardId}`);
    await ready(page);
    await page.getByRole('button', { name: 'Plan bearbeiten' }).click();
    const dialog = page.getByRole('dialog', { name: 'Plan bearbeiten' });
    await dialog.getByRole('tab', { name: 'Projekt' }).click();
    await dialog.getByLabel('Projektstatus').selectOption('active');
    await dialog.getByLabel('Zieltermin').fill(offsetDay(3));
    await dialog.getByRole('tab', { name: 'Rollen' }).click();
    await dialog.getByLabel('Wer darf ändern?').selectOption('roles');
    await dialog.getByPlaceholder('Person oder Gruppe hinzufügen …').fill('Erika');
    await page.locator('.picker-item', { hasText: EDITOR.displayName }).click();
    await dialog.getByLabel(`Rolle von ${EDITOR.displayName}`).selectOption('contributor');
    await expectAccessible(page, '.modal');
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await expect(dialog).toHaveCount(0);

    const facts = page.locator('.project-facts');
    await expect(facts).toContainText('In Arbeit');
    // Die Aufgabe ist erst nach dem Zieltermin fällig
    await expect(facts).toContainText('Zieltermin gefährdet');
    await expect(facts).toContainText('Nur Projektrollen');
  });

  test('Mit „Nur eigene Aufgaben“ ändert man den Stand, sonst nichts', async ({ browser, seed }) => {
    const context = await browser.newContext({ storageState: AUTH.editor, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
    const page = await context.newPage();
    try {
      await page.addInitScript(() => localStorage.setItem('knowstead.tasks.view', 'board'));
      await page.goto(`/s/${seed.spaceKey}/tasks?board=${boardId}`);
      await ready(page);
      await expect(page.locator('.project-facts')).toContainText('Meine Rolle: Nur eigene Aufgaben');
      await expect(page.getByRole('button', { name: 'Plan bearbeiten' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Aufgabe hinzufügen' })).toHaveCount(0);
      const card = page.locator('.task-card', { hasText: taskTitle });
      await card.click();
      const dialog = page.getByRole('dialog', { name: 'Aufgabe' });
      await expect(dialog.getByText('darfst du bei deinen Aufgaben')).toBeVisible();
      await expect(dialog.getByPlaceholder('Titel der Aufgabe')).toBeDisabled();
      await expect(dialog.getByLabel('Aufwand (Stunden)')).toBeDisabled();
      await expect(dialog.getByRole('button', { name: 'Löschen' })).toHaveCount(0);
      // Den Status gibt die Spalte vor – ein eigenes Feld hat der Dialog nicht
      await expect(dialog.getByLabel('Status', { exact: true })).toHaveCount(0);
      await dialog.getByLabel('Spalte', { exact: true }).selectOption('doing');
      await dialog.getByRole('button', { name: 'Speichern' }).click();
      await expect(dialog).toHaveCount(0);
      await card.click();
      await expect(page.getByRole('dialog', { name: 'Aufgabe' }).getByLabel('Spalte', { exact: true })).toHaveValue('doing');
    } finally {
      await context.close();
    }
  });

  test('Auslastung zeigt Personen und Teams je Woche', async ({ page, seed }) => {
    // Ohne Aufwandsschätzung: Die Wochen zeigen die Aufgabe trotzdem
    const loose = unique('Ohne Aufwand');
    await post(page, `/api/v1/boards/${boardId}/tasks`, { title: loose, assigneeId: seed.editorId, dueDate: offsetDay(30) });
    await page.goto('/workload');
    await ready(page);
    await expect(page.getByRole('heading', { name: 'Auslastung', level: 1 })).toBeVisible();
    const row = page.locator('.workload-table tbody tr', { hasText: EDITOR.displayName }).first();
    await expect(row.locator('.load-percent').first()).toContainText('%');
    await expect(row.locator('.workload-facts')).toContainText('ohne Schätzung');
    await expect(row.locator('.load-due').first()).toContainText('fällig');

    // Überfahren einer Woche zeigt die Aufgaben dahinter; mit der Tastatur geht es per Enter
    const cell = row.locator('.load-trigger').first();
    await cell.hover();
    const peek = page.getByRole('dialog', { name: `${EDITOR.displayName} · KW` });
    await expect(peek.getByRole('link', { name: loose })).toBeVisible();
    await expect(peek.locator('li', { hasText: loose })).toContainText('ohne Schätzung');
    await expectAccessible(page, '.load-peek');
    await page.mouse.move(0, 0);
    await expect(peek).toHaveCount(0);
    await cell.focus();
    await page.keyboard.press('Enter');
    await expect(peek.getByRole('link').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(peek).toHaveCount(0);
    await expect(cell).toBeFocused();

    await row.locator('.workload-name').click();
    await expect(page.locator('.workload-detail')).toContainText(taskTitle);
    await expectAccessible(page, '.workload-page');

    await page.getByRole('tab', { name: /^Teams/ }).click();
    const teamRow = page.locator('.workload-table tbody tr', { hasText: team }).first();
    await expect(teamRow).toContainText('1 Mitglied');
    await teamRow.locator('.workload-name').click();
    await expect(page.locator('.workload-nested', { hasText: EDITOR.displayName })).toBeVisible();
  });

  test('„Anwender prüfen“ zeigt Rechte mit Herkunft und die Aufgaben der Person', async ({ page }) => {
    await page.goto('/admin/access');
    await ready(page);
    await expect(page.getByRole('heading', { name: 'Rollen & Zugriff', level: 1 })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Rollen im Plan (Projekt)' })).toBeVisible();
    await expectAccessible(page, '.admin-layout');

    await page.getByRole('tab', { name: 'Anwender prüfen' }).click();
    await page.getByPlaceholder('Person suchen …').fill('Erika');
    await page.locator('.picker-item', { hasText: EDITOR.displayName }).click();
    await expect(page.getByRole('heading', { name: `Aufgaben aus Sicht von ${EDITOR.displayName}` })).toBeVisible();
    await expect(page.getByRole('heading', { name: /^Sichtbare Bereiche/ })).toBeVisible();
    await expect(page.locator('.admin-layout')).toContainText(`Gruppe`);
    const task = page.locator('.workload-tasks li', { hasText: taskTitle });
    await expect(task).toContainText('Nur Stand');
    await expectAccessible(page, '.admin-layout');
  });

  test('Aus „Erledigt“ zurückgeholt: Der Status folgt der Spalte', async ({ page, seed }) => {
    const task = await post(page, `/api/v1/boards/${boardId}/tasks`, { title: unique('Hin und zurück'), bucket: 'done' });
    await page.goto(`/s/${seed.spaceKey}/tasks?board=${boardId}&task=${task.id}`);
    await ready(page);
    const dialog = page.getByRole('dialog', { name: 'Aufgabe' });
    const column = dialog.getByLabel('Spalte', { exact: true });
    await expect(column).toHaveValue('done');
    await expect(dialog.getByText('Fortschritt: 100 %')).toBeVisible();
    await column.selectOption('doing');
    await expect(dialog.getByText('Fortschritt: 0 %')).toBeVisible();
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    // Per Verweis geöffnet: Nach dem Speichern bleibt der Dialog zu
    await expect(page).not.toHaveURL(/task=/);
    await expect(dialog).toHaveCount(0);
    const board = await (await page.request.get(`/api/v1/boards/${boardId}`, { headers: HEADERS })).json();
    const saved = board.tasks.find((x: { id: number }) => x.id === task.id);
    expect([saved.bucket, saved.status, saved.progress]).toEqual(['doing', 'doing', 0]);
  });
});
