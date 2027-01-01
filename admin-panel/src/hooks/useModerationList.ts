import { useCallback, useEffect, useRef, useState } from 'react';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from '../services/firebase';
import { ReportStatus } from '../types';

export const MODERATION_LIMIT = 200;

export type StatusFilter = ReportStatus | 'all';

/** Zgłoszenia, propozycje lub wiadomości o wybranym statusie, najwyżej 200 najnowszych. */
export function useModerationList<T extends { id: string; status: string }>(
  name: string,
  status: T['status'] | 'all',
) {
  const [state, setState] = useState<{ key: string; items: T[] }>({ key: '', items: [] });
  const [failed, setFailed] = useState(false);
  const request = useRef(0);
  const key = `${name}/${status}`;

  const refresh = useCallback(async () => {
    const current = ++request.current;
    setFailed(false);
    try {
      const newest = [orderBy('createdAtMillis', 'desc'), limit(MODERATION_LIMIT)];
      const snapshot = await getDocs(
        status === 'all'
          ? query(collection(db, name), ...newest)
          : query(collection(db, name), where('status', '==', status), ...newest),
      );
      // Odpowiedź dla poprzedniej zakładki lub filtra pomijamy.
      if (current !== request.current) return;
      setState({
        key: `${name}/${status}`,
        items: snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as T),
      });
    } catch (err) {
      console.error('Failed to load:', name, err);
      if (current === request.current) setFailed(true);
    }
  }, [name, status]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const patch = useCallback((id: string, changes: Partial<T>) => {
    setState((prev) => ({
      ...prev,
      items: prev.items.map((item) => (item.id === id ? { ...item, ...changes } : item)),
    }));
  }, []);

  const setStatus = useCallback(
    (id: string, next: T['status']) => patch(id, { status: next } as Partial<T>),
    [patch],
  );

  const loaded = state.key === key;
  return {
    items: loaded ? state.items.filter((i) => status === 'all' || i.status === status) : undefined,
    limited: loaded && state.items.length === MODERATION_LIMIT,
    failed,
    refresh,
    setStatus,
    patch,
  };
}
