import { useCallback, useEffect, useRef, useState } from 'react';
import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  QueryDocumentSnapshot,
  startAfter,
} from 'firebase/firestore';
import { db } from '../services/firebase';
import { onCachesCleared } from '../utils/cached';

const BATCH = 500;
const MAX_AGE_MS = 5 * 60 * 1000;

interface Loaded {
  items: Array<{ id: string }>;
  total: number;
  last?: QueryDocumentSnapshot;
  loadedAt: number;
}

const cache = new Map<string, Loaded>();
const mergeById = (known: Loaded['items'], added: Loaded['items']) => [
  ...new Map([...known, ...added].map((item) => [item.id, item])).values(),
];
onCachesCleared(() => cache.clear());

/**
 * Lista miejsc, opinii lub użytkowników, od najnowszych, po 500. Przez 5 minut powrót na stronę
 * nie czyta bazy od nowa; `refresh` wymusza odczyt. `linkedId` (z `?q=`) doczytujemy osobno,
 * jeśli nie ma go we wczytanej części.
 */
export function useCollection<T extends { id: string }>(
  name: 'places' | 'reviews' | 'users',
  linkedId = '',
) {
  const [data, setData] = useState<Loaded | undefined>(() => cache.get(name));
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);

  const store = useCallback(
    (next: Loaded) => {
      cache.set(name, next);
      setData(next);
    },
    [name],
  );

  const load = useCallback(
    async (previous?: Loaded) => {
      if (busy.current) return;
      busy.current = true;
      setLoading(true);
      setFailed(false);
      try {
        const source = collection(db, name);
        const newest = orderBy('createdAtMillis', 'desc');
        const [page, count] = await Promise.all([
          getDocs(
            previous?.last
              ? query(source, newest, startAfter(previous.last), limit(BATCH))
              : query(source, newest, limit(BATCH)),
          ),
          getCountFromServer(source),
        ]);
        store({
          items: mergeById(
            previous?.items ?? [],
            page.docs.map((d) => ({ ...d.data(), id: d.id })),
          ),
          total: count.data().count,
          last: page.docs[page.docs.length - 1] ?? previous?.last,
          loadedAt: Date.now(),
        });
      } catch (err) {
        console.error('Failed to load collection:', name, err);
        setFailed(true);
      } finally {
        busy.current = false;
        setLoading(false);
      }
    },
    [name, store],
  );

  useEffect(() => {
    const known = cache.get(name);
    if (!known || Date.now() - known.loadedAt > MAX_AGE_MS) void load();
  }, [load, name]);

  const isMissing = !!data && !!linkedId && !data.items.some((item) => item.id === linkedId);
  useEffect(() => {
    // Szukany tekst z adresu nie musi być ID, a ukośnik zmieniłby ścieżkę dokumentu.
    if (!isMissing || linkedId.includes('/')) return;
    getDoc(doc(db, name, linkedId)).then(
      (found) => {
        const known = cache.get(name);
        if (!found.exists() || !known) return;
        store({ ...known, items: mergeById(known.items, [{ ...found.data(), id: found.id }]) });
      },
      (err) => console.error('Failed to load linked item:', err),
    );
  }, [isMissing, linkedId, name, store]);

  /** Zmienia wiersz bez ponownego czytania listy; `null` go usuwa. */
  const patch = useCallback(
    (id: string, changes: Partial<T> | null) => {
      const known = cache.get(name);
      if (!known) return;
      store({
        ...known,
        total: changes ? known.total : known.total - 1,
        items: changes
          ? known.items.map((item) => (item.id === id ? { ...item, ...changes } : item))
          : known.items.filter((item) => item.id !== id),
      });
    },
    [name, store],
  );

  const refresh = useCallback(() => load(), [load]);
  const loadMore = useCallback(() => load(cache.get(name)), [load, name]);

  return {
    items: data?.items as T[] | undefined,
    total: data?.total ?? 0,
    loading,
    failed,
    patch,
    refresh,
    loadMore,
  };
}
