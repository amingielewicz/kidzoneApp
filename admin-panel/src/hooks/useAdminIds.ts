import { useCallback, useEffect, useState } from 'react';
import { getAdminIds } from '../services/userRole';

/** ID administratorów z `user_roles`; `null`, dopóki się nie wczytają. */
export function useAdminIds() {
  const [ids, setIds] = useState<ReadonlySet<string> | null>(null);
  const [failed, setFailed] = useState(false);

  const refresh = useCallback(
    () =>
      getAdminIds().then(
        (loaded) => {
          setIds(loaded);
          setFailed(false);
        },
        (err) => {
          console.error('Failed to load admin roles:', err);
          setFailed(true);
        },
      ),
    [],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const set = useCallback((id: string, isAdmin: boolean) => {
    setIds((current) => {
      const next = new Set(current);
      if (isAdmin) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  return { ids, failed, refresh, set };
}
