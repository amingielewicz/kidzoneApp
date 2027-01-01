import { useCallback, useEffect, useState } from 'react';
import { callFunction } from '../services/cloudFunctions';

/** Ostatnia aktywność według ID użytkownika; `null`, dopóki się nie wczyta. */
export function useUserActivity() {
  const [activity, setActivity] = useState<Record<string, number> | null>(null);
  const [failed, setFailed] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const response = await callFunction('adminUserActivity');
      setActivity(((await response.json()) as { activity: Record<string, number> }).activity);
      setFailed(false);
    } catch (err) {
      console.error('Failed to load user activity:', err);
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { activity, failed, refresh };
}
