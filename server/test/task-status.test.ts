import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Db } from '../src/db/database.ts';
import { MIGRATIONS, migrate } from '../src/db/migrate.ts';
import { Client, createTestApp } from './helpers.ts';

/** Der Status einer Aufgabe ergibt sich aus ihrer Spalte: erste = offen, letzte = erledigt, dazwischen = in Arbeit. */
test('Status folgt der Spalte', async (t) => {
  const ctx = await createTestApp();
  const admin = new Client(ctx.app);
  const ok = (res: { status: number; body: any; raw: string }) => {
    assert.equal(res.status, 200, res.raw);
    return res.body;
  };
  try {
    ok(await admin.post('/api/v1/setup', { siteName: 'Test', username: 'admin', displayName: 'Ada', password: 'geheim-geheim', sampleContent: false }));
    ok(await admin.post('/api/v1/spaces', { key: 'PLAN', name: 'Plan', preset: 'open' }));
    const board = async (name: string, buckets?: { id: string; name: string }[]) => ok(await admin.post('/api/v1/spaces/PLAN/boards', { name, ...(buckets ? { buckets } : {}) })).id as number;
    const add = async (boardId: number, title: string, body: Record<string, unknown> = {}) => ok(await admin.post(`/api/v1/boards/${boardId}/tasks`, { title, ...body }));
    const patch = async (id: number, body: Record<string, unknown>) => ok(await admin.patch(`/api/v1/tasks/${id}`, body));
    const move = async (id: number, bucket: string, index = 0) => ok(await admin.post(`/api/v1/tasks/${id}/move`, { bucket, index }));
    const state = (x: { bucket: string; status: string }) => `${x.bucket}/${x.status}`;
    const all = async (boardId: number) => Object.fromEntries((ok(await admin.get(`/api/v1/boards/${boardId}`)).tasks as { title: string; bucket: string; status: string }[]).map((x) => [x.title, state(x)]));

    const standard = await board('Standard');

    await t.test('Anlegen, verschieben und ändern', async () => {
      const task = await add(standard, 'A');
      assert.equal(state(task), 'todo/open');
      assert.equal(state(await move(task.id, 'doing')), 'doing/doing');
      assert.equal(state(await move(task.id, 'review')), 'review/doing');
      assert.equal(state(await patch(task.id, { bucket: 'todo' })), 'todo/open');
      assert.equal(state(await patch(task.id, { title: 'A', notes: 'nur Text' })), 'todo/open');
      assert.equal(state(await add(standard, 'B', { bucket: 'review' })), 'review/doing');
    });

    await t.test('Wird nur der Status gesetzt, wandert die Karte mit', async () => {
      const task = await add(standard, 'C', { status: 'doing' });
      assert.equal(state(task), 'doing/doing');
      assert.equal(state(await patch(task.id, { status: 'done' })), 'done/done');
      assert.equal(state(await patch(task.id, { status: 'doing' })), 'doing/doing');
      assert.equal(state(await patch(task.id, { status: 'open' })), 'todo/open');
      // Nennt die Anfrage eine Spalte, gilt die Spalte – außer „erledigt“ wird gerade erst gesetzt
      assert.equal(state(await patch(task.id, { bucket: 'review', status: 'open' })), 'review/doing');
      assert.equal(state(await patch(task.id, { bucket: 'todo', status: 'done' })), 'done/done');
    });

    await t.test('Plan mit zwei Spalten: kein „in Arbeit“ ohne mittlere Spalte', async () => {
      const two = await board('Zwei', [{ id: 'a', name: 'Offen' }, { id: 'z', name: 'Fertig' }]);
      const task = await add(two, 'D', { status: 'doing' });
      assert.equal(state(task), 'a/open');
      assert.equal(state(await patch(task.id, { status: 'done' })), 'z/done');
    });

    await t.test('Plan mit einer Spalte: Status bleibt eigenständig, Umsortieren erledigt nichts', async () => {
      const one = await board('Eine', [{ id: 'x', name: 'Alles' }]);
      const first = await add(one, 'E');
      await add(one, 'F');
      assert.equal(state(await move(first.id, 'x', 5)), 'x/open');
      assert.equal(state(await patch(first.id, { status: 'doing' })), 'x/doing');
      assert.equal(state(await patch(first.id, { status: 'done' })), 'x/done');
    });

    await t.test('Geänderte Spalten: Erledigtes bleibt erledigt, Offenes folgt der Spalte', async () => {
      const changing = await board('Umbau');
      await add(changing, 'offen');
      await add(changing, 'dabei', { bucket: 'doing' });
      await add(changing, 'fertig', { bucket: 'done' });
      const columns = (...ids: string[]) => admin.patch(`/api/v1/boards/${changing}`, { buckets: ids.map((id) => ({ id, name: id })) });
      ok(await columns('ideen', 'todo', 'doing', 'done', 'archiv'));
      assert.deepEqual(await all(changing), { offen: 'todo/doing', dabei: 'doing/doing', fertig: 'archiv/done' });
      // Entfernte Spalten: Karten in die erste, Erledigtes in die neue letzte
      ok(await columns('todo', 'review'));
      assert.deepEqual(await all(changing), { offen: 'todo/open', dabei: 'todo/open', fertig: 'review/done' });
    });
  } finally {
    await ctx.close();
  }
});

test('Update: vorhandene Aufgaben werden an ihre Spalte angeglichen', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'knowstead-status-'));
  const db = new Db(path.join(dir, 'knowstead.db'));
  try {
    const NOW = '2026-01-01T08:00:00.000Z';
    migrate(db, () => {}, MIGRATIONS.filter((m) => m.version < 26));
    db.run("INSERT INTO spaces (id, key, name, created_at, updated_at) VALUES (1, 'IT', 'IT', ?, ?)", NOW, NOW);
    const columns = JSON.stringify([{ id: 'todo' }, { id: 'doing' }, { id: 'done' }]);
    for (const [id, buckets] of [[1, columns], [2, JSON.stringify([{ id: 'x' }])], [3, 'kaputt']] as const) {
      db.run("INSERT INTO task_boards (id, space_id, name, buckets, created_at, updated_at) VALUES (?, 1, 'Plan', ?, ?, ?)", id, buckets, NOW, NOW);
    }
    const insert = (board: number, title: string, bucket: string, status: string) =>
      db.run('INSERT INTO tasks (board_id, bucket, title, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', board, bucket, title, status, NOW, NOW);
    insert(1, 'a', 'todo', 'doing');
    insert(1, 'b', 'doing', 'open');
    insert(1, 'c', 'doing', 'done');
    insert(1, 'd', 'done', 'done');
    insert(1, 'e', 'done', 'open');
    insert(2, 'f', 'x', 'done');
    insert(3, 'g', 'y', 'open');

    migrate(db);

    const rows = db.all<{ title: string; bucket: string; status: string }>('SELECT title, bucket, status FROM tasks ORDER BY title');
    assert.deepEqual(Object.fromEntries(rows.map((r) => [r.title, `${r.bucket}/${r.status}`])), {
      a: 'todo/open',
      b: 'doing/doing',
      c: 'done/done',
      d: 'done/done',
      e: 'done/doing',
      f: 'x/done',
      g: 'y/open',
    });
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
