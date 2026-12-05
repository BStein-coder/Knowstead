import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { MapPin, ShieldAlert, UserPlus, Users, X } from 'lucide-react';
import { usePlannerOptions } from '../../api/hooks';
import type { LocationRef, Risk, TeamRef, UserRef } from '../../api/types';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../i18n';
import { Avatar, Badge, Field, Input, Popover, Select } from '../../components/ui';
import { useUserSearch } from '../../components/Pickers';

/**
 * Angaben der Projektplanung, die Aufgaben und Pläne teilen: Risiko, Team, Standorte und mehrere Personen.
 */

export const RISK_LEVELS = ['low', 'medium', 'high'] as const;

const RISK_COLORS: Record<Exclude<Risk, ''>, string> = { low: 'gray', medium: 'yellow', high: 'red' };

export function RiskBadge({ risk, note }: { risk: Risk; note?: string }) {
  const { t } = useI18n();
  if (!risk) return null;
  const label = t(`planning.risks.${risk}`);
  return (
    <Badge color={RISK_COLORS[risk]} title={note ? `${label}: ${note}` : label}>
      <ShieldAlert size={11} aria-hidden="true" /> {label}
    </Badge>
  );
}

export function TeamBadge({ team }: { team: TeamRef | null }) {
  const { t } = useI18n();
  if (!team) return null;
  return (
    <Badge color="blue" title={`${t('planning.team')}: ${team.name}`}>
      <Users size={11} aria-hidden="true" /> {team.name}
    </Badge>
  );
}

export function LocationBadge({ locations }: { locations: LocationRef[] }) {
  const { t } = useI18n();
  if (!locations.length) return null;
  const all = locations.map((l) => l.name).join(', ');
  return (
    <Badge color="gray" title={`${t('planning.locations')}: ${all}`}>
      <MapPin size={11} aria-hidden="true" /> {locations[0].name}
      {locations.length > 1 && ` +${locations.length - 1}`}
    </Badge>
  );
}

export function RiskFields({ risk, note, onRisk, onNote, disabled }: { risk: Risk; note: string; onRisk: (v: Risk) => void; onNote: (v: string) => void; disabled?: boolean }) {
  const { t } = useI18n();
  return (
    <>
      <Field label={t('planning.risk')}>
        <Select value={risk} onChange={(e) => onRisk(e.target.value as Risk)} disabled={disabled}>
          <option value="">{t('planning.riskNone')}</option>
          {RISK_LEVELS.map((level) => (
            <option key={level} value={level}>
              {t(`planning.risks.${level}`)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t('planning.riskNote')} className="risk-note">
        <Input value={note} maxLength={500} onChange={(e) => onNote(e.target.value)} placeholder={t('planning.riskNotePlaceholder')} disabled={disabled} />
      </Field>
    </>
  );
}

export function TeamField({ value, onChange, disabled, help }: { value: TeamRef | null; onChange: (v: TeamRef | null) => void; disabled?: boolean; help?: string }) {
  const { t } = useI18n();
  const { data } = usePlannerOptions();
  const teams = data?.teams ?? [];
  // Ein eingetragenes Team bleibt wählbar, auch wenn die Gruppe das Häkchen inzwischen verloren hat
  const list = value && !teams.some((x) => x.id === value.id) ? [value, ...teams] : teams;
  return (
    <Field label={t('planning.team')} help={help ?? (data && !list.length ? t('planning.noTeams') : undefined)}>
      <Select
        value={value ? String(value.id) : ''}
        onChange={(e) => onChange(list.find((x) => x.id === Number(e.target.value)) ?? null)}
        disabled={disabled || !list.length}
      >
        <option value="">{t('planning.teamNone')}</option>
        {list.map((team) => (
          <option key={team.id} value={team.id}>
            {team.name}
          </option>
        ))}
      </Select>
    </Field>
  );
}

export function LocationField({ value, onChange, disabled }: { value: LocationRef[]; onChange: (v: LocationRef[]) => void; disabled?: boolean }) {
  const { t } = useI18n();
  const { can } = useAuth();
  const { data } = usePlannerOptions();
  const open = (data?.locations ?? []).filter((l) => !value.some((v) => v.id === l.id));
  const none = !!data && !data.locations.length && !value.length;
  return (
    <div className="field">
      <span className="field-label" id="planning-locations">
        {t('planning.locations')}
      </span>
      <div className="field-control planning-multi" role="group" aria-labelledby="planning-locations">
        {value.map((location) => (
          <span key={location.id} className="chip">
            <MapPin size={12} aria-hidden="true" /> {location.name}
            {!disabled && (
              <button type="button" onClick={() => onChange(value.filter((v) => v.id !== location.id))} aria-label={t('planning.removeNamed', { name: location.name })}>
                <X size={12} />
              </button>
            )}
          </span>
        ))}
        {!disabled && open.length > 0 && (
          <Select
            value=""
            className="planning-add"
            aria-label={t('planning.addLocation')}
            onChange={(e) => {
              const found = open.find((l) => l.id === Number(e.target.value));
              if (found) onChange([...value, { id: found.id, name: found.name }]);
            }}
          >
            <option value="">{t('planning.addLocation')}</option>
            {open.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        )}
        {disabled && !value.length && <span className="faint">—</span>}
      </div>
      {none && !disabled && (
        <div className="field-help">
          {t('planning.noLocations')} {can('planner.manage') && <Link to="/admin/planning">{t('planning.manageLocations')}</Link>}
        </div>
      )}
    </div>
  );
}

/** Mehrere Personen (Mitwirkende, Projektverantwortliche): gewählte als Chips, darunter die Suche. */
export function PeopleField({
  label,
  value,
  onChange,
  disabled,
  exclude = [],
  placeholder,
  help,
}: {
  label: string;
  value: UserRef[];
  onChange: (v: UserRef[]) => void;
  disabled?: boolean;
  exclude?: number[];
  placeholder?: string;
  help?: string;
}) {
  const { t } = useI18n();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { data } = useUserSearch(q);
  const results = (data ?? []).filter((u) => !exclude.includes(u.id) && !value.some((v) => v.id === u.id));
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="field-control">
        {(value.length > 0 || disabled) && (
          <div className="planning-multi">
            {value.map((user) => (
              <span key={user.id} className="chip">
                <Avatar user={user} size={18} /> {user.displayName}
                {!disabled && (
                  <button type="button" onClick={() => onChange(value.filter((v) => v.id !== user.id))} aria-label={t('planning.removeNamed', { name: user.displayName })}>
                    <X size={12} />
                  </button>
                )}
              </span>
            ))}
            {disabled && !value.length && <span className="faint">—</span>}
          </div>
        )}
        {!disabled && (
          <div ref={ref}>
            <Input
              icon={UserPlus}
              value={q}
              aria-label={label}
              placeholder={placeholder ?? t('tasks.assigneePlaceholder')}
              onChange={(e) => {
                setQ(e.target.value);
                setOpen(true);
              }}
              onFocus={() => setOpen(true)}
              onKeyDown={(e) => {
                // Eingabetaste wählt den ersten Treffer – und speichert nicht das umgebende Formular
                if (e.key !== 'Enter') return;
                e.preventDefault();
                if (open && results[0]) {
                  onChange([...value, results[0]]);
                  setQ('');
                  setOpen(false);
                }
              }}
            />
            <Popover anchor={ref.current} open={open && results.length > 0} onClose={() => setOpen(false)} matchWidth>
              <div className="picker-list">
                {results.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    className="picker-item"
                    onClick={() => {
                      onChange([...value, u]);
                      setQ('');
                      setOpen(false);
                    }}
                  >
                    <Avatar user={u} size={24} />
                    <span className="grow">
                      <div>{u.displayName}</div>
                      <div className="picker-sub">@{u.username}</div>
                    </span>
                  </button>
                ))}
              </div>
            </Popover>
          </div>
        )}
      </div>
      {help && <div className="field-help">{help}</div>}
    </div>
  );
}
