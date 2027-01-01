import { useEffect, useState } from 'react';

/** Wczytuje dane sekcji strony. `load` musi być stałą referencją (funkcja modułu lub `useCallback`). */
export function useAsync<T>(load: () => Promise<T>) {
  const [state, setState] = useState<{ data: T | null; failed: boolean }>({
    data: null,
    failed: false,
  });

  useEffect(() => {
    let active = true;
    load().then(
      (data) => active && setState({ data, failed: false }),
      (err) => {
        console.error('Failed to load data:', err);
        if (active) setState((prev) => ({ ...prev, failed: true }));
      },
    );
    return () => {
      active = false;
    };
  }, [load]);

  return state;
}
