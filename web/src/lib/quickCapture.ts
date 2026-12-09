/**
 * Kurzschreibweise für neue Aufgaben: aus „Switch tauschen @anna Freitag !hoch 4h“ werden Titel, Person,
 * Fälligkeit, Priorität und Aufwand. Reine Funktionen ohne Abhängigkeiten, damit sie sich einzeln testen lassen.
 *
 * Grundsatz: lieber zu wenig erkennen als etwas Falsches. Sicher erkennbar sind Zeichen mit Vorsilbe (@, !) und
 * Zahlen mit Einheit (4h). Gewöhnliche Wörter (heute, morgen, Wochentage) erkennt die Eingabe nur ausgeschrieben –
 * die Oberfläche zeigt jede Erkennung an, und jede lässt sich wieder aufheben.
 */

export type QuickPriority = 'low' | 'normal' | 'high' | 'urgent';

export interface QuickMention {
  /** Name ohne „@“ */
  name: string;
  /** Kleingeschriebenes Wort, mit dem sich die Erkennung aufheben lässt */
  key: string;
}

export interface QuickDue {
  /** JJJJ-MM-TT */
  date: string;
  key: string;
}

export interface QuickPriorityHit {
  value: QuickPriority;
  key: string;
}

export interface QuickEffort {
  hours: number;
  key: string;
}

export interface QuickTaskParse {
  title: string;
  mention: QuickMention | null;
  due: QuickDue | null;
  priority: QuickPriorityHit | null;
  effort: QuickEffort | null;
}

export interface QuickParseOptions {
  /** Bezugstag für „morgen“, Wochentage usw. (Vorgabe: jetzt, in der Zeitzone des Geräts) */
  today?: Date;
  /** Wörter (kleingeschrieben), die der Mensch nicht als Angabe verstanden wissen will */
  dismissed?: ReadonlySet<string>;
}

const WEEKDAYS: Record<string, number> = {
  sonntag: 0,
  montag: 1,
  dienstag: 2,
  mittwoch: 3,
  donnerstag: 4,
  freitag: 5,
  samstag: 6,
  sonnabend: 6,
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

const PRIORITIES: Record<string, QuickPriority> = {
  niedrig: 'low',
  low: 'low',
  normal: 'normal',
  hoch: 'high',
  high: 'high',
  dringend: 'urgent',
  urgent: 'urgent',
};

/** Vorwörter, die zu einem Termin gehören („bis Freitag“): sie verschwinden mit ihm aus dem Titel */
const DUE_PREPOSITIONS = new Set(['am', 'bis', 'spätestens', 'zum', 'on', 'by', 'until', 'due']);
/** Vorwörter, bei denen es nicht um die Fälligkeit geht („ab Montag“): das Wort bleibt im Titel */
const NOT_DUE_PREPOSITIONS = new Set(['ab', 'from', 'since', 'nach', 'after']);

const MAX_EFFORT_HOURS = 10_000;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** JJJJ-MM-TT nach lokaler Zeit (nicht UTC: um Mitternacht wäre „heute“ sonst der falsche Tag) */
export function localIso(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function addDays(base: Date, n: number): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + n);
}

function validDate(year: number, month: number, day: number): Date | null {
  const d = new Date(year, month - 1, day);
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day ? d : null;
}

/** Ein einzelnes Wort als Datum lesen – oder `null`. */
function dateOf(word: string, today: Date): string | null {
  const w = word.toLowerCase();
  if (w === 'heute' || w === 'today') return localIso(today);
  if (w === 'morgen' || w === 'tomorrow') return localIso(addDays(today, 1));
  if (w === 'übermorgen') return localIso(addDays(today, 2));
  if (Object.prototype.hasOwnProperty.call(WEEKDAYS, w)) {
    // Der nächste solche Tag nach heute: „Freitag“ am Freitag meint den kommenden
    const diff = (WEEKDAYS[w] - today.getDay() + 7) % 7 || 7;
    return localIso(addDays(today, diff));
  }
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(w);
  if (m) {
    const d = validDate(Number(m[1]), Number(m[2]), Number(m[3]));
    return d && d >= startOfToday ? localIso(d) : null;
  }
  // 12.12. · 12.12.26 · 12.12.2026 – „2.5“ ohne Schlusspunkt ist eher eine Versionsnummer als ein Datum
  m = /^(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})?$/.exec(w);
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    if (m[3]) {
      const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
      const d = validDate(year, month, day);
      return d && d >= startOfToday ? localIso(d) : null;
    }
    const thisYear = validDate(today.getFullYear(), month, day);
    if (!thisYear) return null;
    return localIso(thisYear >= startOfToday ? thisYear : (validDate(today.getFullYear() + 1, month, day) ?? thisYear));
  }
  return null;
}

/** Aufwand: 4h · 1,5h · 2std · 30min */
function effortOf(word: string): number | null {
  const m = /^(\d+(?:[.,]\d+)?)(h|std|min)$/i.exec(word);
  if (!m) return null;
  const n = Number(m[1].replace(',', '.'));
  const hours = m[2].toLowerCase() === 'min' ? n / 60 : n;
  const rounded = Math.round(hours * 100) / 100;
  return rounded > 0 && rounded <= MAX_EFFORT_HOURS ? rounded : null;
}

/** Satzzeichen am Ende eines Wortes („Freitag,“ „@anna:“) gehören nicht zur Angabe */
function stripTrailing(word: string): string {
  return word.replace(/[,;:!?)]+$/u, '');
}

export function parseQuickTask(input: string, options: QuickParseOptions = {}): QuickTaskParse {
  const today = options.today ?? new Date();
  const dismissed = options.dismissed ?? new Set<string>();
  const kept: string[] = [];
  let mention: QuickMention | null = null;
  let due: QuickDue | null = null;
  let priority: QuickPriorityHit | null = null;
  let effort: QuickEffort | null = null;

  for (const raw of input.trim().split(/\s+/).filter(Boolean)) {
    const word = stripTrailing(raw);
    // „Freitag.“ am Satzende: der Punkt gehört nicht zum Wochentag, bei „12.12.“ aber sehr wohl zum Datum
    const candidates = [word, word.replace(/\.$/u, '')];
    let taken = false;

    if (!mention) {
      for (const c of candidates) {
        const m = /^@([\p{L}\p{N}](?:[\p{L}\p{N}._-]*[\p{L}\p{N}])?)$/u.exec(c);
        if (m && !dismissed.has(c.toLowerCase())) {
          mention = { name: m[1], key: c.toLowerCase() };
          taken = true;
          break;
        }
      }
    }
    if (!taken && !priority) {
      const m = /^!(\p{L}+)$/u.exec(word.replace(/\.$/u, ''));
      const key = word.replace(/\.$/u, '').toLowerCase();
      if (m && Object.prototype.hasOwnProperty.call(PRIORITIES, m[1].toLowerCase()) && !dismissed.has(key)) {
        priority = { value: PRIORITIES[m[1].toLowerCase()], key };
        taken = true;
      }
    }
    if (!taken && !effort) {
      for (const c of candidates) {
        const hours = effortOf(c);
        if (hours !== null && !dismissed.has(c.toLowerCase())) {
          effort = { hours, key: c.toLowerCase() };
          taken = true;
          break;
        }
      }
    }
    if (!taken && !due) {
      const previous = kept[kept.length - 1]?.toLowerCase() ?? '';
      if (!NOT_DUE_PREPOSITIONS.has(previous)) {
        for (const c of candidates) {
          const date = dateOf(c, today);
          if (date && !dismissed.has(c.toLowerCase())) {
            due = { date, key: c.toLowerCase() };
            if (DUE_PREPOSITIONS.has(previous)) kept.pop();
            taken = true;
            break;
          }
        }
      }
    }
    if (!taken) kept.push(raw);
  }

  const title = kept.join(' ');
  // Bestünde die Eingabe nur aus Angaben, wäre der Titel leer: dann zählt alles als Titel
  if (!title) return { title: input.trim(), mention: null, due: null, priority: null, effort: null };
  return { title, mention, due, priority, effort };
}

/* ------------------------------ Personen ------------------------------ */

function fold(text: string): string {
  return text.toLocaleLowerCase('de-DE');
}

/** Suchbegriff für den Server: der erste Teil des Kürzels („anna.schmidt“ → „anna“) */
export function mentionQuery(name: string): string {
  return name.split(/[._-]+/u)[0] ?? name;
}

interface Named {
  username: string;
  displayName: string;
}

/**
 * Welche Personen meint „@anna“? Der Anfang des Benutzernamens oder eines Namensteils zählt (Anna Schmidt, Hanna
 * Anders – nicht Johanna). Stimmt der Benutzername genau, ist die Sache entschieden.
 */
export function matchPeople<T extends Named>(name: string, users: readonly T[]): { exact: T | null; matches: T[] } {
  const token = fold(name);
  const spaced = token.replace(/[._-]+/gu, ' ').trim();
  const exact = users.find((u) => fold(u.username) === token) ?? null;
  const matches = users.filter((u) => {
    const display = fold(u.displayName);
    return fold(u.username).startsWith(token) || display.startsWith(spaced) || display.split(/\s+/u).some((part) => part.startsWith(token));
  });
  return { exact, matches };
}

/** Kürzel für die eigene Person */
export function isSelfMention(name: string): boolean {
  const n = fold(name);
  return n === 'ich' || n === 'me';
}

/* ------------------------------ Titel aus markiertem Text ------------------------------ */

const TITLE_FROM_TEXT = 140;

/** Titel und Beschreibung aus einem markierten Textstück: die erste Zeile als Titel, der volle Text als Beschreibung */
export function splitSelection(text: string): { title: string; notes: string } {
  const clean = text.replace(/\r\n?/g, '\n').trim();
  const firstLine = (clean.split('\n').find((line) => line.trim()) ?? '').replace(/\s+/g, ' ').trim();
  let title = firstLine;
  if (title.length > TITLE_FROM_TEXT) {
    const cut = title.slice(0, TITLE_FROM_TEXT);
    const space = cut.lastIndexOf(' ');
    title = `${(space > TITLE_FROM_TEXT / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/u, '')} …`;
  }
  // Die Beschreibung nur, wenn der Titel nicht schon alles enthält
  const notes = title === clean ? '' : clean.slice(0, 5000);
  return { title, notes };
}
