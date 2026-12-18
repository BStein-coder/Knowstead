import { request, type Browser, type Page } from '@playwright/test';
import { test, expect, expectAccessible, ready } from './support/fixtures';
import { AUTH, unique } from './support/data';

/**
 * Tabellen im Editor: Größe beim Einfügen wählen, Zeilen und Spalten über die „+“-Knöpfe am Tabellenrand ergänzen,
 * Tab in der letzten Zelle. Dazu der kurze Rundgang beim ersten neuen Dokument.
 */
const HEADERS = { 'x-knowstead-client': 'e2e' };

async function openNewPage(page: Page, spaceKey: string): Promise<void> {
  await page.goto(`/s/${spaceKey}/new`);
  await page.locator('main').getByRole('button', { name: 'Erstellen', exact: true }).click();
  await page.getByPlaceholder('Seitentitel').fill(unique('Tabellentest'));
  await page.locator('.editor-page .tiptap').click();
}

const cells = (page: Page) => page.locator('.editor-page .tiptap table td, .editor-page .tiptap table th');
const rows = (page: Page) => page.locator('.editor-page .tiptap table tr');
const firstRowCells = (page: Page) => rows(page).first().locator('th, td');

/** Wartet, bis der Editor die Auswahl aus dem Browser übernommen hat (er liest sie kurz nach dem Klick) – sonst gilt noch die alte Zelle. */
async function cursorInCell(page: Page, index: number): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const ed = (document.querySelector('.editor-page .tiptap') as unknown as { editor: { view: { domAtPos(p: number): { node: Node } }; state: { selection: { from: number } } } }).editor;
        const { node } = ed.view.domAtPos(ed.state.selection.from);
        const el = node instanceof Element ? node : node.parentElement;
        const all = [...document.querySelectorAll('.editor-page .tiptap table td, .editor-page .tiptap table th')];
        return all.indexOf(el?.closest('td, th') as Element);
      }),
    )
    .toBe(index);
}

test.describe('Tabellen im Editor', () => {
  test.use({ storageState: AUTH.editor });

  test('Größe im Raster wählen: mit der Maus, 4 × 5 mit Kopfzeile', async ({ page, seed }) => {
    await openNewPage(page, seed.spaceKey);
    await page.getByRole('toolbar').getByRole('button', { name: 'Tabelle einfügen' }).click();
    const picker = page.locator('.table-picker');
    await expect(picker).toBeVisible();
    await expectAccessible(page, '.table-picker');

    const target = picker.getByRole('button', { name: '4 Spalten × 5 Zeilen' });
    await target.hover();
    await expect(picker.getByText('4 × 5', { exact: true })).toBeVisible();
    await target.click();
    await expect(picker).toHaveCount(0);
    await expect(rows(page)).toHaveCount(5);
    await expect(firstRowCells(page)).toHaveCount(4);
    await expect(page.locator('.editor-page .tiptap table th')).toHaveCount(4);
  });

  test('Größe im Raster wählen: nur mit der Tastatur, ohne Kopfzeile', async ({ page, seed }) => {
    await openNewPage(page, seed.spaceKey);
    const open = () => page.getByRole('toolbar').getByRole('button', { name: 'Tabelle einfügen' }).click();
    const picker = page.locator('.table-picker');
    // Escape schließt das Raster, ohne etwas einzufügen
    await open();
    await expect(picker).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
    await expect(page.locator('.editor-page .tiptap table')).toHaveCount(0);

    await open();
    // Der Fokus liegt gleich im Raster, bei 3 × 3
    await expect(picker.getByRole('button', { name: '3 Spalten × 3 Zeilen' })).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(picker.getByRole('button', { name: '4 Spalten × 5 Zeilen' })).toBeFocused();
    await picker.getByLabel('Mit Kopfzeile').uncheck();
    await picker.getByRole('button', { name: '4 Spalten × 5 Zeilen' }).focus();
    await page.keyboard.press('Enter');
    await expect(picker).toHaveCount(0);
    await expect(rows(page)).toHaveCount(5);
    await expect(firstRowCells(page)).toHaveCount(4);
    await expect(page.locator('.editor-page .tiptap table th')).toHaveCount(0);
  });

  test('„+“ am Rand fügt Zeilen und Spalten dort ein, wo man sie braucht', async ({ page, seed }) => {
    await openNewPage(page, seed.spaceKey);
    await page.keyboard.type('/tabelle');
    await page.keyboard.press('Enter');
    await expect(rows(page)).toHaveCount(3);
    await expect(firstRowCells(page)).toHaveCount(3);

    // In die Mitte schreiben, damit man die Zelle wiedererkennt
    await cells(page).nth(4).click();
    await cursorInCell(page, 4);
    await page.keyboard.type('Mitte');

    // Maus über die letzte Zelle: Knöpfe für Spalte rechts und Zeile darunter, genau an der Zellkante
    const last = cells(page).last();
    await last.hover();
    const addRow = page.getByRole('button', { name: 'Zeile unterhalb' });
    const addCol = page.getByRole('button', { name: 'Spalte rechts' });
    await expect(addRow).toBeVisible();
    await expect(addCol).toBeVisible();
    const cellBox = (await last.boundingBox())!;
    const tableBox = (await page.locator('.editor-page .tiptap table').boundingBox())!;
    const colBox = (await addCol.boundingBox())!;
    const rowBox = (await addRow.boundingBox())!;
    expect(Math.abs(colBox.x + colBox.width / 2 - (cellBox.x + cellBox.width)), 'Spaltenknopf sitzt auf der rechten Zellkante').toBeLessThan(3);
    expect(colBox.y + colBox.height / 2, 'Spaltenknopf schwebt über der Tabelle').toBeLessThan(tableBox.y);
    expect(colBox.y + colBox.height / 2, 'Spaltenknopf bleibt nah an der Tabelle').toBeGreaterThan(tableBox.y - 30);
    expect(rowBox.x + rowBox.width / 2, 'Zeilenknopf steht links neben der Tabelle').toBeLessThan(tableBox.x);
    expect(rowBox.x + rowBox.width / 2, 'Zeilenknopf bleibt nah an der Tabelle').toBeGreaterThan(tableBox.x - 30);
    expect(Math.abs(rowBox.y + rowBox.height / 2 - (cellBox.y + cellBox.height)), 'Zeilenknopf sitzt auf der unteren Zellkante').toBeLessThan(3);

    await addRow.click();
    await expect(rows(page)).toHaveCount(4);
    await last.hover();
    await page.getByRole('button', { name: 'Spalte rechts' }).click();
    await expect(firstRowCells(page)).toHaveCount(4);
    // Die Zelle mit „Mitte“ ist unverändert geblieben
    await expect(cells(page).filter({ hasText: 'Mitte' })).toHaveCount(1);

    // Erste Zelle: auch oberhalb und links lässt sich einfügen
    await cells(page).first().hover();
    await page.getByRole('button', { name: 'Zeile oberhalb' }).click();
    await expect(rows(page)).toHaveCount(5);
    await cells(page).first().hover();
    await page.getByRole('button', { name: 'Spalte links' }).click();
    await expect(firstRowCells(page)).toHaveCount(5);

    // Der Knopf bleibt erreichbar, wenn die Maus von der Zelle auf ihn wandert
    await cells(page).nth(7).hover();
    const handle = page.getByRole('button', { name: 'Zeile unterhalb' });
    await handle.hover();
    await expect(handle).toBeVisible();
    await expectAccessible(page, '.table-handles');
  });

  test('Die Knöpfe folgen dem Cursor, auch ohne Maus; außerhalb der Tabelle gibt es keine', async ({ page, seed }) => {
    await openNewPage(page, seed.spaceKey);
    await page.keyboard.type('Text vor der Tabelle');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/tabelle');
    await page.keyboard.press('Enter');
    await expect(rows(page)).toHaveCount(3);
    // Maus weg vom Dokument: die Zelle mit dem Cursor trägt die Knöpfe weiter
    await page.mouse.move(2, 2);
    await expect(page.getByRole('button', { name: 'Zeile unterhalb' })).toBeVisible();
    await page.getByRole('button', { name: 'Zeile unterhalb' }).click();
    await expect(rows(page)).toHaveCount(4);

    // Cursor zurück in den Text: keine Knöpfe mehr
    await page.locator('.editor-page .tiptap p').first().click();
    await page.mouse.move(2, 2);
    await expect(page.locator('.table-handle')).toHaveCount(0);
  });

  test('Tab in der letzten Zelle legt eine Zeile an; das Menü der Werkzeugleiste bietet weiter alles', async ({ page, seed }) => {
    await openNewPage(page, seed.spaceKey);
    await page.keyboard.type('/tabelle');
    await page.keyboard.press('Enter');
    await cells(page).last().click();
    await cursorInCell(page, 8);
    await page.keyboard.press('Tab');
    await expect(rows(page)).toHaveCount(4);

    await page.getByRole('toolbar').getByRole('button', { name: 'Tabelle bearbeiten' }).click();
    await expect(page.getByRole('menuitem', { name: 'Zeile oberhalb' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Spalte rechts' }).click();
    await expect(firstRowCells(page)).toHaveCount(4);
  });
});

test.describe('Rundgang beim ersten neuen Dokument', () => {
  /** Neues Konto mit Bearbeitungsrecht in einem eigenen Bereich – ohne gesehenen Editor-Rundgang. */
  async function freshUser(browser: Browser, baseURL: string) {
    const admin = await browser.newContext({ storageState: AUTH.admin, baseURL });
    const post = async (url: string, data: unknown) => {
      const res = await admin.request.post(url, { headers: HEADERS, data });
      expect(res.ok(), await res.text()).toBeTruthy();
      return res.json();
    };
    const username = unique('rg').replace(/\s+/g, '').toLowerCase();
    const password = 'E2E-Rundgang-geheim-1';
    const user = (await post('/api/v1/admin/users', { username, displayName: `Rita ${username}`, email: `${username}@example.com`, password })) as { id: number };
    const key = `T${Date.now().toString(36).toUpperCase().slice(-6)}`;
    await post('/api/v1/spaces', { key, name: `Rundgang ${key}`, description: '', icon: '🧭', preset: 'readonly' });
    const grants = (await (await admin.request.get(`/api/v1/spaces/${key}/permissions`)).json()) as { subjectType: string; subjectId: number; role: string }[];
    const put = await admin.request.put(`/api/v1/spaces/${key}/permissions`, { headers: HEADERS, data: { grants: [...grants, { subjectType: 'user', subjectId: user.id, role: 'editor' }] } });
    expect(put.ok(), await put.text()).toBeTruthy();
    await admin.close();

    const own = await request.newContext({ baseURL, extraHTTPHeaders: HEADERS });
    expect((await own.post('/api/v1/auth/login', { data: { login: username, password } })).ok()).toBeTruthy();
    // Den Rundgang der Oberfläche gibt es hier nicht zu sehen – der im Editor soll sich zeigen
    expect((await own.patch('/api/v1/me/preferences', { data: { onboarding: { tourDone: true } } })).ok()).toBeTruthy();
    return { key, own, state: await own.storageState() };
  }

  const onboardingOf = async (own: Awaited<ReturnType<typeof freshUser>>['own']) =>
    ((await (await own.get('/api/v1/me/preferences')).json()) as { onboarding: { editorTourDone?: boolean; done?: string[] } }).onboarding;

  test('Vier Schritte, dann ist Schluss – und „Editor ausprobieren“ gilt als erledigt', async ({ browser, baseURL }) => {
    const { key, own, state } = await freshUser(browser, baseURL!);
    const context = await browser.newContext({ storageState: state, baseURL });
    const page = await context.newPage();
    await page.goto(`/s/${key}/new`);
    await ready(page);
    await page.locator('main').getByRole('button', { name: 'Erstellen', exact: true }).click();

    const tour = page.getByRole('dialog', { name: 'Rundgang' });
    await expect(tour).toBeVisible();
    await expect(tour).toContainText('Schritt 1 von 4');
    await expect(tour).toContainText('Titel');
    await expect(page.locator('.tour-spot')).toBeVisible();
    await expectAccessible(page, '.tour-pop');
    await tour.getByRole('button', { name: 'Weiter' }).click();
    await expect(tour).toContainText('Schritt 2 von 4');
    await expect(tour).toContainText('„/“');
    // Pfeil links geht zurück, Pfeil rechts weiter
    await page.keyboard.press('ArrowLeft');
    await expect(tour).toContainText('Schritt 1 von 4');
    await page.keyboard.press('ArrowRight');
    await expect(tour).toContainText('Schritt 2 von 4');
    await tour.getByRole('button', { name: 'Weiter' }).click();
    await expect(tour).toContainText('Tabellen-Symbol');
    await tour.getByRole('button', { name: 'Weiter' }).click();
    await expect(tour).toContainText('Veröffentlichen');
    await tour.getByRole('button', { name: 'Fertig' }).click();
    await expect(tour).toHaveCount(0);

    await expect.poll(async () => (await onboardingOf(own)).editorTourDone).toBe(true);
    expect((await onboardingOf(own)).done).toContain('editor');

    // Beim nächsten neuen Dokument bleibt es still
    await page.goto(`/s/${key}/new`);
    await page.locator('main').getByRole('button', { name: 'Erstellen', exact: true }).click();
    await expect(page.getByPlaceholder('Seitentitel')).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(page.getByRole('dialog', { name: 'Rundgang' })).toHaveCount(0);
    await context.close();
    await own.dispose();
  });

  test('Mit Esc überspringen: kommt nicht wieder, zählt aber nicht als ausprobiert', async ({ browser, baseURL }) => {
    const { key, own, state } = await freshUser(browser, baseURL!);
    const context = await browser.newContext({ storageState: state, baseURL });
    const page = await context.newPage();
    await page.goto(`/s/${key}/new`);
    await ready(page);
    await page.locator('main').getByRole('button', { name: 'Erstellen', exact: true }).click();
    const tour = page.getByRole('dialog', { name: 'Rundgang' });
    await expect(tour).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(tour).toHaveCount(0);
    // Man kann gleich weiterschreiben
    await page.getByPlaceholder('Seitentitel').fill('Erste Seite');
    await expect(page.getByPlaceholder('Seitentitel')).toHaveValue('Erste Seite');

    await expect.poll(async () => (await onboardingOf(own)).editorTourDone).toBe(true);
    expect((await onboardingOf(own)).done ?? []).not.toContain('editor');
    await context.close();
    await own.dispose();
  });
});
