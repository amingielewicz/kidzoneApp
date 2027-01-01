import { ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { collection, getCountFromServer, query, where } from 'firebase/firestore';
import { PendingContext } from '../hooks/usePending';
import { db } from '../services/firebase';
import { REPORT_COLLECTIONS, REPORT_KINDS, ReportKind } from '../types';

const REFRESH_MS = 2 * 60 * 1000;
const CLEARED_AT_KEY = 'kidzone:dashboard-reports-cleared-at';

function readClearedAt(): number {
  return Number(localStorage.getItem(CLEARED_AT_KEY)) || 0;
}

async function countPending(name: string, after = 0, status = 'pending'): Promise<number> {
  const pending = where('status', '==', status);
  const source = collection(db, name);
  const snapshot = await getCountFromServer(
    after ? query(source, pending, where('createdAtMillis', '>', after)) : query(source, pending),
  );
  return snapshot.data().count;
}

/**
 * Liczniki dla menu i pulpitu. Baza tylko zlicza dokumenty, bez ich pobierania,
 * a gdy karta przeglądarki jest ukryta, odświeżanie stoi.
 */
export function PendingProvider({ children }: { children: ReactNode }) {
  const [reports, setReports] = useState<Record<ReportKind, number> | null>(null);
  const [changeRequests, setChangeRequests] = useState<number | null>(null);
  const [messages, setMessages] = useState<number | null>(null);
  const [newItems, setNewItems] = useState(0);
  const [clearedAt, setClearedAt] = useState(readClearedAt);

  const refresh = useCallback(async () => {
    try {
      const [newMessages, changes, ...counts] = await Promise.all([
        countPending('contact_messages', 0, 'new'),
        countPending('place_change_requests'),
        ...REPORT_KINDS.map((kind) => countPending(REPORT_COLLECTIONS[kind])),
      ]);
      const byKind = Object.fromEntries(
        REPORT_KINDS.map((kind, i) => [kind, counts[i] ?? 0]),
      ) as Record<ReportKind, number>;
      const nonEmpty = REPORT_KINDS.filter((kind) => byKind[kind] > 0).map(
        (kind) => REPORT_COLLECTIONS[kind],
      );
      if (changes > 0) nonEmpty.push('place_change_requests');
      const fresh = clearedAt
        ? await Promise.all(nonEmpty.map((name) => countPending(name, clearedAt)))
        : [changes, ...counts];
      setMessages(newMessages);
      setChangeRequests(changes);
      setReports(byKind);
      setNewItems(fresh.reduce((sum, count) => sum + count, 0));
    } catch (err) {
      console.error('Failed to count pending items:', err);
    }
  }, [clearedAt]);

  useEffect(() => {
    let last = Date.now();
    void refresh();
    const refreshIfDue = () => {
      if (document.hidden || Date.now() - last < REFRESH_MS) return;
      last = Date.now();
      void refresh();
    };
    const timer = window.setInterval(refreshIfDue, REFRESH_MS / 4);
    document.addEventListener('visibilitychange', refreshIfDue);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfDue);
    };
  }, [refresh]);

  const clearNew = useCallback(() => {
    const now = Date.now();
    localStorage.setItem(CLEARED_AT_KEY, String(now));
    setNewItems(0);
    setClearedAt(now);
  }, []);

  const value = useMemo(
    () => ({ reports, changeRequests, messages, newItems, clearedAt, clearNew, refresh }),
    [reports, changeRequests, messages, newItems, clearedAt, clearNew, refresh],
  );

  return <PendingContext.Provider value={value}>{children}</PendingContext.Provider>;
}
