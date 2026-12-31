import { useCallback, useState } from 'react';
import { ActionDialog, ActionOptions } from '../components/ActionDialog';

/** Okno z pytaniem przed akcją. `actionDialog` trzeba umieścić w widoku. */
export function useActionDialog() {
  const [state, setState] = useState<{ options: ActionOptions; id: number; open: boolean }>();

  const ask = useCallback((options: ActionOptions) => {
    setState((prev) => ({ options, id: (prev?.id ?? 0) + 1, open: true }));
  }, []);

  const actionDialog = state && (
    <ActionDialog
      key={state.id}
      {...state.options}
      open={state.open}
      onClose={() => setState((prev) => prev && { ...prev, open: false })}
    />
  );

  return { ask, actionDialog };
}
