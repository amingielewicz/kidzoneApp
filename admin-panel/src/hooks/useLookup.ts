import { useCallback, useEffect, useRef, useState } from 'react';

interface Lookup<T> {
  get(id: string): Promise<T>;
}

/** Dociąga dane po ID. `load` pomija te, które już są. */
export function useLazyLookup<T>(lookup: Lookup<T>) {
  const [values, setValues] = useState<Record<string, T>>({});
  const requested = useRef(new Set<string>());

  const load = useCallback(
    async (ids: string[]) => {
      const missing = [...new Set(ids)].filter((id) => id && !requested.current.has(id));
      if (missing.length === 0) return;
      missing.forEach((id) => requested.current.add(id));
      const entries = await Promise.all(
        missing.map(async (id) => {
          try {
            return [[id, await lookup.get(id)] as const];
          } catch (err) {
            console.warn('Lookup failed:', err);
            requested.current.delete(id);
            return [];
          }
        }),
      );
      setValues((prev) => ({ ...prev, ...Object.fromEntries(entries.flat()) }));
    },
    [lookup],
  );

  const set = useCallback((id: string, value: T) => {
    setValues((prev) => ({ ...prev, [id]: value }));
  }, []);

  return { values, load, set };
}

/** Dane dla podanych ID, np. wierszy widocznych na stronie tabeli. */
export function useLookup<T>(lookup: Lookup<T>, ids: string[]): Record<string, T> {
  const { values, load } = useLazyLookup(lookup);
  const key = ids.join(',');
  useEffect(() => {
    void load(key.split(','));
  }, [load, key]);
  return values;
}
