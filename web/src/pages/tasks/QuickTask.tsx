import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Clock, Flag, ListPlus, UserRound, UserRoundX, X, type LucideIcon } from 'lucide-react';
import { api } from '../../api/client';
import type { Board, Task, UserRef } from '../../api/types';
import { usePage } from '../../api/hooks';
import { useI18n } from '../../i18n';
import { useAuth } from '../../lib/auth';
import { useToast } from '../../lib/toast';
import { Avatar, Button, Field, Input, Modal, Select, cx } from '../../components/ui';
import { isSelfMention, matchPeople, mentionQuery, parseQuickTask, splitSelection, type QuickPriority, type QuickTaskParse } from '../../lib/quickCapture';
import { AssigneePicker } from './TaskBasics';

/* ------------------------------ Erkennung mit Personensuche ------------------------------ */

export interface QuickChip {
  key: string;
  icon: LucideIcon;
  label: string;
  /** Hier ist noch etwas zu klären (Person unbekannt oder mehrdeutig) */
  warn?: boolean;
  /** Das erkannte Wort wieder als gewöhnlichen Text behandeln */
  undo?: { word: string; run: () => void };
  /** Bei mehreren möglichen Personen: die Auswahl */
  choices?: { users: UserRef[]; choose: (user: UserRef) => void };
}

export interface QuickDraft {
  parsed: QuickTaskParse;
  assignee: UserRef | null;
  /** Die Person ist noch nicht eindeutig: Anlegen wartet, bis sie geklärt oder die Erkennung aufgehoben ist */
  pending: boolean;
  chips: QuickChip[];
  /** Angaben für „Aufgabe anlegen“ (ohne Plan und Spalte) */
  fields: { title: string; assigneeId?: number; dueDate?: string; priority?: QuickPriority; effortHours?: number };
  /** Aufgehobene Erkennungen und gewählte Personen vergessen (nach dem Anlegen, vor der nächsten Eingabe) */
  reset: () => void;
}

/** Die angemeldete Person als Personenverweis (für „mir zugewiesen“) */
function useSelf(): UserRef | null {
  const { user } = useAuth();
  return useMemo<UserRef | null>(() => (user ? { id: user.id, username: user.username, displayName: user.displayName, avatarColor: user.avatarColor } : null), [user]);
}

function parseDay(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/**
 * Liest die Kurzschreibweise aus dem Titel und sucht die gemeinte Person. Jede Erkennung erscheint als Marke und
 * lässt sich aufheben; ist die Person unklar, bleibt das Anlegen gesperrt – es entsteht nie etwas Falsches.
 */
export function useQuickDraft(text: string, options: { defaultAssignee?: UserRef | null } = {}): QuickDraft {
  const { t, locale } = useI18n();
  const me = useSelf();
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const [picked, setPicked] = useState<{ key: string; user: UserRef } | null>(null);
  const [defaultOff, setDefaultOff] = useState(false);
  const parsed = useMemo(() => parseQuickTask(text, { dismissed }), [text, dismissed]);

  const mention = parsed.mention;
  const self = !!mention && isSelfMention(mention.name);
  const query = mention && !self ? mentionQuery(mention.name) : '';
  // Die Suche wartet einen Moment, bis nicht mehr getippt wird – und gilt erst, wenn sie zum aktuellen Kürzel passt
  const [settled, setSettled] = useState('');
  useEffect(() => {
    const id = window.setTimeout(() => setSettled(query), 150);
    return () => window.clearTimeout(id);
  }, [query]);
  const search = useQuery({
    queryKey: ['user-search', 'quick', settled],
    queryFn: () => api.get<UserRef[]>('/api/v1/users/search', { q: settled, limit: 25 }),
    enabled: settled.length > 0,
    staleTime: 30_000,
  });

  const dismiss = (word: string) => setDismissed((set) => new Set(set).add(word));

  let assignee: UserRef | null = null;
  let state: 'none' | 'wait' | 'missing' | 'choose' | 'ok' = 'none';
  let choices: UserRef[] = [];
  if (mention) {
    if (self) {
      assignee = me;
      state = me ? 'ok' : 'missing';
    } else if (settled !== query || search.isPending) {
      state = 'wait';
    } else if (search.isError) {
      state = 'missing';
    } else {
      const { exact, matches } = matchPeople(mention.name, search.data ?? []);
      if (exact) {
        assignee = exact;
        state = 'ok';
      } else if (picked && picked.key === mention.key && matches.some((u) => u.id === picked.user.id)) {
        assignee = picked.user;
        state = 'ok';
      } else if (matches.length === 1) {
        assignee = matches[0];
        state = 'ok';
      } else if (matches.length === 0) {
        state = 'missing';
      } else {
        state = 'choose';
        choices = matches.slice(0, 6);
      }
    }
  } else if (!defaultOff && options.defaultAssignee) {
    assignee = options.defaultAssignee;
  }

  const chips: QuickChip[] = [];
  const whoLabel = (u: UserRef) => (me && u.id === me.id ? t('quickTask.assignedToMe') : t('quickTask.person', { name: u.displayName }));
  if (mention) {
    const undo = { word: mention.key, run: () => dismiss(mention.key) };
    if (state === 'ok' && assignee) chips.push({ key: 'who', icon: UserRound, label: whoLabel(assignee), undo });
    else if (state === 'wait') chips.push({ key: 'who', icon: UserRound, label: t('quickTask.searching', { name: mention.name }), undo });
    else if (state === 'missing') chips.push({ key: 'who', icon: UserRoundX, label: t('quickTask.missing', { name: mention.name }), warn: true, undo });
    else if (state === 'choose') {
      chips.push({ key: 'who', icon: UserRound, label: t('quickTask.which', { name: mention.name }), warn: true, undo, choices: { users: choices, choose: (u) => setPicked({ key: mention.key, user: u }) } });
    }
  } else if (assignee) {
    chips.push({ key: 'who', icon: UserRound, label: whoLabel(assignee), undo: { word: assignee.displayName, run: () => setDefaultOff(true) } });
  }
  if (parsed.due) {
    const date = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'numeric', year: parseDay(parsed.due.date).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }).format(parseDay(parsed.due.date));
    chips.push({ key: 'due', icon: CalendarDays, label: t('quickTask.due', { date }), undo: { word: parsed.due.key, run: () => dismiss(parsed.due!.key) } });
  }
  if (parsed.priority) {
    const word = parsed.priority.key;
    chips.push({ key: 'priority', icon: Flag, label: t('quickTask.priority', { name: t(`tasks.priorities.${parsed.priority.value}`) }), undo: { word, run: () => dismiss(word) } });
  }
  if (parsed.effort) {
    const word = parsed.effort.key;
    chips.push({ key: 'effort', icon: Clock, label: t('quickTask.effort', { hours: new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(parsed.effort.hours) }), undo: { word, run: () => dismiss(word) } });
  }

  const fields: QuickDraft['fields'] = { title: parsed.title };
  if (assignee) fields.assigneeId = assignee.id;
  if (parsed.due) fields.dueDate = parsed.due.date;
  if (parsed.priority) fields.priority = parsed.priority.value;
  if (parsed.effort) fields.effortHours = parsed.effort.hours;

  const reset = () => {
    setDismissed(new Set());
    setPicked(null);
    setDefaultOff(false);
  };

  return { parsed, assignee, pending: state === 'wait' || state === 'missing' || state === 'choose', chips, fields, reset };
}

/** Die erkannten Angaben als Marken unter dem Eingabefeld */
export function QuickChips({ draft }: { draft: QuickDraft }) {
  const { t } = useI18n();
  return (
    <div className="quick-chips" role="group" aria-label={t('quickTask.quickChips')} aria-live="polite">
      {draft.chips.map((chip) => (
        <span key={chip.key} className={cx('quick-chip', chip.warn && 'is-warn')}>
          <chip.icon size={14} aria-hidden="true" />
          <span>{chip.label}</span>
          {chip.choices?.users.map((u) => (
            <button key={u.id} type="button" className="quick-choice" onClick={() => chip.choices!.choose(u)}>
              <Avatar user={u} size={16} /> {u.displayName}
            </button>
          ))}
          {chip.undo && (
            <button type="button" className="quick-undo" aria-label={t('quickTask.undo', { word: chip.undo.word })} title={t('quickTask.undo', { word: chip.undo.word })} onClick={chip.undo.run}>
              <X size={12} aria-hidden="true" />
            </button>
          )}
        </span>
      ))}
    </div>
  );
}

/* ------------------------------ Dialog ------------------------------ */

export interface QuickTaskOptions {
  /** Vorbelegung des Titels, z. B. der markierte Text einer Seite */
  text?: string;
  /** Die Seite, aus der die Aufgabe entsteht: wird (auf Wunsch) mit ihr verknüpft */
  page?: { id: number; title?: string; spaceKey: string };
  /** Ohne eigenes Kürzel ist die Aufgabe für mich (in „Meine Aufgaben“) */
  assignToMe?: boolean;
}

const BOARD_KEY = 'knowstead.quicktask.board';

function lastBoardId(): number {
  try {
    return Number(localStorage.getItem(BOARD_KEY)) || 0;
  } catch {
    return 0;
  }
}

/** Der zuletzt benutzte Plan; aus einer Seite heraus bevorzugt ein Plan im Bereich dieser Seite */
export function pickBoard(boards: readonly Board[], spaceKey?: string): number | null {
  const last = boards.find((b) => b.id === lastBoardId());
  if (spaceKey) {
    if (last?.spaceKey === spaceKey) return last.id;
    const inSpace = boards.find((b) => b.spaceKey === spaceKey);
    if (inSpace) return inSpace.id;
  }
  return last?.id ?? boards[0]?.id ?? null;
}

export function QuickTaskDialog({ options, onClose }: { options: QuickTaskOptions; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const page = options.page;
  // Aus dem Editor kommt nur die Nummer der Seite: den Titel für die Beschriftung holt der Dialog selbst (meist aus dem Zwischenspeicher)
  const loadedPage = usePage(page && !page.title ? page.id : undefined);
  const pageTitle = page?.title ?? loadedPage.data?.title ?? '';
  const seed = useMemo(() => (options.text ? splitSelection(options.text) : { title: '', notes: '' }), [options.text]);
  const [title, setTitle] = useState(seed.title);
  const me = useSelf();
  const draft = useQuickDraft(title, { defaultAssignee: options.assignToMe ? me : null });
  // Aus einer Seite heraus gibt es Person und Termin auch als Felder (markierter Text enthält ja selten Kürzel)
  const [assignee, setAssignee] = useState<UserRef | null>(null);
  const [dueDate, setDueDate] = useState('');
  const [link, setLink] = useState(true);

  const boards = useQuery({ queryKey: ['boards', 'all'], queryFn: () => api.get<{ items: Board[] }>('/api/v1/boards') });
  const editable = useMemo(() => (boards.data?.items ?? []).filter((b) => b.canEdit), [boards.data]);
  const [chosenBoard, setChosenBoard] = useState<number | null>(null);
  const boardId = chosenBoard ?? pickBoard(editable, page?.spaceKey);
  const spaces = useMemo(() => {
    const groups = new Map<string, { name: string; boards: Board[] }>();
    for (const b of editable) {
      const group = groups.get(b.spaceKey) ?? { name: b.spaceName, boards: [] };
      group.boards.push(b);
      groups.set(b.spaceKey, group);
    }
    return [...groups.entries()];
  }, [editable]);

  const canSubmit = !!boardId && !!draft.parsed.title.trim() && !draft.pending;
  const create = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = { ...draft.fields };
      if (draft.fields.assigneeId === undefined && assignee) body.assigneeId = assignee.id;
      if (draft.fields.dueDate === undefined && dueDate) body.dueDate = dueDate;
      if (page && seed.notes) body.notes = seed.notes;
      if (page && link) body.pageId = page.id;
      return api.post<Task>(`/api/v1/boards/${boardId}/tasks`, body);
    },
    onSuccess: (task) => {
      try {
        localStorage.setItem(BOARD_KEY, String(task.boardId));
      } catch {
        /* ignorieren */
      }
      void qc.invalidateQueries({ queryKey: ['board'] });
      void qc.invalidateQueries({ queryKey: ['tasks'] });
      void qc.invalidateQueries({ queryKey: ['planner'] });
      void qc.invalidateQueries({ queryKey: ['projects'] });
      void qc.invalidateQueries({ queryKey: ['me'] });
      toast.show('success', t('quickTask.created'), {
        action: { label: t('quickTask.open'), onClick: () => navigate(`/s/${encodeURIComponent(task.spaceKey)}/tasks?board=${task.boardId}&task=${task.id}`) },
      });
      onClose();
    },
    onError: (err) => toast.error(err),
  });
  const submit = () => {
    if (canSubmit && !create.isPending) create.mutate();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={page ? t('quickTask.titleFromText') : t('quickTask.title')}
      icon={ListPlus}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={create.isPending} disabled={!canSubmit} onClick={submit}>
            {t('tasks.create')}
          </Button>
        </>
      }
    >
      <form
        className="quick-task"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label={t('quickTask.what')}>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('quickTask.placeholder')} autoFocus maxLength={300} />
        </Field>
        <QuickChips draft={draft} />
        {draft.chips.length > 0 && <p className="quick-title-is faint small">{t('quickTask.titleIs', { title: draft.parsed.title })}</p>}
        <Field label={t('quickTask.plan')}>
          {boards.isLoading ? (
            <Select disabled />
          ) : editable.length === 0 ? (
            <p className="muted small">{t('quickTask.noPlan')}</p>
          ) : (
            <Select value={boardId ?? ''} onChange={(e) => setChosenBoard(Number(e.target.value))}>
              {spaces.map(([key, group]) => (
                <optgroup key={key} label={group.name}>
                  {group.boards.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
          )}
        </Field>
        {page && (
          <>
            <div className="task-form-grid">
              <Field label={t('tasks.assignee')}>
                <AssigneePicker value={draft.assignee ?? assignee} onChange={setAssignee} disabled={!!draft.assignee} />
              </Field>
              <Field label={t('tasks.due')}>
                <Input type="date" value={draft.fields.dueDate ?? dueDate} onChange={(e) => setDueDate(e.target.value)} disabled={!!draft.fields.dueDate} />
              </Field>
            </div>
            <label className="quick-link row gap-xs">
              <input type="checkbox" checked={link} onChange={(e) => setLink(e.target.checked)} />
              <span>{pageTitle ? t('quickTask.linkPage', { title: pageTitle }) : t('quickTask.linkThisPage')}</span>
            </label>
          </>
        )}
        <p className="field-help">{t('quickTask.syntax')}</p>
      </form>
    </Modal>
  );
}
