import { test, expect, ready, expectNoErrorView } from './support/fixtures';
import { AUTH } from './support/data';

/** Smartphone-Ansicht: Navigation erreichbar, nichts ragt über den Bildschirmrand. */
test.use({ storageState: AUTH.editor });

async function expectNoHorizontalScroll(page: import('@playwright/test').Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'waagerechtes Scrollen').toBeLessThanOrEqual(1);
}

test('Seitenleiste über das Menü öffnen und eine Seite aufrufen', async ({ page, seed }) => {
  await page.goto(`/s/${seed.spaceKey}`);
  await ready(page);
  await expectNoHorizontalScroll(page);
  await page.getByRole('button', { name: 'Seitenleiste ein-/ausblenden' }).click();
  const sidebar = page.locator('.sidebar');
  await expect(sidebar.getByText('Makroseite')).toBeVisible();
  await sidebar.getByText('Makroseite').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Makroseite' })).toBeVisible();
  await expect(sidebar.getByText('Makroseite')).not.toBeInViewport();
});

for (const path of ['/', '/spaces', '/search?q=Makro', '/tasks', '/projects', '/workload', '/profile', '/admin/setup']) {
  test(`Ansicht ohne Überlauf: ${path}`, async ({ page }, testInfo) => {
    await page.goto(path);
    await ready(page);
    await expectNoErrorView(page);
    await expectNoHorizontalScroll(page);
    await testInfo.attach('smartphone.png', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  });
}

test('Seite, Editor und Aufgabenplan ohne Überlauf', async ({ page, seed }, testInfo) => {
  for (const path of [`/s/${seed.spaceKey}/p/${seed.richPageId}`, `/s/${seed.spaceKey}/edit/${seed.childPageId}`, `/s/${seed.spaceKey}/tasks`]) {
    await page.goto(path);
    await ready(page);
    await expectNoErrorView(page);
    await expectNoHorizontalScroll(page);
    await testInfo.attach(`smartphone-${path.split('/')[3]}.png`, { body: await page.screenshot({ fullPage: false }), contentType: 'image/png' });
  }
});

test('Benachrichtigungszähler hängt an der Ecke der Glocke und verdeckt sie nicht', async ({ page }) => {
  await page.goto('/');
  await ready(page);
  // Der Zähler hängt vom Stand der Testinstanz ab – für eine feste Messung steht immer „11“ darin
  await page.locator('.notif-button').evaluate((el) => {
    if (!el.querySelector('.notif-dot')) el.insertAdjacentHTML('beforeend', '<span class="notif-dot"></span>');
    const dot = el.querySelector('.notif-dot') as HTMLElement;
    dot.textContent = '11';
    // Das Aufpoppen skaliert den Zähler – gemessen wird der Endzustand
    dot.style.animation = 'none';
  });
  const icon = await page.locator('.notif-button .icon-btn svg').boundingBox();
  const dot = await page.locator('.notif-button .notif-dot').boundingBox();
  expect(icon && dot, 'Glocke und Zähler sichtbar').toBeTruthy();
  const w = Math.max(0, Math.min(icon!.x + icon!.width, dot!.x + dot!.width) - Math.max(icon!.x, dot!.x));
  const h = Math.max(0, Math.min(icon!.y + icon!.height, dot!.y + dot!.height) - Math.max(icon!.y, dot!.y));
  expect((w * h) / (icon!.width * icon!.height), 'Anteil des Glockensymbols, den der Zähler verdeckt').toBeLessThan(0.25); // vorher: mehr als die Hälfte
});

test('Symbol-Schaltflächen haben bei Fingerbedienung eine tippbare Fläche von mindestens 44 px', async ({ page }) => {
  await page.goto('/');
  await ready(page);
  expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), 'grober Zeiger').toBe(true);
  const sizes = await page.locator('.topbar .icon-btn').evaluateAll((els) =>
    els.map((el) => {
      const s = getComputedStyle(el, '::after');
      return { label: el.getAttribute('aria-label'), w: parseFloat(s.width), h: parseFloat(s.height) };
    }),
  );
  expect(sizes.length).toBeGreaterThan(0);
  for (const s of sizes) {
    expect(s.w, `Breite der Tippfläche: ${s.label}`).toBeGreaterThanOrEqual(44);
    expect(s.h, `Höhe der Tippfläche: ${s.label}`).toBeGreaterThanOrEqual(44);
  }
});

test('Erste Schritte: Der Knopf zum Abhaken nennt die Aufgabe und heißt nicht „Fertig“', async ({ page }) => {
  await page.goto('/');
  await ready(page);
  const card = page.locator('.onboarding-card');
  await expect(card).toBeVisible();
  await expect(card.getByRole('button', { name: 'Fertig', exact: true })).toHaveCount(0);
  const first = card.getByRole('button', { name: /^Abhaken: / }).first();
  await expect(first).toHaveText('Abhaken');
});

test('Glocke nennt die Zahl ungelesener Meldungen in ihrer Beschriftung', async ({ page }) => {
  await page.goto('/');
  await ready(page);
  const me = (await (await page.request.get('/api/v1/auth/me')).json()) as { unreadNotifications?: number };
  const unread = me.unreadNotifications ?? 0;
  const bell = page.locator('.topbar .notif-button .icon-btn');
  if (unread > 0) {
    await expect(bell).toHaveAccessibleName(`Benachrichtigungen, ${unread} ungelesen`);
    await expect(page.locator('.notif-dot')).toHaveAttribute('aria-hidden', 'true');
  } else {
    await expect(bell).toHaveAccessibleName('Benachrichtigungen');
  }
});
