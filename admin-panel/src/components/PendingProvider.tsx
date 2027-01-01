import { ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { collection, getCountFromServer, query, where } from 'firebase/firestore';
import { PendingContext } from '../hooks/usePending';
import { db } from '../services/firebase';
import { REPORT_COLLECTIONS, REPORT_KINDS, ReportKind } from '../types';

const REFRESH_MS = 2 * 60 * 1000;

async function countPending(name: string, status = 'pending'): Promise<number> {
  const source = query(collection(db, name), where('status', '==', status));
  return (await getCountFromServer(source)).data().count;
}

/**
 * Liczniki dla menu i pulpitu. Baza tylko zlicza dokumenty, bez ich pobierania,
 * a gdy karta przeglądarki jest ukryta, odświeżanie stoi.
 */
export function PendingProvider({ children }: { children: ReactNode }) {
  const [reports, setReports] = useState<Record<ReportKind, number> | null>(null);
  const [changeRequests, setChangeRequests] = useState<number | null>(null);
  const [messages, setMessages] = useState<number | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [newMessages, changes, ...counts] = await Promise.all([
        countPending('contact_messages', 'new'),
        countPending('place_change_requests'),
        ...REPORT_KINDS.map((kind) => countPending(REPORT_COLLECTIONS[kind])),
      ]);
      const byKind = Object.fromEntries(
        REPORT_KINDS.map((kind, i) => [kind, counts[i] ?? 0]),
      ) as Record<ReportKind, number>;
      setMessages(newMessages);
      setChangeRequests(changes);
      setReports(byKind);
    } catch (err) {
      console.error('Failed to count pending items:', err);
    }
  }, []);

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

  const value = useMemo(
    () => ({ reports, changeRequests, messages, refresh }),
    [reports, changeRequests, messages, refresh],
  );

  return <PendingContext.Provider value={value}>{children}</PendingContext.Provider>;
}
