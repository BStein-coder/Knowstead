import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarRange, MapPin, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { api } from '../../api/client';
import { usePlannerOptions } from '../../api/hooks';
import type { PlannerCapacity, PlannerLocation } from '../../api/types';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../i18n';
import { useToast } from '../../lib/toast';
import { useDialogs } from '../../lib/dialogs';
import { Alert, Avatar, Badge, Button, Card, ErrorView, Field, IconButton, Input, Loading, Modal, PageHeader } from '../../components/ui';

/** Administration → Planung: Standorte, Wochenstunden und die Teams der Projektplanung. */
export function AdminPlanning() {
  const { t } = useI18n();
  const { can } = useAuth();
  if (!can('planner.manage')) return <Alert variant="warning">{t('planning.admin.noRight')}</Alert>;
  return (
    <>
      <PageHeader icon={CalendarRange} title={t('planning.admin.title')} subtitle={t('planning.admin.subtitle')} />
      <div className="col gap-lg">
        <Locations />
        <Teams />
        <Capacity />
      </div>
    </>
  );
}

function Locations() {
  const { t } = useI18n();
  const toast = useToast();
  const dialogs = useDialogs();
  const qc = useQueryClient();
  const { data, isLoading, error } = usePlannerOptions();
  const [editing, setEditing] = useState<PlannerLocation | 'new' | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['planner'] });
    void qc.invalidateQueries({ queryKey: ['board'] });
    void qc.invalidateQueries({ queryKey: ['projects'] });
  };
  const remove = async (location: PlannerLocation) => {
    const ok = await dialogs.confirm({
      title: t('planning.admin.deleteLocation', { name: location.name }),
      message: !location.usage ? t('planning.admin.deleteLocationText') : location.usage === 1 ? t('planning.admin.deleteLocationUsedOne') : t('planning.admin.deleteLocationUsed', { n: location.usage }),
      danger: true,
      confirmLabel: t('common.delete'),
    });
    if (!ok) return;
    try {
      await api.del(`/api/v1/planner/locations/${location.id}`);
      refresh();
    } catch (err) {
      toast.error(err);
    }
  };

  return (
    <Card
      title={
        <>
          <MapPin size={15} aria-hidden="true" /> {t('planning.locations')}
        </>
      }
      actions={
        <Button size="sm" icon={Plus} onClick={() => setEditing('new')}>
          {t('planning.admin.newLocation')}
        </Button>
      }
      padded={false}
    >
      {isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorView error={error} />
      ) : !data?.locations.length ? (
        <p className="muted card-body">{t('planning.admin.noLocations')}</p>
      ) : (
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>{t('common.name')}</th>
                <th>{t('common.description')}</th>
                <th>{t('planning.admin.usage')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.locations.map((location) => (
                <tr key={location.id}>
                  <td className="strong">{location.name}</td>
                  <td className="small muted">{location.description}</td>
                  <td>{location.usage}</td>
                  <td className="actions-cell">
                    <IconButton icon={Pencil} label={t('planning.admin.editNamed', { name: location.name })} onClick={() => setEditing(location)} />
                    <IconButton icon={Trash2} label={t('planning.removeNamed', { name: location.name })} onClick={() => void remove(location)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <LocationDialog location={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={refresh} />}
    </Card>
  );
}

function LocationDialog({ location, onClose, onSaved }: { location: PlannerLocation | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [name, setName] = useState(location?.name ?? '');
  const [description, setDescription] = useState(location?.description ?? '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      if (location) await api.patch(`/api/v1/planner/locations/${location.id}`, { name, description });
      else await api.post('/api/v1/planner/locations', { name, description });
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={location ? t('planning.admin.editNamed', { name: location.name }) : t('planning.admin.newLocation')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={busy} disabled={!name.trim()} onClick={() => void save()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label={t('common.name')}>
          <Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder={t('planning.admin.locationPlaceholder')} autoFocus />
        </Field>
        <Field label={t('common.description')}>
          <Input value={description} maxLength={300} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function Teams() {
  const { t } = useI18n();
  const { can } = useAuth();
  const { data } = usePlannerOptions();
  return (
    <Card
      title={
        <>
          <Users size={15} aria-hidden="true" /> {t('planning.workload.teams')}
        </>
      }
    >
      <p className="muted small">{t('planning.admin.teamsHelp')}</p>
      <div className="planning-multi">
        {(data?.teams ?? []).map((team) => (
          <Badge key={team.id} color="blue">
            {team.name}
          </Badge>
        ))}
        {data && !data.teams.length && <span className="faint">{t('planning.admin.noTeams')}</span>}
      </div>
      {can('users.manage') && (
        <p className="small">
          <Link to="/admin/groups">{t('planning.admin.toGroups')}</Link>
        </p>
      )}
    </Card>
  );
}

/** Wochenstunden: Vorgabe für alle, abweichende Werte je Person (z. B. Teilzeit). */
function Capacity() {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ['planner', 'capacity'], queryFn: () => api.get<PlannerCapacity>('/api/v1/planner/capacity') });
  const [fallback, setFallback] = useState('');
  const [values, setValues] = useState<Record<number, string>>({});
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!data) return;
    setFallback(String(data.defaultWeeklyHours));
    setValues(Object.fromEntries(data.users.map((u) => [u.id, u.weeklyHours === null ? '' : String(u.weeklyHours)])));
  }, [data]);

  if (isLoading) return <Loading />;
  if (error || !data) return <ErrorView error={error} />;

  const parse = (value: string) => (value.trim() === '' ? null : Number(value.replace(',', '.')));
  const valid = (value: number | null) => value === null || (value >= 0 && value <= 80);
  const fallbackValue = parse(fallback);
  const changed = data.users.filter((u) => values[u.id] !== undefined && parse(values[u.id]) !== u.weeklyHours);
  const dirty = changed.length > 0 || fallbackValue !== data.defaultWeeklyHours;
  const invalid = fallbackValue === null || !valid(fallbackValue) || changed.some((u) => !valid(parse(values[u.id])));
  const needle = q.trim().toLowerCase();
  const shown = data.users.filter((u) => !needle || `${u.displayName} ${u.username}`.toLowerCase().includes(needle));

  const save = async () => {
    setBusy(true);
    try {
      await api.put('/api/v1/planner/capacity', { defaultWeeklyHours: fallbackValue, users: changed.map((u) => ({ id: u.id, weeklyHours: parse(values[u.id]) })) });
      toast.success(t('common.changesSaved'));
      await qc.invalidateQueries({ queryKey: ['planner'] });
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title={t('planning.admin.hours')}
      actions={
        <Button size="sm" variant="primary" loading={busy} disabled={!dirty || invalid} onClick={() => void save()}>
          {t('common.save')}
        </Button>
      }
    >
      <p className="muted small">{t('planning.admin.hoursHelp')}</p>
      <div className="form-grid">
        <Field label={t('planning.admin.defaultHours')}>
          <Input type="number" min={0} max={80} step={0.25} value={fallback} onChange={(e) => setFallback(e.target.value)} />
        </Field>
        <Field label={t('common.search')}>
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('planning.admin.searchPerson')} />
        </Field>
      </div>
      <ul className="capacity-list">
        {shown.map((u) => (
          <li key={u.id}>
            <Avatar user={u} size={26} />
            <span className="grow truncate">
              {u.displayName} <span className="muted small">@{u.username}</span>
            </span>
            <Input
              type="number"
              min={0}
              max={80}
              step={0.25}
              value={values[u.id] ?? ''}
              placeholder={fallback}
              aria-label={t('planning.admin.hoursOf', { name: u.displayName })}
              aria-invalid={!valid(parse(values[u.id] ?? '')) || undefined}
              onChange={(e) => setValues({ ...values, [u.id]: e.target.value })}
            />
          </li>
        ))}
      </ul>
    </Card>
  );
}
