import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client, createTestApp } from './helpers.ts';
import { spreadTask, mondayOf, nextWorkday, workdaysLeft } from '../src/modules/tasks/workload.ts';
import { localDay } from '../src/core/day.ts';
import { shiftDay } from '../src/modules/tasks/service.ts';

const PASSWORD = 'geheim-geheim';

async function setup() {
  const ctx = await createTestApp();
  const admin = new Client(ctx.app);
  await admin.post('/api/v1/setup', { siteName: 'Test', username: 'admin', displayName: 'Ada', password: PASSWORD, sampleContent: false });
  const ids: Record<string, number> = { admin: (await admin.get('/api/v1/auth/me')).body.user.id };
  const clients: Record<string, Client> = { admin };
  for (const name of ['lea', 'max', 'vic', 'out']) {
    const res = await admin.post('/api/v1/admin/users', { username: name, displayName: name[0].toUpperCase() + name.slice(1), password: PASSWORD, email: `${name}@example.com` });
    assert.equal(res.status, 200, res.raw);
    ids[name] = res.body.id;
    clients[name] = new Client(ctx.app);
    assert.equal((await clients[name].post('/api/v1/auth/login', { login: name, password: PASSWORD })).status, 200);
  }
  // PROJ: lea und max bearbeiten, vic liest nur, out sieht nichts
  assert.equal((await admin.post('/api/v1/spaces', { key: 'PROJ', name: 'Projekte', preset: 'private' })).status, 200);
  const grants = (await admin.get('/api/v1/spaces/PROJ/permissions')).body;
  const set = await admin.put('/api/v1/spaces/PROJ/permissions', {
    grants: [
      ...grants,
      { subjectType: 'user', subjectId: ids.lea, role: 'editor' },
      { subjectType: 'user', subjectId: ids.max, role: 'editor' },
      { subjectType: 'user', subjectId: ids.vic, role: 'viewer' },
    ],
  });
  assert.equal(set.status, 200, set.raw);
  return { ctx, ids, clients };
}

const ok = <T extends { status: number; raw: string; body: any }>(res: T) => {
  assert.equal(res.status, 200, res.raw);
  return res.body;
};

test('Projektplanung: Felder, Teams, Standorte und Mitwirkende', async (t) => {
  const { ctx, ids, clients } = await setup();
  const { admin, lea, vic } = clients;
  try {
    const team = ok(await admin.post('/api/v1/admin/groups', { name: 'Netzwerk' }));
    assert.equal(team.isTeam, true, 'eigene Gruppen sind Teams');
    ok(await admin.put(`/api/v1/admin/groups/${team.id}/members`, { userIds: [ids.max] }));
    const noTeam = ok(await admin.post('/api/v1/admin/groups', { name: 'Verteiler', isTeam: false }));
    const berlin = ok(await admin.post('/api/v1/planner/locations', { name: 'Berlin' }));
    const hamburg = ok(await admin.post('/api/v1/planner/locations', { name: ' Hamburg ' }));

    await t.test('Standorte pflegt nur, wer die Planung verwalten darf', async () => {
      assert.equal((await lea.post('/api/v1/planner/locations', { name: 'Köln' })).status, 403);
      assert.equal((await lea.del(`/api/v1/planner/locations/${berlin.id}`)).status, 403);
      assert.equal((await admin.post('/api/v1/planner/locations', { name: 'berlin' })).status, 409, 'Namen ohne Rücksicht auf Groß-/Kleinschreibung');
      const options = ok(await lea.get('/api/v1/planner/options'));
      assert.deepEqual(options.locations.map((l: any) => l.name), ['Berlin', 'Hamburg']);
      assert.deepEqual(options.teams.map((x: any) => x.name), ['Netzwerk']);
      assert.equal(options.defaultWeeklyHours, 40);
    });

    const board = ok(
      await lea.post('/api/v1/spaces/PROJ/boards', { name: 'Rollout', leadIds: [ids.lea], targetDate: '2099-06-30', priority: 'high', risk: 'medium', riskNote: 'Lieferzeiten', teamId: team.id, locationIds: [berlin.id] }),
    );

    await t.test('Projektangaben am Plan', async () => {
      assert.equal(board.priority, 'high');
      assert.equal(board.risk, 'medium');
      assert.equal(board.targetDate, '2099-06-30');
      assert.equal(board.team.name, 'Netzwerk');
      assert.deepEqual(board.locations.map((l: any) => l.name), ['Berlin']);
      assert.deepEqual(board.leads.map((u: any) => u.displayName), ['Lea']);
      assert.equal(board.myRole, 'lead');
      assert.equal(board.status, '');
      const patched = ok(await lea.patch(`/api/v1/boards/${board.id}`, { status: 'paused', locationIds: [berlin.id, hamburg.id], targetDate: null }));
      assert.equal(patched.status, 'paused');
      assert.equal(patched.targetDate, null);
      assert.equal(patched.locations.length, 2);
      assert.equal(patched.priority, 'high', 'nicht Genanntes bleibt');
      assert.equal((await lea.patch(`/api/v1/boards/${board.id}`, { teamId: noTeam.id })).status, 400);
      assert.equal((await lea.patch(`/api/v1/boards/${board.id}`, { targetDate: '2026-02-30' })).status, 400);
      assert.equal((await vic.patch(`/api/v1/boards/${board.id}`, { status: 'done' })).status, 403);
      ok(await lea.patch(`/api/v1/boards/${board.id}`, { status: '' }));
    });

    let task: any;
    await t.test('Aufgabe mit Team, Standorten, Risiko, Mitwirkenden und Aufwand', async () => {
      task = ok(
        await lea.post(`/api/v1/boards/${board.id}/tasks`, {
          title: 'Switches tauschen', assigneeId: ids.lea, memberIds: [ids.lea, ids.max, ids.max], teamId: team.id, locationIds: [hamburg.id], risk: 'high', riskNote: 'Wartungsfenster', effortHours: 12.5,
        }),
      );
      assert.deepEqual(task.members.map((u: any) => u.displayName), ['Max'], 'die Verantwortliche steht nicht zusätzlich bei den Mitwirkenden, doppelte zählen einmal');
      assert.equal(task.team.name, 'Netzwerk');
      assert.deepEqual(task.locations.map((l: any) => l.name), ['Hamburg']);
      assert.equal(task.risk, 'high');
      assert.equal(task.effortHours, 12.5);
      assert.deepEqual(task.can, { edit: true, progress: true, comment: true });
      assert.equal((await lea.post(`/api/v1/boards/${board.id}/tasks`, { title: 'x', memberIds: [ids.out] })).status, 400, 'ohne Zugriff nicht mitwirkend');
      assert.equal((await lea.post(`/api/v1/boards/${board.id}/tasks`, { title: 'x', locationIds: [999] })).status, 400);
      assert.equal((await lea.post(`/api/v1/boards/${board.id}/tasks`, { title: 'x', effortHours: -1 })).status, 400);
      assert.equal(ok(await lea.get(`/api/v1/boards/${board.id}`)).tasks.length, 1, 'abgelehnte Aufgaben entstehen nicht halb');
    });

    await t.test('Mitwirkende finden die Aufgabe unter „Meine Aufgaben“ und werden benachrichtigt', async () => {
      const mine = ok(await clients.max.get('/api/v1/tasks?assignee=me&status=open-all'));
      assert.deepEqual(mine.items.map((x: any) => x.title), ['Switches tauschen']);
      assert.equal(ok(await clients.max.get('/api/v1/auth/me')).openTasks, 1);
      const notes = ok(await clients.max.get('/api/v1/me/notifications'));
      assert.ok(notes.items.some((n: any) => n.title.includes('Du wirkst an einer Aufgabe mit')), JSON.stringify(notes.items.map((n: any) => n.title)));
    });

    await t.test('Filter nach Team, Standort, Risiko und offenen Team-Aufgaben', async () => {
      ok(await lea.post(`/api/v1/boards/${board.id}/tasks`, { title: 'Verkabelung', teamId: team.id }));
      // Ohne Angabe gilt das Team des Plans (Schnellerfassung), ausdrücklich „kein Team“ bleibt leer
      const quick = ok(await lea.post(`/api/v1/boards/${board.id}/tasks`, { title: 'Schnell erfasst' }));
      assert.equal(quick.team.name, 'Netzwerk');
      const none = ok(await lea.post(`/api/v1/boards/${board.id}/tasks`, { title: 'Ohne Team', teamId: null }));
      assert.equal(none.team, null);
      ok(await lea.del(`/api/v1/tasks/${quick.id}`));
      ok(await lea.del(`/api/v1/tasks/${none.id}`));
      assert.equal(ok(await lea.get(`/api/v1/tasks?team=${team.id}`)).items.length, 2);
      assert.equal(ok(await lea.get(`/api/v1/tasks?location=${hamburg.id}`)).items.length, 1);
      assert.equal(ok(await lea.get('/api/v1/tasks?risk=high')).items.length, 1);
      assert.deepEqual(ok(await clients.max.get('/api/v1/tasks?teamOpen=true')).items.map((x: any) => x.title), ['Verkabelung']);
      assert.deepEqual(ok(await lea.get('/api/v1/tasks?teamOpen=true')).items, []);
    });

    await t.test('Export enthält die neuen Spalten', async () => {
      const csv = (await lea.get(`/api/v1/boards/${board.id}/export.csv`)).raw;
      assert.match(csv.split('\r\n')[0], /Mitwirkende;Team;Standorte;Risiko;Aufwand/);
      assert.match(csv, /Max;Netzwerk;Hamburg;Hoch;12\.5/);
    });

    await t.test('Wiederholung nimmt die Angaben mit', async () => {
      const series = ok(await lea.post(`/api/v1/boards/${board.id}/tasks`, { title: 'Wartung', dueDate: '2099-01-05', recurrence: { freq: 'weekly', interval: 1 }, memberIds: [ids.max], teamId: team.id, locationIds: [berlin.id], risk: 'low', effortHours: 3 }));
      ok(await lea.patch(`/api/v1/tasks/${series.id}`, { status: 'done' }));
      const next = ok(await lea.get(`/api/v1/boards/${board.id}`)).tasks.find((x: any) => x.title === 'Wartung' && x.status !== 'done');
      assert.deepEqual([next.members[0]?.displayName, next.team?.name, next.locations[0]?.name, next.risk, next.effortHours], ['Max', 'Netzwerk', 'Berlin', 'low', 3]);
    });

    await t.test('Löschen von Team, Standort und Person räumt auf', async () => {
      ok(await admin.del(`/api/v1/planner/locations/${hamburg.id}`));
      ok(await admin.del(`/api/v1/admin/groups/${team.id}`));
      const fresh = ok(await lea.get(`/api/v1/boards/${board.id}`));
      const t1 = fresh.tasks.find((x: any) => x.id === task.id);
      assert.equal(t1.team, null);
      assert.deepEqual(t1.locations, []);
      assert.equal(fresh.board.team, null);
      ok(await admin.del(`/api/v1/admin/users/${ids.max}`));
      assert.deepEqual(ok(await lea.get(`/api/v1/boards/${board.id}`)).tasks.find((x: any) => x.id === task.id).members, []);
    });
  } finally {
    await ctx.close();
  }
});

test('Projektrollen: wer in welchem Modus was darf', async (t) => {
  const { ctx, ids, clients } = await setup();
  const { admin, lea, max, vic, out } = clients;
  try {
    const board = ok(await lea.post('/api/v1/spaces/PROJ/boards', { name: 'Umzug', leadIds: [ids.lea] }));
    const own = ok(await lea.post(`/api/v1/boards/${board.id}/tasks`, { title: 'Kisten packen', assigneeId: ids.vic, checklist: [{ text: 'Büro', done: false }] }));
    const other = ok(await lea.post(`/api/v1/boards/${board.id}/tasks`, { title: 'LKW buchen' }));
    const roles = (client: Client, body: unknown) => client.put(`/api/v1/boards/${board.id}/roles`, body);

    await t.test('Ohne Projektrolle gilt der Bereich', async () => {
      ok(await max.patch(`/api/v1/tasks/${other.id}`, { title: 'LKW bestellen' }));
      assert.equal((await vic.patch(`/api/v1/tasks/${own.id}`, { status: 'doing' })).status, 403, 'Leserecht reicht auch für die eigene Aufgabe nicht');
      const seen = ok(await vic.get(`/api/v1/boards/${board.id}`));
      assert.equal(seen.board.canEdit, false);
      assert.deepEqual(seen.tasks[0].can, { edit: false, progress: false, comment: false });
    });

    await t.test('Rollen vergeben nur Projektleitung und Bereichsverwaltung', async () => {
      assert.equal((await roles(max, { items: [{ subjectType: 'user', subjectId: ids.max, role: 'lead' }] })).status, 403);
      assert.equal((await roles(max, { mode: 'roles' })).status, 403);
      assert.equal((await roles(vic, { items: [] })).status, 403);
      assert.equal((await out.get(`/api/v1/boards/${board.id}/roles`)).status, 403);
      assert.equal((await roles(lea, { items: [{ subjectType: 'user', subjectId: ids.out, role: 'member' }] })).status, 400, 'ohne Leserecht keine Rolle');
      assert.equal(ok(await vic.get(`/api/v1/boards/${board.id}/roles`)).items.length, 1, 'wer den Plan sieht, sieht auch die Verantwortlichen');
    });

    await t.test('„Nur eigene Aufgaben“: Stand und Haken, sonst nichts', async () => {
      ok(await roles(lea, { items: [{ subjectType: 'user', subjectId: ids.lea, role: 'lead' }, { subjectType: 'user', subjectId: ids.vic, role: 'contributor' }] }));
      const done = ok(await vic.patch(`/api/v1/tasks/${own.id}`, { status: 'doing', progress: 40, checklist: [{ text: 'Büro', done: true }] }));
      assert.equal(done.progress, 40);
      assert.deepEqual(done.can, { edit: false, progress: true, comment: true });
      ok(await vic.post(`/api/v1/tasks/${own.id}/move`, { bucket: 'review', index: 0 }));
      ok(await vic.post(`/api/v1/tasks/${own.id}/comments`, { body: '<p>fertig</p>' }));
      for (const patch of [{ title: 'anders' }, { dueDate: '2099-01-01' }, { assigneeId: ids.lea }, { checklist: [{ text: 'Keller', done: true }] }, { effortHours: 1 }, { memberIds: [] }, { status: 'done', priority: 'low' }]) {
        assert.equal((await vic.patch(`/api/v1/tasks/${own.id}`, patch)).status, 403, JSON.stringify(patch));
      }
      assert.equal((await vic.patch(`/api/v1/tasks/${other.id}`, { status: 'doing' })).status, 403, 'fremde Aufgabe');
      assert.equal((await vic.post(`/api/v1/tasks/${other.id}/move`, { bucket: 'doing', index: 0 })).status, 403);
      assert.equal((await vic.del(`/api/v1/tasks/${own.id}`)).status, 403);
      assert.equal((await vic.post(`/api/v1/boards/${board.id}/tasks`, { title: 'neu' })).status, 403);
      assert.equal((await vic.patch(`/api/v1/boards/${board.id}`, { name: 'x' })).status, 403);
      ok(await vic.post('/api/v1/tasks/bulk', { ids: [own.id], patch: { status: 'done' } }));
      assert.equal((await vic.post('/api/v1/tasks/bulk', { ids: [own.id, other.id], patch: { status: 'open' } })).status, 403);
      assert.equal(ok(await lea.get(`/api/v1/boards/${board.id}`)).tasks.find((x: any) => x.id === own.id).status, 'done', 'Sammeländerung ganz oder gar nicht');
    });

    await t.test('Modus „Projektrollen“: Bearbeiten im Bereich reicht nicht mehr', async () => {
      ok(await roles(lea, { mode: 'roles' }));
      assert.equal((await max.patch(`/api/v1/tasks/${other.id}`, { title: 'x' })).status, 403);
      assert.equal((await max.post(`/api/v1/boards/${board.id}/tasks`, { title: 'x' })).status, 403);
      assert.equal((await max.patch(`/api/v1/boards/${board.id}`, { name: 'x' })).status, 403);
      assert.equal((await max.del(`/api/v1/tasks/${other.id}`)).status, 403);
      ok(await max.post(`/api/v1/tasks/${other.id}/comments`, { body: '<p>Frage</p>' }));
      assert.equal(ok(await max.get(`/api/v1/boards/${board.id}`)).board.canEdit, false);
      ok(await lea.patch(`/api/v1/tasks/${other.id}`, { title: 'LKW' }));
      ok(await admin.patch(`/api/v1/tasks/${other.id}`, { title: 'LKW buchen' }));
    });

    await t.test('Rolle für ein Team, Mitarbeit auch bei reinem Leserecht', async () => {
      const team = ok(await admin.post('/api/v1/admin/groups', { name: 'Helfer' }));
      ok(await admin.put(`/api/v1/admin/groups/${team.id}/members`, { userIds: [ids.max, ids.vic] }));
      ok(await roles(lea, { items: [{ subjectType: 'user', subjectId: ids.lea, role: 'lead' }, { subjectType: 'group', subjectId: team.id, role: 'member' }] }));
      ok(await max.patch(`/api/v1/tasks/${other.id}`, { priority: 'high' }));
      const created = ok(await vic.post(`/api/v1/boards/${board.id}/tasks`, { title: 'Von Vic' }));
      ok(await vic.del(`/api/v1/tasks/${created.id}`));
      const trash = ok(await vic.get('/api/v1/spaces/PROJ/task-trash'));
      assert.deepEqual(trash.items.map((x: any) => x.title), ['Von Vic']);
      ok(await vic.post(`/api/v1/tasks/${created.id}/restore`));
      assert.equal((await vic.patch(`/api/v1/boards/${board.id}`, { name: 'x' })).status, 403, 'Mitarbeit verwaltet nicht');
      assert.equal((await vic.del(`/api/v1/boards/${board.id}`)).status, 403);
      // Gruppe gelöscht: Rolle weg
      ok(await admin.del(`/api/v1/admin/groups/${team.id}`));
      assert.equal((await vic.post(`/api/v1/boards/${board.id}/tasks`, { title: 'x' })).status, 403);
    });

    await t.test('Ohne Leserecht im Bereich nützt keine Rolle; archiviert ist alles zu', async () => {
      ok(await roles(lea, { items: [{ subjectType: 'user', subjectId: ids.lea, role: 'lead' }, { subjectType: 'user', subjectId: ids.vic, role: 'member' }] }));
      const grants = (await admin.get('/api/v1/spaces/PROJ/permissions')).body;
      ok(await admin.put('/api/v1/spaces/PROJ/permissions', { grants: grants.filter((g: any) => !(g.subjectType === 'user' && g.subjectId === ids.vic)) }));
      assert.equal((await vic.get(`/api/v1/boards/${board.id}`)).status, 403);
      assert.equal((await vic.patch(`/api/v1/tasks/${other.id}`, { title: 'x' })).status, 403);
      ok(await admin.post('/api/v1/spaces/PROJ/archive', { archived: true }));
      assert.equal((await lea.patch(`/api/v1/tasks/${other.id}`, { title: 'x' })).status, 403);
      assert.equal((await roles(lea, { items: [] })).status, 403);
    });

    await t.test('Gelöschte Person hinterlässt keine Rolle', async () => {
      ok(await admin.post('/api/v1/spaces/PROJ/archive', { archived: false }));
      ok(await admin.del(`/api/v1/admin/users/${ids.vic}`));
      assert.deepEqual(ok(await lea.get(`/api/v1/boards/${board.id}/roles`)).items.map((r: any) => r.label), ['Lea']);
    });
  } finally {
    await ctx.close();
  }
});

test('Auslastung: Verteilung auf Arbeitstage', () => {
  // Montag, 7. Dezember 2026
  const today = '2026-12-07';
  const weeks = [today, shiftDay(today, 7), shiftDay(today, 14)];
  const spread = (start: string | null, due: string | null, effort: number | null, progress = 0) => spreadTask({ start_date: start, due_date: due, effort_hours: effort, progress }, today, weeks);
  const hours = (s: ReturnType<typeof spread>) => weeks.map((_, i) => Math.round((s.weeks.get(i) ?? 0) * 100) / 100);

  assert.deepEqual(hours(spread(null, '2026-12-18', 20)), [10, 10, 0], 'von heute bis zur Fälligkeit, nur Arbeitstage');
  assert.deepEqual(hours(spread('2026-12-14', '2026-12-25', 20, 50)), [0, 5, 5], 'Restaufwand ab Beginn');
  assert.deepEqual(hours(spread('2026-11-01', '2026-12-01', 8)), [8, 0, 0], 'Überfälliges in der laufenden Woche');
  assert.deepEqual(hours(spread('2026-12-21', null, 10)), [0, 0, 10], 'nur Beginn: eine Arbeitswoche');
  assert.deepEqual(hours(spread(null, '2026-12-19', 5)), [2.5, 2.5, 0], 'der Samstag zählt nicht mit');
  assert.deepEqual(hours(spread('2026-12-12', '2026-12-13', 6)), [6, 0, 0], 'nur Wochenende: letzter Tag');
  assert.equal(spread(null, null, 6).scheduled, false);
  assert.equal(spread(null, '2026-12-08', null).hours, null);
  assert.equal(mondayOf('2026-12-13'), '2026-12-07');
  // Die laufende Woche hat nur noch die verbleibenden Arbeitstage
  assert.deepEqual(
    ['2026-12-07', '2026-12-10', '2026-12-11', '2026-12-12'].map((day) => workdaysLeft('2026-12-07', day)),
    [5, 2, 1, 0],
  );
  assert.equal(workdaysLeft('2026-12-14', '2026-12-10'), 5);
  assert.equal(workdaysLeft('2026-11-30', '2026-12-10'), 0);
  assert.equal(spread(null, '2026-12-18', null).dueWeek, 1);
  assert.equal(spread(null, '2026-12-01', null).dueWeek, null, 'Überfälliges ist nicht „in dieser Woche fällig“');
});

test('Auslastung am Wochenende: Anstehendes beginnt am Montag', () => {
  // Samstag, 5. Dezember 2026
  const today = '2026-12-05';
  assert.deepEqual(['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07'].map(nextWorkday), ['2026-12-04', '2026-12-07', '2026-12-07', '2026-12-07']);
  const weeks = ['2026-12-07', '2026-12-14'];
  const spread = (due: string, effort: number | null) => spreadTask({ start_date: null, due_date: due, effort_hours: effort, progress: 0 }, today, weeks);
  const hours = (s: ReturnType<typeof spread>) => weeks.map((_, i) => s.weeks.get(i) ?? 0);
  assert.deepEqual(hours(spread('2026-12-01', 8)), [8, 0], 'Überfälliges');
  assert.deepEqual(hours(spread('2026-12-05', 8)), [8, 0], 'heute (Samstag) fällig');
  assert.deepEqual(hours(spread('2026-12-18', 20)), [10, 10]);
  // Ohne Schätzung: in den Wochen eingetragen, mit 0 Stunden
  const open = spread('2026-12-16', null);
  assert.deepEqual([[...open.weeks.keys()], hours(open), open.dueWeek], [[0, 1], [0, 0], 1]);
});

test('Auslastung und „Anwender prüfen“', async (t) => {
  const { ctx, ids, clients } = await setup();
  const { admin, lea, max, vic } = clients;
  try {
    const team = ok(await admin.post('/api/v1/admin/groups', { name: 'Netzwerk' }));
    ok(await admin.put(`/api/v1/admin/groups/${team.id}/members`, { userIds: [ids.lea, ids.max] }));
    const board = ok(await admin.post('/api/v1/spaces/PROJ/boards', { name: 'Sichtbar' }));
    assert.equal((await admin.post('/api/v1/spaces', { key: 'GEHEIM', name: 'Geheim', preset: 'private' })).status, 200);
    const grants = (await admin.get('/api/v1/spaces/GEHEIM/permissions')).body;
    ok(await admin.put('/api/v1/spaces/GEHEIM/permissions', { grants: [...grants, { subjectType: 'user', subjectId: ids.max, role: 'editor' }] }));
    const secret = ok(await admin.post('/api/v1/spaces/GEHEIM/boards', { name: 'Verdeckt' }));
    const due = shiftDay(mondayOf(localDay()), 18);
    ok(await admin.post(`/api/v1/boards/${board.id}/tasks`, { title: 'Gemeinsam', assigneeId: ids.lea, memberIds: [ids.max], effortHours: 20, dueDate: due }));
    ok(await admin.post(`/api/v1/boards/${secret.id}/tasks`, { title: 'Vertraulich', assigneeId: ids.max, effortHours: 10, dueDate: due }));
    ok(await admin.post(`/api/v1/boards/${board.id}/tasks`, { title: 'Für das Team', teamId: team.id, effortHours: 6 }));
    ok(await admin.post(`/api/v1/boards/${board.id}/tasks`, { title: 'Ohne Schätzung', assigneeId: ids.lea }));
    // je Woche auf zwei Stellen gerundet
    const total = (row: any) => Math.round(row.hours.reduce((a: number, b: number) => a + b, 0) + row.unscheduled.hours);

    await t.test('Ohne Recht nur die eigene Zeile', async () => {
      const mine = ok(await lea.get('/api/v1/planner/workload'));
      assert.equal(mine.all, false);
      assert.deepEqual(mine.people.map((p: any) => p.user.displayName), ['Lea']);
      assert.deepEqual(mine.teams, []);
      assert.equal(total(mine.people[0]), 10);
      assert.ok(Object.values(mine.taskRefs).some((r: any) => r.title === 'Gemeinsam'), 'die eigenen Aufgaben mit Titel');
    });

    await t.test('Mit Recht alle – Summen auch aus Bereichen ohne Leserecht, ohne Titel', async () => {
      const group = ok(await admin.post('/api/v1/admin/groups', { name: 'Leitung', permissions: ['workload.view'], isTeam: false }));
      ok(await admin.put(`/api/v1/admin/groups/${group.id}/members`, { userIds: [ids.vic] }));
      const res = await vic.get('/api/v1/planner/workload?weeks=8');
      const data = ok(res);
      assert.equal(data.all, true);
      assert.equal(data.weeks.length, 8);
      const person = (name: string) => data.people.find((p: any) => p.user.displayName === name);
      assert.equal(total(person('Lea')), 10);
      assert.equal(person('Lea').unestimated, 1);
      assert.equal(total(person('Max')), 20);
      assert.equal(person('Max').hidden, 1);
      assert.equal(person('Max').capacity, 40);
      assert.ok(!res.raw.includes('Vertraulich'), 'keine Titel');
      const row = data.teams.find((x: any) => x.name === 'Netzwerk');
      assert.equal(row.capacity, 80);
      assert.equal(row.unassigned, 1);
      assert.equal(row.open, 4, 'jede Aufgabe einmal, auch wenn zwei Teammitglieder beteiligt sind');
      assert.equal(total(row), 36);

      // Die Aufgaben hinter den Wochen: nur lesbare, Titel und Ort einmal in taskRefs
      const listed = (entry: any) => entry.weekTasks.flat().map((x: any) => ({ title: data.taskRefs[x.id].title, hours: x.hours }));
      const hoursOf = (entry: any, title: string) => Math.round(listed(entry).filter((x: any) => x.title === title).reduce((a: number, x: any) => a + x.hours, 0));
      assert.equal(hoursOf(person('Lea'), 'Gemeinsam'), 10);
      assert.equal(hoursOf(person('Max'), 'Gemeinsam'), 10);
      assert.equal(hoursOf(row, 'Gemeinsam'), 20, 'im Team beide Anteile');
      const count = (list: number[]) => list.reduce((a, b) => a + b, 0);
      assert.ok(count(person('Max').tasks) > listed(person('Max')).length, 'Vertrauliches zählt mit, steht aber nicht in der Liste');
      const ref = Object.values(data.taskRefs).find((r: any) => r.title === 'Gemeinsam') as any;
      assert.deepEqual([ref.spaceKey, ref.boardName, ref.dueDate], ['PROJ', 'Sichtbar', due]);
    });

    await t.test('Wochenstunden und pausierte Pläne', async () => {
      assert.equal((await lea.put('/api/v1/planner/capacity', { defaultWeeklyHours: 10 })).status, 403);
      ok(await admin.put('/api/v1/planner/capacity', { defaultWeeklyHours: 38.5, users: [{ id: ids.max, weeklyHours: 20 }] }));
      let data = ok(await admin.get('/api/v1/planner/workload'));
      assert.deepEqual(data.people.filter((p: any) => ['Lea', 'Max'].includes(p.user.displayName)).map((p: any) => p.capacity), [38.5, 20]);
      ok(await admin.patch(`/api/v1/boards/${secret.id}`, { status: 'paused' }));
      data = ok(await admin.get('/api/v1/planner/workload'));
      assert.equal(total(data.people.find((p: any) => p.user.displayName === 'Max')), 10);
      assert.equal((await admin.get('/api/v1/planner/workload?from=irgendwann')).status, 400);
    });

    await t.test('Ohne Schätzung: in den Wochen gezählt, mit Fälligkeit', async () => {
      const dueDate = shiftDay(mondayOf(localDay()), 9);
      const task = ok(await admin.post(`/api/v1/boards/${board.id}/tasks`, { title: 'Offen', assigneeId: ids.vic, dueDate }));
      const data = ok(await admin.get('/api/v1/planner/workload'));
      const week = data.weeks.findIndex((w: any) => w.start <= dueDate && dueDate <= w.end);
      assert.ok(week >= 0);
      assert.ok(data.weeks[0].workdays > 0, 'die erste Woche hat noch Arbeitstage – auch am Wochenende');
      const row = data.people.find((p: any) => p.user.displayName === 'Vic');
      assert.deepEqual([row.tasks[week], row.tasksDue[week], row.tasksUnestimated[week], row.hours[week]], [1, 1, 1, 0]);
      assert.deepEqual(row.weekTasks[week], [{ id: task.id, hours: null }], 'ohne Schätzung: ohne Stunden');
      ok(await admin.del(`/api/v1/tasks/${task.id}`));
    });

    await t.test('„Anwender prüfen“: nur Administratoren, Rechte mit Herkunft, sichtbare Aufgaben', async () => {
      assert.equal((await lea.get(`/api/v1/admin/users/${ids.max}/access`)).status, 403);
      assert.equal((await lea.get(`/api/v1/admin/users/${ids.max}/tasks`)).status, 403);
      const report = ok(await admin.get(`/api/v1/admin/users/${ids.max}/access`));
      assert.deepEqual(report.groups.map((g: any) => g.name).includes('Netzwerk'), true);
      const space = (key: string) => report.spaces.find((s: any) => s.key === key);
      assert.equal(space('GEHEIM').role, 'editor');
      assert.deepEqual(space('GEHEIM').via, [{ type: 'user', name: 'Max' }]);
      assert.equal(report.projects.find((p: any) => p.name === 'Verdeckt').canEdit, true);
      const vicReport = ok(await admin.get(`/api/v1/admin/users/${ids.vic}/access`));
      assert.equal(vicReport.spaces.some((s: any) => s.key === 'GEHEIM'), false);
      assert.deepEqual(vicReport.permissions.find((p: any) => p.key === 'workload.view').via, ['Leitung']);

      const involved = ok(await admin.get(`/api/v1/admin/users/${ids.max}/tasks`));
      assert.deepEqual(involved.items.map((x: any) => x.title).sort(), ['Gemeinsam', 'Vertraulich']);
      const all = ok(await admin.get(`/api/v1/admin/users/${ids.vic}/tasks?scope=all`));
      assert.deepEqual(all.items.map((x: any) => x.title).sort(), ['Für das Team', 'Gemeinsam', 'Ohne Schätzung']);
      assert.equal(all.items.every((x: any) => x.can.edit === false), true);
      const forTeam = ok(await admin.get(`/api/v1/admin/users/${ids.max}/tasks?scope=team`));
      assert.deepEqual(forTeam.items.map((x: any) => x.title), ['Für das Team']);
    });

    await t.test('Fremde Entwürfe bleiben privat; jedes Einsehen steht im Audit-Log', async () => {
      const draft = ok(await max.post('/api/v1/pages', { spaceKey: 'PROJ', title: 'Mein geheimer Entwurf', status: 'draft', content: '<p>x</p>' }));
      ok(await max.post(`/api/v1/boards/${board.id}/tasks`, { title: 'Mit Entwurf', assigneeId: ids.max, pageId: draft.id }));
      const res = await admin.get(`/api/v1/admin/users/${ids.max}/tasks`);
      ok(res);
      assert.ok(!res.raw.includes('Mein geheimer Entwurf'));
      const audit = ok(await admin.get('/api/v1/admin/audit?type=user.access_viewed'));
      assert.ok(audit.items.length >= 1, JSON.stringify(audit).slice(0, 300));
    });
  } finally {
    await ctx.close();
  }
});
