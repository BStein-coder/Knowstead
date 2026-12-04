/**
 * Datumsgrenzen im Aufgabenplaner: Serien am Monatsende und „heute“ kurz nach Mitternacht.
 * Jede Testdatei läuft in einem eigenen Prozess – die gestellte Zeitzone wirkt nur hier.
 */
process.env.TZ = 'Europe/Berlin';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client, createTestApp } from './helpers.ts';
import { advance, seriesDay } from '../src/modules/tasks/service.ts';
import { localDay } from '../src/core/day.ts';

interface Task {
  id: number;
  title: string;
  status: string;
  dueDate: string;
  startDate: string | null;
  overdue: boolean;
  recurrence: { freq: string; interval: number } | null;
}

async function setup() {
  const ctx = await createTestApp();
  const admin = new Client(ctx.app);
  assert.equal((await admin.post('/api/v1/setup', { siteName: 'Test', username: 'admin', displayName: 'Ada', password: 'geheim-geheim', sampleContent: true })).status, 200);
  const adminId = (await admin.get('/api/v1/auth/me')).body.user.id as number;
  const boardId = (await admin.post('/api/v1/spaces/TEAM/boards', { name: 'Betrieb' })).body.id as number;
  const create = async (body: Record<string, unknown>) => {
    const res = await admin.post(`/api/v1/boards/${boardId}/tasks`, body);
    assert.equal(res.status, 200, res.raw);
    return res.body as Task;
  };
  const patch = async (id: number, body: Record<string, unknown>) => {
    const res = await admin.patch(`/api/v1/tasks/${id}`, body);
    assert.equal(res.status, 200, res.raw);
    return res.body as Task;
  };
  const open = async (title: string) => {
    const tasks = (await admin.get(`/api/v1/boards/${boardId}`)).body.tasks as Task[];
    const found = tasks.filter((x) => x.title === title && x.status !== 'done');
    assert.equal(found.length, 1, `genau eine offene Aufgabe „${title}“`);
    return found[0];
  };
  /** Erledigt die offene Aufgabe der Serie und liefert die neue. */
  const next = async (title: string) => {
    await patch((await open(title)).id, { status: 'done' });
    return open(title);
  };
  return { ctx, admin, adminId, boardId, create, patch, open, next };
}

test('Wunschtag einer Serie: gemerkt, solange der Termin zu ihm passt', () => {
  assert.equal(seriesDay('2031-01-31'), 31);
  assert.equal(seriesDay('2031-02-28', 31), 31, 'gekürzter 31.');
  assert.equal(seriesDay('2031-04-30', 31), 31);
  assert.equal(seriesDay('2031-02-28'), 28, 'ohne Gedächtnis zählt der Termin');
  assert.equal(seriesDay('2031-02-28', 28), 28);
  assert.equal(seriesDay('2031-04-15', 31), 15, 'verschobener Termin gilt ab jetzt');
  assert.equal(seriesDay('2031-04-15', 99), 15, 'unsinniger Wert');
  assert.equal(advance('2031-02-28', { freq: 'monthly', interval: 1 }, 31), '2031-03-31');
  assert.equal(advance('2031-02-28', { freq: 'monthly', interval: 1 }), '2031-03-28');
});

test('Planer: Monats- und Jahresserien kehren nach kurzen Monaten zum Wunschtag zurück', async (t) => {
  const { ctx, create, patch, next, open } = await setup();
  const monthly = { freq: 'monthly', interval: 1 };
  try {
    await t.test('ab dem 31.: Februar und April sind kürzer, danach wieder der 31.', async () => {
      await create({ title: 'Monatsabschluss', dueDate: '2031-01-31', startDate: '2031-01-29', recurrence: monthly });
      const february = await next('Monatsabschluss');
      assert.equal(february.dueDate, '2031-02-28');
      assert.deepEqual(february.recurrence, monthly, 'der gemerkte Tag erscheint nicht in der Schnittstelle');
      // Der Aufgabendialog schickt beim Speichern die Regel mit – ohne den gemerkten Tag
      await patch(february.id, { notes: 'Belege prüfen', recurrence: monthly });
      const march = await next('Monatsabschluss');
      assert.equal(march.dueDate, '2031-03-31');
      assert.equal(march.startDate, '2031-03-29', 'der Beginn behält seinen Abstand');
      assert.equal((await next('Monatsabschluss')).dueDate, '2031-04-30');
      assert.equal((await next('Monatsabschluss')).dueDate, '2031-05-31');
    });

    await t.test('wer den Termin verlegt, bestimmt den neuen Tag', async () => {
      await patch((await open('Monatsabschluss')).id, { dueDate: '2031-06-15', startDate: null, recurrence: monthly });
      assert.equal((await next('Monatsabschluss')).dueDate, '2031-07-15');
      assert.equal((await next('Monatsabschluss')).dueDate, '2031-08-15');
    });

    await t.test('eine Serie am 28. bleibt am 28.', async () => {
      await create({ title: 'Lizenzen', dueDate: '2031-01-28', recurrence: monthly });
      assert.equal((await next('Lizenzen')).dueDate, '2031-02-28');
      assert.equal((await next('Lizenzen')).dueDate, '2031-03-28');
    });

    await t.test('jährlich ab dem 29.02.: im nächsten Schaltjahr wieder der 29.', async () => {
      await create({ title: 'Schalttag', dueDate: '2032-02-29', recurrence: { freq: 'yearly', interval: 1 } });
      const dates: string[] = [];
      for (let i = 0; i < 4; i++) dates.push((await next('Schalttag')).dueDate);
      assert.deepEqual(dates, ['2033-02-28', '2034-02-28', '2035-02-28', '2036-02-29']);
    });

    await t.test('übersprungene Termine verschieben den Tag nicht', async () => {
      await create({ title: 'Lange liegen geblieben', dueDate: '2021-01-31', recurrence: monthly });
      const due = (await next('Lange liegen geblieben')).dueDate;
      assert.ok(due >= localDay(), `liegt in der Zukunft: ${due}`);
      const [year, month, day] = due.split('-').map(Number);
      assert.equal(day, new Date(Date.UTC(year, month, 0)).getUTCDate(), `Monatsletzter: ${due}`);
    });
  } finally {
    await ctx.close();
  }
});

test('Planer: „überfällig“ richtet sich nach dem Tag am Ort des Servers, auch kurz nach Mitternacht', async (t) => {
  const { ctx, admin, adminId, boardId, create } = await setup();
  try {
    const today = localDay();
    const task = await create({ title: 'Heute fällig', assigneeId: adminId, dueDate: today });
    assert.equal(task.overdue, false);

    // Morgen um 00:30 Uhr in Berlin – in UTC ist dann noch „heute“
    const night = new Date();
    night.setDate(night.getDate() + 1);
    night.setHours(0, 30, 0, 0);
    assert.equal(night.toISOString().slice(0, 10), today, 'die Zeitzone des Tests wirkt');
    t.mock.timers.enable({ apis: ['Date'], now: night });

    const board = (await admin.get(`/api/v1/boards/${boardId}`)).body as { tasks: Task[]; board: { counts: { overdue: number } } };
    assert.equal(board.tasks.find((x) => x.id === task.id)!.overdue, true, 'im Plan überfällig');
    assert.ok(board.board.counts.overdue >= 1, 'im Zähler des Plans');
    const found = (await admin.get(`/api/v1/search?q=${encodeURIComponent('Heute fällig')}`)).body as { tasks: { id: number; overdue: boolean }[] };
    assert.equal(found.tasks.find((x) => x.id === task.id)!.overdue, true, 'in der Suche');
    assert.ok(ctx.s.tasks.runReminders(new Date(), { force: true }).overdue >= 1, 'und die Erinnerung sieht es genauso');
    t.mock.timers.reset();
  } finally {
    t.mock.timers.reset();
    await ctx.close();
  }
});
