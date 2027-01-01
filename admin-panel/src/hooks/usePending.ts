import { createContext, useContext } from 'react';
import { ReportKind } from '../types';

export interface PendingValue {
  /** `null` do pierwszego wczytania. */
  reports: Record<ReportKind, number> | null;
  changeRequests: number | null;
  /** Wiadomości od użytkowników, których nikt jeszcze nie załatwił. */
  messages: number | null;
  /** Oczekujące zgłoszenia i propozycje zmian nowsze niż ostatnie „Wyczyść” na pulpicie. */
  newItems: number;
  clearedAt: number;
  clearNew: () => void;
  refresh: () => Promise<void>;
}

export const PendingContext = createContext<PendingValue | null>(null);

export function usePending(): PendingValue {
  const value = useContext(PendingContext);
  if (!value) throw new Error('usePending requires PendingProvider');
  return value;
}
