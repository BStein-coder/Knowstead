import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useEditorState, type Editor } from '@tiptap/react';
import { TextSelection } from '@tiptap/pm/state';
import { Plus } from 'lucide-react';
import { useI18n } from '../i18n';

/** Größte Tabelle, die das Raster beim Einfügen anbietet. */
const MAX_COLS = 8;
const MAX_ROWS = 8;
/** Abstand der Knöpfe zur Tabelle (Mitte) und Reichweite, in der sie beim Anfahren erhalten bleiben. */
const GAP = 16;
const NEAR = 28;

/**
 * Größenwahl für neue Tabellen: ein Raster, über dem man mit der Maus oder den Pfeiltasten
 * Spalten und Zeilen aufzieht. Enter oder Klick fügt die Tabelle ein.
 */
export function TableSizePicker({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const { t } = useI18n();
  const [size, setSize] = useState({ cols: 3, rows: 3 });
  const [header, setHeader] = useState(true);
  const cells = useRef(new Map<string, HTMLButtonElement>());

  // Tastatur: der Fokus liegt gleich im Raster, Pfeiltasten ziehen die Größe auf
  useEffect(() => cells.current.get('3x3')?.focus(), []);

  const insert = (cols: number, rows: number) => {
    editor.chain().focus().insertTable({ rows, cols, withHeaderRow: header }).run();
    onClose();
  };

  const move = (cols: number, rows: number) => {
    const next = { cols: Math.min(MAX_COLS, Math.max(1, cols)), rows: Math.min(MAX_ROWS, Math.max(1, rows)) };
    setSize(next);
    cells.current.get(`${next.cols}x${next.rows}`)?.focus();
  };

  const onKey = (e: React.KeyboardEvent) => {
    const step: Record<string, [number, number]> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };
    const delta = step[e.key];
    if (!delta) return;
    e.preventDefault();
    move(size.cols + delta[0], size.rows + delta[1]);
  };

  return (
    <div className="table-picker" onMouseDown={(e) => e.target instanceof HTMLButtonElement && e.preventDefault()}>
      <div className="table-picker-title">{t('editor.tableInsert')}</div>
      <div className="table-picker-grid" role="group" aria-label={t('editor.tableInsert')} onKeyDown={onKey} style={{ gridTemplateColumns: `repeat(${MAX_COLS}, 1fr)` }}>
        {Array.from({ length: MAX_ROWS }, (_, r) =>
          Array.from({ length: MAX_COLS }, (_, c) => {
            const cols = c + 1;
            const rows = r + 1;
            const on = cols <= size.cols && rows <= size.rows;
            const current = cols === size.cols && rows === size.rows;
            return (
              <button
                key={`${cols}x${rows}`}
                ref={(el) => {
                  if (el) cells.current.set(`${cols}x${rows}`, el);
                  else cells.current.delete(`${cols}x${rows}`);
                }}
                type="button"
                className={`table-picker-cell${on ? ' on' : ''}`}
                tabIndex={current ? 0 : -1}
                aria-label={t('editor.tableSizeLabel', { cols, rows })}
                onMouseEnter={() => setSize({ cols, rows })}
                onFocus={() => setSize({ cols, rows })}
                onClick={() => insert(cols, rows)}
              />
            );
          }),
        )}
      </div>
      <div className="table-picker-foot">
        <strong aria-live="polite">{t('editor.tableSizeShort', { cols: size.cols, rows: size.rows })}</strong>
        <label className="table-picker-header">
          <input type="checkbox" checked={header} onChange={(e) => setHeader(e.target.checked)} />
          {t('editor.tableWithHeader')}
        </label>
      </div>
    </div>
  );
}

type HandleKind = 'rowBefore' | 'rowAfter' | 'colBefore' | 'colAfter';

interface Handle {
  kind: HandleKind;
  x: number;
  y: number;
}

const COMMANDS = {
  rowBefore: 'addRowBefore',
  rowAfter: 'addRowAfter',
  colBefore: 'addColumnBefore',
  colAfter: 'addColumnAfter',
} as const;

const LABEL_KEYS: Record<HandleKind, string> = {
  rowBefore: 'editor.tableAddRowBefore',
  rowAfter: 'editor.tableAddRowAfter',
  colBefore: 'editor.tableAddColBefore',
  colAfter: 'editor.tableAddColAfter',
};

/** Die Tabellenzelle, in der der Cursor steht (für Tastatur und Touch, wo es kein Überfahren gibt). */
function cellAtSelection(editor: Editor): HTMLElement | null {
  try {
    const { node } = editor.view.domAtPos(editor.state.selection.from);
    const el = node instanceof HTMLElement ? node : node.parentElement;
    const cell = el?.closest('td, th');
    return cell instanceof HTMLElement && editor.view.dom.contains(cell) ? cell : null;
  } catch {
    return null;
  }
}

/**
 * „+“-Knöpfe am Rand der Tabelle: Beim Überfahren einer Zelle erscheinen sie an ihrer rechten
 * und unteren Kante (in der ersten Spalte und Zeile auch an der linken bzw. oberen) und fügen
 * dort eine Spalte oder Zeile ein. Steht nur der Cursor in der Tabelle, gelten sie für diese Zelle.
 */
export function TableHandles({ editor }: { editor: Editor }) {
  const { t } = useI18n();
  const root = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<HTMLElement | null>(null);
  const [tick, setTick] = useState(0);
  const [handles, setHandles] = useState<Handle[]>([]);
  const target = useRef<HTMLElement | null>(null);

  const inTable = useEditorState({ editor, selector: ({ editor: e }) => e.isActive('table') && e.isEditable });
  const refresh = useCallback(() => setTick((n) => n + 1), []);

  // Zelle unter der Maus: der Rahmen um den Editor reicht, damit die Knöpfe am Tabellenrand erreichbar bleiben
  useEffect(() => {
    const frame = root.current?.parentElement;
    if (!frame) return;
    const onMove = (e: MouseEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (!el || root.current?.contains(el)) return;
      const cell = el.closest('td, th');
      if (cell instanceof HTMLElement && editor.view.dom.contains(cell)) return setHover(cell);
      // Zwischen Zelle und Knopf liegt ein Spalt: solange der Zeiger nahe an der Tabelle bleibt, behalten die Knöpfe ihre Zelle
      setHover((prev) => {
        const r = prev?.closest('table')?.getBoundingClientRect();
        return r && e.clientX >= r.left - NEAR && e.clientX <= r.right + NEAR && e.clientY >= r.top - NEAR && e.clientY <= r.bottom + NEAR ? prev : null;
      });
    };
    const onLeave = () => setHover(null);
    frame.addEventListener('mousemove', onMove);
    frame.addEventListener('mouseleave', onLeave);
    return () => {
      frame.removeEventListener('mousemove', onMove);
      frame.removeEventListener('mouseleave', onLeave);
    };
  }, [editor]);

  // Lage neu berechnen, wenn sich Inhalt, Fenstergröße oder Spaltenbreite ändern
  useEffect(() => {
    const frame = root.current?.parentElement;
    editor.on('transaction', refresh);
    window.addEventListener('resize', refresh);
    window.addEventListener('mouseup', refresh);
    const observer = typeof ResizeObserver === 'function' && frame ? new ResizeObserver(refresh) : null;
    if (observer && frame) observer.observe(frame);
    return () => {
      editor.off('transaction', refresh);
      window.removeEventListener('resize', refresh);
      window.removeEventListener('mouseup', refresh);
      observer?.disconnect();
    };
  }, [editor, refresh]);

  useLayoutEffect(() => {
    const frame = root.current;
    const cell = (hover && hover.isConnected ? hover : null) ?? (inTable ? cellAtSelection(editor) : null);
    const table = cell?.closest('table');
    if (!frame || !cell || !table || !editor.isEditable) {
      target.current = null;
      setHandles((old) => (old.length ? [] : old));
      return;
    }
    const base = frame.getBoundingClientRect();
    const c = cell.getBoundingClientRect();
    const tb = table.getBoundingClientRect();
    const scroller = table.closest('.tableWrapper')?.getBoundingClientRect() ?? tb;
    const row = cell.parentElement;
    const next: Handle[] = [];
    // Spalten-Knöpfe schweben über der Tabelle, Zeilen-Knöpfe links daneben – jeweils auf der Kante der Zelle
    const visibleX = (x: number) => x >= scroller.left - 1 && x <= scroller.right + 1;
    const colY = tb.top - GAP - base.top;
    const rowX = Math.max(14, tb.left - GAP) - base.left;
    if (visibleX(c.right)) next.push({ kind: 'colAfter', x: c.right - base.left, y: colY });
    if (!cell.previousElementSibling && visibleX(c.left)) next.push({ kind: 'colBefore', x: c.left - base.left, y: colY });
    next.push({ kind: 'rowAfter', x: rowX, y: c.bottom - base.top });
    if (row && !row.previousElementSibling) next.push({ kind: 'rowBefore', x: rowX, y: c.top - base.top });
    target.current = cell;
    setHandles(next);
  }, [hover, inTable, tick, editor]);

  const run = (kind: HandleKind) => {
    const cell = target.current;
    if (!cell) return;
    const pos = editor.view.posAtDOM(cell, 0);
    editor
      .chain()
      .focus()
      .command(({ tr }) => {
        tr.setSelection(TextSelection.near(tr.doc.resolve(pos)));
        return true;
      })[COMMANDS[kind]]()
      .run();
  };

  return (
    <div ref={root} className="table-handles">
      {handles.map((h) => (
        <button
          key={h.kind}
          type="button"
          className={`table-handle ${h.kind.startsWith('row') ? 'is-row' : 'is-col'}`}
          style={{ left: h.x, top: h.y }}
          tabIndex={-1}
          aria-label={t(LABEL_KEYS[h.kind])}
          title={t(LABEL_KEYS[h.kind])}
          // Fokus und Auswahl im Editor behalten
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => run(h.kind)}
        >
          <Plus size={13} strokeWidth={2.5} />
        </button>
      ))}
    </div>
  );
}
