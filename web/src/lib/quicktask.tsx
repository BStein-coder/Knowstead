import { Suspense, createContext, lazy, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { QuickTaskOptions } from '../pages/tasks/QuickTask';
import { useAuth } from './auth';

// Der Dialog lädt erst, wenn er gebraucht wird – die Anwendung startet nicht langsamer
const QuickTaskDialog = lazy(() => import('../pages/tasks/QuickTask').then((m) => ({ default: m.QuickTaskDialog })));

interface QuickTaskApi {
  /** „Neue Aufgabe“ von überall: öffnet die Schnellerfassung (leer oder mit Vorgaben) */
  open: (options?: QuickTaskOptions) => void;
}

const QuickTaskContext = createContext<QuickTaskApi | null>(null);

export function QuickTaskProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [options, setOptions] = useState<QuickTaskOptions | null>(null);
  const open = useCallback((next: QuickTaskOptions = {}) => setOptions(next), []);
  const api = useMemo(() => ({ open }), [open]);
  return (
    <QuickTaskContext.Provider value={user ? api : null}>
      {children}
      {options && user && (
        <Suspense fallback={null}>
          <QuickTaskDialog options={options} onClose={() => setOptions(null)} />
        </Suspense>
      )}
    </QuickTaskContext.Provider>
  );
}

/** `null`, wenn niemand angemeldet ist (oder außerhalb der Anwendungsoberfläche): dann gibt es nichts anzubieten */
export function useQuickTask(): QuickTaskApi | null {
  return useContext(QuickTaskContext);
}
