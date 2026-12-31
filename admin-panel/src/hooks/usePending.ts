import { createContext, useContext } from 'react';
import { ReportKind } from '../types';

export interface PendingValue {
  /** `null` do pierwszego wczytania. */
  reports: Record<ReportKind, number> | null;
  changeRequests: number | null;
  /** Oczekujące zgłoszenia nowsze niż ostatnie „Wyczyść” na pulpicie. */
  newReports: number;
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
