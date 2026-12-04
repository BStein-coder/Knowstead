import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Check, Eye, Minus, ShieldCheck, UserSearch } from 'lucide-react';
import { api } from '../../api/client';
import { useCatalog, useGroups } from '../../api/hooks';
import type { AccessReport, RoleSource, Task, UserRef } from '../../api/types';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../i18n';
import { Alert, Avatar, Badge, Button, Card, Checkbox, ErrorView, Field, Loading, PageHeader, Select, Tabs } from '../../components/ui';
import { AssigneePicker, DueBadge, PriorityBadge, TaskPeople } from '../tasks/TaskBasics';
import { RiskBadge } from '../tasks/PlannerFields';

type Tab = 'roles' | 'inspect';
type Scope = 'involved' | 'team' | 'all';

/** Administration → Rollen & Zugriff: was welche Rolle darf – und was eine bestimmte Person tatsächlich sieht. */
export function AdminAccess() {
  const { t } = useI18n();
  const { isAdmin } = useAuth();
  const [params, setParams] = useSearchParams();
  const userId = Number(params.get('user')) || 0;
  const tab: Tab = params.get('tab') === 'roles' ? 'roles' : params.get('tab') === 'inspect' || userId ? 'inspect' : 'roles';
  if (!isAdmin) return <Alert variant="warning">{t('planning.access.adminOnly')}</Alert>;
  const go = (next: { tab: Tab; user?: number }) => setParams(next.user ? { tab: next.tab, user: String(next.user) } : { tab: next.tab }, { replace: true });
  return (
    <>
      <PageHeader icon={ShieldCheck} title={t('planning.access.title')} subtitle={t('planning.access.subtitle')} />
      <Tabs
        value={tab}
        onChange={(next) => go({ tab: next, user: userId })}
        items={[
          { value: 'roles', label: t('planning.access.tabRoles') },
          { value: 'inspect', label: t('planning.access.tabInspect'), icon: UserSearch },
        ]}
      />
      {tab === 'roles' ? <RoleOverview /> : <Inspect userId={userId} onSelect={(id) => go({ tab: 'inspect', user: id })} />}
    </>
  );
}

/* ------------------------------ Rollenübersicht ------------------------------ */

function Mark({ on }: { on: boolean }) {
  const { t } = useI18n();
  return on ? (
    <span className="role-yes">
      <Check size={16} aria-hidden="true" />
      <span className="sr-only">{t('common.yes')}</span>
    </span>
  ) : (
    <span className="role-no">
      <Minus size={14} aria-hidden="true" />
      <span className="sr-only">{t('common.no')}</span>
    </span>
  );
}

function Matrix({ caption, columns, rows }: { caption: string; columns: string[]; rows: { key: string; label: string; cells: boolean[] }[] }) {
  const { t } = useI18n();
  return (
    <div className="table-scroll">
      <table className="table role-matrix">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">{t('planning.access.action')}</th>
            {columns.map((column) => (
              <th scope="col" key={column}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">{row.label}</th>
              {row.cells.map((on, i) => (
                <td key={i}>
                  <Mark on={on} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const SPACE_ACTIONS = ['view', 'export', 'comment', 'create', 'edit', 'move', 'delete', 'attach', 'restrict', 'moderate', 'purge', 'admin'] as const;
const CAPABILITIES = ['view', 'comment', 'progress', 'edit', 'manage', 'assign'] as const;

function RoleOverview() {
  const { t } = useI18n();
  const catalog = useCatalog();
  const groups = useGroups();
  if (catalog.isLoading || groups.isLoading) return <Loading />;
  if (catalog.error || !catalog.data) return <ErrorView error={catalog.error} />;
  const { spaceRoles, projectRoles, globalPermissions } = catalog.data;
  return (
    <div className="col gap-lg">
      <Card title={t('planning.access.spaceRoles')} padded={false}>
        <p className="muted small card-body">{t('planning.access.spaceRolesHelp')}</p>
        <Matrix
          caption={t('planning.access.spaceRoles')}
          columns={spaceRoles.map((r) => r.label)}
          rows={SPACE_ACTIONS.map((action) => ({ key: action, label: t(`planning.access.spaceActions.${action}`), cells: spaceRoles.map((r) => r.actions.includes(action)) }))}
        />
      </Card>
      <Card title={t('planning.access.projectRoles')} padded={false}>
        <p className="muted small card-body">{t('planning.access.projectRolesHelp')}</p>
        <Matrix
          caption={t('planning.access.projectRoles')}
          columns={projectRoles.map((r) => r.label)}
          rows={CAPABILITIES.map((capability) => ({ key: capability, label: t(`planning.access.capabilities.${capability}`), cells: projectRoles.map((r) => r.capabilities.includes(capability)) }))}
        />
        <ul className="muted small card-body role-notes">
          <li>{t('planning.roleModes.space')}: {t('planning.roleModeHelp.space')}</li>
          <li>{t('planning.roleModes.roles')}: {t('planning.roleModeHelp.roles')}</li>
          <li>{t('planning.access.rolesLimits')}</li>
        </ul>
      </Card>
      <Card
        title={t('planning.access.globalPermissions')}
        actions={
          <Link className="btn btn-sm" to="/admin/permissions">
            {t('planning.access.editPermissions')}
          </Link>
        }
        padded={false}
      >
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>{t('adminGroups.permission')}</th>
                <th>{t('common.groups')}</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(globalPermissions).map(([key, permission]) => {
                const holders = (groups.data ?? []).filter((g) => g.permissions.includes(key));
                return (
                  <tr key={key}>
                    <td>
                      <div className="strong">{permission.label}</div>
                      <div className="small muted">{permission.description}</div>
                    </td>
                    <td>
                      <div className="planning-multi">
                        {holders.map((g) => (
                          <Badge key={g.id} color={key === 'admin' ? 'red' : 'accent'}>
                            {g.name}
                          </Badge>
                        ))}
                        {!holders.length && <span className="faint">{t('planning.access.noGroup')}</span>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

/* ------------------------------ Anwender prüfen ------------------------------ */

function Inspect({ userId, onSelect }: { userId: number; onSelect: (id: number) => void }) {
  const { t } = useI18n();
  const [picked, setPicked] = useState<UserRef | null>(null);
  // Jedes Laden steht im Audit-Log – nicht im Hintergrund neu holen
  const report = useQuery({
    queryKey: ['admin-access', userId],
    queryFn: () => api.get<AccessReport>(`/api/v1/admin/users/${userId}/access`),
    enabled: userId > 0,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  return (
    <div className="col gap-lg">
      <Card>
        <Field label={t('planning.access.choose')} help={t('planning.access.chooseHelp')}>
          <AssigneePicker
            value={report.data?.user ?? (picked?.id === userId ? picked : null)}
            onChange={(user) => {
              setPicked(user);
              onSelect(user?.id ?? 0);
            }}
          />
        </Field>
      </Card>
      {!userId ? null : report.isLoading ? (
        <Loading />
      ) : report.error || !report.data ? (
        <ErrorView error={report.error} />
      ) : (
        <Report key={userId} data={report.data} />
      )}
    </div>
  );
}

function Report({ data }: { data: AccessReport }) {
  const { t } = useI18n();
  const catalog = useCatalog();
  const [board, setBoard] = useState(0);
  const roleLabel = (role: string) => catalog.data?.spaceRoles.find((r) => r.role === role)?.label ?? role;
  const source = (via: RoleSource) => t(`planning.access.sources.${via.type}`, { name: via.name });
  const { user } = data;
  return (
    <>
      <Card>
        <div className="row gap-sm row-wrap">
          <Avatar user={user} size={44} />
          <div className="grow">
            <div className="strong">{user.displayName}</div>
            <div className="small muted">
              @{user.username}
              {user.email && ` · ${user.email}`}
            </div>
          </div>
          {user.isAdmin && <Badge color="red">{t('planning.access.isAdmin')}</Badge>}
          <Badge color={user.status === 'active' ? 'green' : 'red'}>{user.status === 'active' ? t('common.active') : t('common.disabled')}</Badge>
        </div>
        {user.status !== 'active' && <Alert variant="warning">{t('planning.access.disabledHint')}</Alert>}
        <h4 className="access-heading">{t('common.groups')}</h4>
        <div className="planning-multi">
          {data.groups.map((g) => (
            <Badge key={g.id} color={g.isTeam ? 'blue' : 'gray'}>
              {g.name}
              {g.isTeam && ` · ${t('planning.team')}`}
            </Badge>
          ))}
          {!data.groups.length && <span className="faint">{t('planning.access.noGroups')}</span>}
        </div>
        <h4 className="access-heading">{t('planning.access.globalPermissions')}</h4>
        {data.permissions.length ? (
          <ul className="access-permissions">
            {data.permissions.map((p) => (
              <li key={p.key}>
                <strong>{catalog.data?.globalPermissions[p.key]?.label ?? p.key}</strong> <span className="muted small">{t('planning.access.through', { names: p.via.join(', ') })}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="faint">{t('planning.access.noPermissions')}</p>
        )}
      </Card>

      <Card title={t('planning.access.spaces', { n: data.spaces.length })} padded={false}>
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>{t('planning.access.space')}</th>
                <th>{t('planning.access.role')}</th>
                <th>{t('planning.access.origin')}</th>
              </tr>
            </thead>
            <tbody>
              {data.spaces.map((space) => (
                <tr key={space.key}>
                  <td>
                    <Link to={`/s/${encodeURIComponent(space.key)}`}>
                      {space.icon ?? '📘'} {space.name}
                    </Link>{' '}
                    {space.archived && <Badge color="gray">{t('planning.access.archived')}</Badge>}
                  </td>
                  <td>{roleLabel(space.role)}</td>
                  <td className="small">{space.via.map(source).join(', ')}</td>
                </tr>
              ))}
              {!data.spaces.length && (
                <tr>
                  <td colSpan={3} className="muted">
                    {t('planning.access.noSpaces')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title={t('planning.access.projects', { n: data.projects.length })} padded={false}>
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>{t('tasks.board')}</th>
                <th>{t('planning.roleMode')}</th>
                <th>{t('planning.access.projectRole')}</th>
                <th>{t('planning.access.may')}</th>
                <th>{t('planning.access.openTasks')}</th>
              </tr>
            </thead>
            <tbody>
              {data.projects.map((p) => (
                <tr key={p.id}>
                  <td>
                    <Link to={`/s/${encodeURIComponent(p.spaceKey)}/tasks?board=${p.id}`}>{p.name}</Link>
                    <div className="small muted">{p.spaceName}</div>
                  </td>
                  <td className="small">{t(`planning.roleModes.${p.roleMode}`)}</td>
                  <td>{p.role ? <Badge color="accent">{t(`planning.roles.${p.role}`)}</Badge> : <span className="faint">—</span>}</td>
                  <td>
                    <div className="planning-multi">
                      {p.canEdit && <Badge color="green">{t('planning.access.can.edit')}</Badge>}
                      {p.canManage && <Badge color="green">{t('planning.access.can.manage')}</Badge>}
                      {p.canAssign && <Badge color="green">{t('planning.access.can.assign')}</Badge>}
                      {!p.canEdit && p.role === 'contributor' && <Badge color="yellow">{t('planning.access.can.own')}</Badge>}
                      {!p.canEdit && p.canComment && <Badge color="gray">{t('planning.access.can.comment')}</Badge>}
                      {!p.canEdit && !p.canComment && p.role !== 'contributor' && <Badge color="gray">{t('planning.access.can.read')}</Badge>}
                    </div>
                  </td>
                  <td>
                    <Button size="sm" variant="ghost" icon={Eye} onClick={() => setBoard(p.id)} aria-label={t('planning.access.showTasksOf', { name: p.name })}>
                      {p.openTasks}
                    </Button>
                  </td>
                </tr>
              ))}
              {!data.projects.length && (
                <tr>
                  <td colSpan={5} className="muted">
                    {t('planning.access.noProjects')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <UserTasks data={data} board={board} onBoard={setBoard} />
    </>
  );
}

function UserTasks({ data, board, onBoard }: { data: AccessReport; board: number; onBoard: (id: number) => void }) {
  const { t } = useI18n();
  const [scope, setScope] = useState<Scope>('involved');
  const [done, setDone] = useState(false);
  // Ein gewählter Plan zeigt alles, was die Person darin sieht
  const effective: Scope = board ? 'all' : scope;
  const tasks = useQuery({
    queryKey: ['admin-access-tasks', data.user.id, effective, done, board],
    queryFn: () => api.get<{ items: Task[]; limited: boolean }>(`/api/v1/admin/users/${data.user.id}/tasks`, { scope: effective, done: done || undefined, board: board || undefined }),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const rights = (task: Task): ReactNode =>
    task.can.edit ? <Badge color="green">{t('planning.access.can.edit')}</Badge> : task.can.progress ? <Badge color="yellow">{t('planning.access.can.progress')}</Badge> : <Badge color="gray">{t('planning.access.can.read')}</Badge>;
  const items = tasks.data?.items ?? [];
  return (
    <Card title={t('planning.access.tasksTitle', { name: data.user.displayName })}>
      <div className="workload-bar">
        <Tabs
          value={effective}
          onChange={(next) => {
            onBoard(0);
            setScope(next);
          }}
          items={[
            { value: 'involved', label: t('planning.access.scopeInvolved') },
            { value: 'team', label: t('planning.access.scopeTeam') },
            { value: 'all', label: t('planning.access.scopeAll') },
          ]}
        />
        <span className="spacer" />
        <Select value={String(board)} onChange={(e) => onBoard(Number(e.target.value))} aria-label={t('tasks.board')} className="board-filter">
          <option value="0">{t('planning.access.allBoards')}</option>
          {data.projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.spaceName} · {p.name}
            </option>
          ))}
        </Select>
        <Checkbox checked={done} onChange={setDone} label={t('planning.access.includeDone')} />
      </div>
      {tasks.isLoading ? (
        <Loading inline />
      ) : tasks.error ? (
        <ErrorView error={tasks.error} />
      ) : !items.length ? (
        <p className="muted">{t('planning.access.noTasks')}</p>
      ) : (
        <>
          <p className="small muted">{items.length === 1 ? t('planning.access.taskCountOne') : t('planning.access.taskCount', { n: items.length })}</p>
          <ul className="workload-tasks">
            {items.map((task) => (
              <li key={task.id}>
                <Link to={`/s/${encodeURIComponent(task.spaceKey)}/tasks?board=${task.boardId}&task=${task.id}`} className={task.status === 'done' ? 'strike' : undefined}>
                  {task.title}
                </Link>
                <span className="muted small truncate">
                  {task.spaceName} · {task.boardName}
                </span>
                <span className="spacer" />
                <PriorityBadge priority={task.priority} />
                <RiskBadge risk={task.risk} note={task.riskNote} />
                <DueBadge task={task} />
                <TaskPeople task={task} size={20} />
                {rights(task)}
              </li>
            ))}
          </ul>
          {tasks.data?.limited && <p className="small muted">{t('planning.access.limited')}</p>}
        </>
      )}
      <p className="small muted">{t('planning.access.readOnlyNote')}</p>
    </Card>
  );
}
