import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, Users, X } from 'lucide-react';
import { api } from '../../api/client';
import type { Board, BoardRoleEntry, BoardRoles, BoardStatus, Bucket, LocationRef, ProjectRole, Risk, RoleMode, TaskPriority, TeamRef, UserRef } from '../../api/types';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../i18n';
import { useToast } from '../../lib/toast';
import { useDialogs } from '../../lib/dialogs';
import { Alert, Avatar, Button, Field, IconButton, Input, Loading, Modal, Select, Switch, Tabs, Textarea } from '../../components/ui';
import { SubjectPicker } from '../../components/Pickers';
import { LocationField, PeopleField, RiskFields, TeamField } from './PlannerFields';

type Tab = 'general' | 'project' | 'roles';

export const BOARD_STATUSES = ['planning', 'active', 'paused', 'done'] as const;

/** Plan anlegen oder ändern: Allgemeines, Projektangaben und – für die Projektleitung – die Projektrollen. */
export function BoardDialog({ spaceKey, board, onClose, onSaved }: { spaceKey: string; board: Board | null; onClose: () => void; onSaved: (b: Board) => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const dialogs = useDialogs();
  const qc = useQueryClient();
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>('general');
  const [busy, setBusy] = useState(false);
  const canManage = !board || board.canManage;

  const [name, setName] = useState(board?.name ?? '');
  const [description, setDescription] = useState(board?.description ?? '');
  const [buckets, setBuckets] = useState<Bucket[]>(
    board?.buckets ?? [
      { id: 'todo', name: t('tasks.defaultBuckets.todo'), color: '#64748b' },
      { id: 'doing', name: t('tasks.defaultBuckets.doing'), color: '#2563eb' },
      { id: 'review', name: t('tasks.defaultBuckets.review'), color: '#a855f7' },
      { id: 'done', name: t('tasks.defaultBuckets.done'), color: '#16a34a' },
    ],
  );
  const [autoSchedule, setAutoSchedule] = useState(board?.autoSchedule ?? true);

  const [status, setStatus] = useState<BoardStatus>(board?.status ?? '');
  const [priority, setPriority] = useState<TaskPriority>(board?.priority ?? 'normal');
  const [targetDate, setTargetDate] = useState(board?.targetDate ?? '');
  const [team, setTeam] = useState<TeamRef | null>(board?.team ?? null);
  const [locations, setLocations] = useState<LocationRef[]>(board?.locations ?? []);
  const [risk, setRisk] = useState<Risk>(board?.risk ?? '');
  const [riskNote, setRiskNote] = useState(board?.riskNote ?? '');
  // Beim Anlegen ist die anlegende Person als Projektleitung vorgeschlagen
  const [newLeads, setNewLeads] = useState<UserRef[]>(() => (!board && user ? [{ id: user.id, username: user.username, displayName: user.displayName, avatarColor: user.avatarColor }] : []));

  const roles = useQuery({
    queryKey: ['board-roles', board?.id],
    queryFn: () => api.get<BoardRoles>(`/api/v1/boards/${board!.id}/roles`),
    enabled: !!board,
    // Beim Öffnen frisch laden – sonst überschriebe das Speichern Änderungen anderer mit dem Stand von vorhin
    refetchOnMount: 'always',
    gcTime: 0,
  });
  const [draft, setDraft] = useState<{ mode: RoleMode; items: BoardRoleEntry[] } | null>(null);
  useEffect(() => {
    if (roles.data && roles.isFetchedAfterMount) setDraft((current) => current ?? { mode: roles.data.mode, items: roles.data.items });
  }, [roles.data, roles.isFetchedAfterMount]);

  const rolesKey = (value: { mode: RoleMode; items: BoardRoleEntry[] }) => JSON.stringify([value.mode, value.items.map((i) => `${i.subjectType}:${i.subjectId}:${i.role}`).sort()]);
  const rolesDirty = !!draft && !!roles.data && rolesKey(draft) !== rolesKey(roles.data);
  const canAssign = !!board?.canAssign;

  const save = async () => {
    setBusy(true);
    try {
      const project = {
        status,
        priority,
        targetDate: targetDate || null,
        teamId: team?.id ?? null,
        locationIds: locations.map((l) => l.id),
        risk,
        riskNote,
      };
      let saved: Board;
      if (!board) {
        saved = await api.post<Board>(`/api/v1/spaces/${encodeURIComponent(spaceKey)}/boards`, { name, description, buckets, ...project, leadIds: newLeads.map((u) => u.id) });
      } else {
        // Erst die Angaben, dann die Rollen: Wer sich selbst die Leitung nimmt, dürfte danach nichts mehr ändern
        saved = canManage ? await api.patch<Board>(`/api/v1/boards/${board.id}`, { name, description, buckets, autoSchedule, ...project }) : board;
        if (canAssign && rolesDirty && draft) {
          await api.put(`/api/v1/boards/${board.id}/roles`, { mode: draft.mode, items: draft.items.map((i) => ({ subjectType: i.subjectType, subjectId: i.subjectId, role: i.role })) });
        }
      }
      void qc.invalidateQueries({ queryKey: ['projects'] });
      void qc.invalidateQueries({ queryKey: ['planner'] });
      onSaved(saved);
      onClose();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!board) return;
    const ok = await dialogs.confirm({ title: t('tasks.deleteBoard'), message: t('tasks.deleteBoardText', { name: board.name }), danger: true, requireText: board.name });
    if (!ok) return;
    try {
      await api.del(`/api/v1/boards/${board.id}`);
      void qc.invalidateQueries({ queryKey: ['boards', spaceKey] });
      void qc.invalidateQueries({ queryKey: ['projects'] });
      onClose();
    } catch (err) {
      toast.error(err);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={board ? t('tasks.editBoard') : t('tasks.newBoard')}
      size="lg"
      footer={
        <>
          {board?.canDelete && (
            <Button variant="ghost" icon={Trash2} onClick={() => void remove()}>
              {t('tasks.deleteBoard')}
            </Button>
          )}
          <span className="spacer" />
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={busy} disabled={!name.trim()} onClick={() => void save()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'general', label: t('planning.tabGeneral') },
          { value: 'project', label: t('planning.tabProject') },
          { value: 'roles', label: t('planning.tabRoles'), hidden: !board },
        ]}
      />
      <div className="board-dialog-body">
        {tab === 'general' && (
          <>
            <Field label={t('common.name')}>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('tasks.boardNamePlaceholder')} autoFocus disabled={!canManage} />
            </Field>
            <Field label={t('common.description')}>
              <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} disabled={!canManage} />
            </Field>
            <Field label={t('tasks.buckets')} help={t('tasks.bucketsHelp')}>
              <ul className="bucket-editor">
                {buckets.map((b, i) => (
                  <li key={i}>
                    <input
                      type="color"
                      value={b.color ?? '#64748b'}
                      onChange={(e) => setBuckets(buckets.map((x, j) => (j === i ? { ...x, color: e.target.value } : x)))}
                      aria-label={t('spaces.color')}
                      disabled={!canManage}
                    />
                    <Input value={b.name} onChange={(e) => setBuckets(buckets.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} disabled={!canManage} />
                    <IconButton icon={X} label={t('common.remove')} disabled={!canManage || buckets.length <= 1} onClick={() => setBuckets(buckets.filter((_, j) => j !== i))} />
                  </li>
                ))}
              </ul>
              <Button size="sm" icon={Plus} onClick={() => setBuckets([...buckets, { id: `b${Date.now().toString(36)}`, name: t('tasks.newBucket'), color: '#0891b2' }])} disabled={!canManage || buckets.length >= 12}>
                {t('tasks.addBucket')}
              </Button>
            </Field>
            {board && <Switch checked={autoSchedule} onChange={setAutoSchedule} disabled={!canManage} label={t('tasks.autoSchedule')} description={t('tasks.autoScheduleHelp')} />}
          </>
        )}
        {tab === 'project' && (
          <>
            {!board && <PeopleField label={t('planning.leads')} value={newLeads} onChange={setNewLeads} help={t('planning.leadsHelp')} />}
            {board && (
              <div className="field">
                <span className="field-label">{t('planning.leads')}</span>
                <div className="field-control planning-multi">
                  {(draft?.items ?? [])
                    .filter((i) => i.role === 'lead')
                    .map((i) => (
                      <span key={`${i.subjectType}:${i.subjectId}`} className="chip">
                        {i.user ? <Avatar user={i.user} size={18} /> : <Users size={13} aria-hidden="true" />} {i.label}
                      </span>
                    ))}
                  {!draft?.items.some((i) => i.role === 'lead') && <span className="faint">{t('planning.noLeads')}</span>}
                  <Button size="sm" variant="ghost" onClick={() => setTab('roles')}>
                    {t('planning.manageRoles')}
                  </Button>
                </div>
              </div>
            )}
            <div className="task-form-grid">
              <Field label={t('planning.projectStatus')} help={status === '' ? t('planning.statusAutoHelp') : undefined}>
                <Select value={status} onChange={(e) => setStatus(e.target.value as BoardStatus)} disabled={!canManage}>
                  <option value="">{t('planning.statusAuto')}</option>
                  {BOARD_STATUSES.map((value) => (
                    <option key={value} value={value}>
                      {t(`planning.statuses.${value}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('tasks.priority')}>
                <Select value={priority} onChange={(e) => setPriority(e.target.value as TaskPriority)} disabled={!canManage}>
                  {(['low', 'normal', 'high', 'urgent'] as const).map((p) => (
                    <option key={p} value={p}>
                      {t(`tasks.priorities.${p}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('planning.targetDate')}>
                <Input type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} disabled={!canManage} />
              </Field>
              <TeamField value={team} onChange={setTeam} disabled={!canManage} />
              <RiskFields risk={risk} note={riskNote} onRisk={setRisk} onNote={setRiskNote} disabled={!canManage} />
            </div>
            <LocationField value={locations} onChange={setLocations} disabled={!canManage} />
          </>
        )}
        {tab === 'roles' && board && (roles.isError ? <Alert variant="error">{t('planning.rolesFailed')}</Alert> : !draft ? <Loading /> : <RoleEditor value={draft} onChange={setDraft} disabled={!canAssign} />)}
      </div>
    </Modal>
  );
}

function RoleEditor({ value, onChange, disabled }: { value: { mode: RoleMode; items: BoardRoleEntry[] }; onChange: (v: { mode: RoleMode; items: BoardRoleEntry[] }) => void; disabled: boolean }) {
  const { t } = useI18n();
  const setItems = (items: BoardRoleEntry[]) => onChange({ ...value, items });
  const nobody = value.mode === 'roles' && !value.items.some((i) => i.role !== 'contributor');

  return (
    <>
      {disabled && <Alert variant="info">{t('planning.rolesReadOnly')}</Alert>}
      <Field label={t('planning.roleMode')} help={t(`planning.roleModeHelp.${value.mode}`)}>
        <Select value={value.mode} onChange={(e) => onChange({ ...value, mode: e.target.value as RoleMode })} disabled={disabled}>
          <option value="space">{t('planning.roleModes.space')}</option>
          <option value="roles">{t('planning.roleModes.roles')}</option>
        </Select>
      </Field>
      {nobody && <Alert variant="warning">{t('planning.rolesNobody')}</Alert>}
      <div className="field">
        <span className="field-label">{t('planning.assignedRoles')}</span>
        <ul className="role-list">
          {value.items.map((item) => (
            <li key={`${item.subjectType}:${item.subjectId}`}>
              {item.user ? (
                <Avatar user={item.user} size={26} />
              ) : (
                <span className="group-icon" style={{ width: 26, height: 26 }}>
                  <Users size={14} aria-hidden="true" />
                </span>
              )}
              <span className="grow truncate">
                {item.label}
                {item.subjectType === 'group' && <span className="muted small"> · {t('common.group')}</span>}
              </span>
              <Select
                value={item.role}
                aria-label={t('planning.roleOf', { name: item.label })}
                onChange={(e) => setItems(value.items.map((x) => (x === item ? { ...x, role: e.target.value as ProjectRole } : x)))}
                disabled={disabled}
              >
                {(['lead', 'member', 'contributor'] as const).map((role) => (
                  <option key={role} value={role}>
                    {t(`planning.roles.${role}`)}
                  </option>
                ))}
              </Select>
              {!disabled && <IconButton icon={X} label={t('planning.removeNamed', { name: item.label })} onClick={() => setItems(value.items.filter((x) => x !== item))} />}
            </li>
          ))}
          {!value.items.length && <li className="muted">{t('planning.noRoles')}</li>}
        </ul>
        {!disabled && (
          <SubjectPicker
            exclude={value.items.map((i) => ({ type: i.subjectType, id: i.subjectId }))}
            placeholder={t('planning.addRole')}
            onPick={(s) => setItems([...value.items, { subjectType: s.type, subjectId: s.id, role: 'member', label: s.label, user: s.user ?? null }])}
          />
        )}
      </div>
      <dl className="role-legend">
        {(['lead', 'member', 'contributor'] as const).map((role) => (
          <div key={role}>
            <dt>{t(`planning.roles.${role}`)}</dt>
            <dd>{t(`planning.roleHelp.${role}`)}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
