import Type from 'typebox';
import type { App } from '../../http.ts';
import { IdParam, Nullable, requireUser } from '../../http.ts';

/** Projektplanung über die einzelnen Pläne hinaus: Stammdaten, Projektrollen, Auslastung und „Anwender prüfen“. */
export async function plannerRoutes(app: App, s: import('../../services.ts').Services): Promise<void> {
  const tags = ['Projektplanung'];

  app.get('/api/v1/planner/options', { schema: { tags, summary: 'Teams, Standorte und Standard-Wochenstunden für Auswahlfelder' } }, async (req) => {
    requireUser(req);
    return {
      teams: s.planner.teams(),
      locations: s.planner.locations(),
      defaultWeeklyHours: s.planner.defaultWeeklyHours(),
    };
  });

  const LocationBody = Type.Object({ name: Type.String({ minLength: 1, maxLength: 80 }), description: Type.Optional(Type.String({ maxLength: 300 })) });

  app.post('/api/v1/planner/locations', { schema: { tags, summary: 'Standort anlegen (Recht „Planung verwalten“)', body: LocationBody } }, async (req) => {
    requireUser(req);
    return s.planner.createLocation(req.auth, req.body);
  });

  app.patch('/api/v1/planner/locations/:id', { schema: { tags, summary: 'Standort ändern', params: IdParam, body: Type.Partial(LocationBody) } }, async (req) => {
    requireUser(req);
    return s.planner.updateLocation(req.auth, req.params.id, req.body);
  });

  app.delete('/api/v1/planner/locations/:id', { schema: { tags, summary: 'Standort löschen (verschwindet aus Aufgaben und Plänen)', params: IdParam } }, async (req) => {
    requireUser(req);
    s.planner.deleteLocation(req.auth, req.params.id);
    return { ok: true };
  });

  app.get('/api/v1/planner/capacity', { schema: { tags, summary: 'Wochenstunden je Person (Recht „Planung verwalten“)' } }, async (req) => {
    requireUser(req);
    return s.planner.capacity(req.auth);
  });

  app.put(
    '/api/v1/planner/capacity',
    {
      schema: {
        tags,
        summary: 'Wochenstunden festlegen (null = Vorgabe)',
        body: Type.Object({
          defaultWeeklyHours: Type.Optional(Type.Number({ minimum: 0, maximum: 80 })),
          users: Type.Optional(Type.Array(Type.Object({ id: Type.Integer(), weeklyHours: Nullable(Type.Number({ minimum: 0, maximum: 80 })) }), { maxItems: 2000 })),
        }),
      },
    },
    async (req) => {
      requireUser(req);
      return s.planner.setCapacity(req.auth, req.body);
    },
  );

  app.get(
    '/api/v1/planner/workload',
    {
      // Wertet alle offenen Aufgaben aus
      config: { rateLimit: { max: 120, timeWindow: '10 minutes' } },
      schema: {
        tags,
        summary: 'Auslastung je Person und Team, wochenweise (ohne Recht „Auslastung einsehen“ nur die eigene)',
        querystring: Type.Object({ from: Type.Optional(Type.String({ maxLength: 10 })), weeks: Type.Optional(Type.Integer({ minimum: 1, maximum: 26 })) }),
      },
    },
    async (req) => {
      requireUser(req);
      return s.workload.overview(req.auth, req.query);
    },
  );

  /* ------------------------------ Projektrollen ----------------------------- */

  app.get('/api/v1/boards/:id/roles', { schema: { tags, summary: 'Projektrollen eines Plans', params: IdParam } }, async (req) => {
    requireUser(req);
    return s.tasks.boardRoles(req.auth, req.params.id);
  });

  const Role = Type.Union([Type.Literal('lead'), Type.Literal('member'), Type.Literal('contributor')]);

  app.put(
    '/api/v1/boards/:id/roles',
    {
      schema: {
        tags,
        summary: 'Projektrollen und Rechte-Modus setzen (Projektleitung oder Bereichsverwaltung)',
        params: IdParam,
        body: Type.Object({
          mode: Type.Optional(Type.Union([Type.Literal('space'), Type.Literal('roles')])),
          items: Type.Optional(Type.Array(Type.Object({ subjectType: Type.Union([Type.Literal('user'), Type.Literal('group')]), subjectId: Type.Integer(), role: Role }), { maxItems: 200 })),
        }),
      },
    },
    async (req) => {
      requireUser(req);
      return s.tasks.setBoardRoles(req.auth, req.params.id, req.body);
    },
  );

  /* ----------------------------- Anwender prüfen ---------------------------- */

  const adminTags = ['Administration'];

  app.get('/api/v1/admin/users/:id/access', { schema: { tags: adminTags, summary: 'Wirksame Rechte einer Person: Gruppen, Bereiche, Pläne (nur Administratoren)', params: IdParam } }, async (req) => {
    requireUser(req);
    return s.inspector.report(req.auth, req.params.id);
  });

  app.get(
    '/api/v1/admin/users/:id/tasks',
    {
      schema: {
        tags: adminTags,
        summary: 'Aufgaben, wie die Person sie sieht (nur lesend, nur Administratoren)',
        params: IdParam,
        querystring: Type.Object({
          scope: Type.Optional(Type.Union([Type.Literal('involved'), Type.Literal('team'), Type.Literal('all')])),
          done: Type.Optional(Type.Boolean()),
          board: Type.Optional(Type.Integer()),
        }),
      },
    },
    async (req) => {
      requireUser(req);
      return s.inspector.tasks(req.auth, req.params.id, { scope: req.query.scope, done: req.query.done, boardId: req.query.board });
    },
  );
}
