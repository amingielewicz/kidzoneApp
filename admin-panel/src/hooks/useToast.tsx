import { useCallback, useState } from 'react';
import { Alert, Snackbar } from '@mui/material';

/**
 * Krótki komunikat na dole ekranu. `toast` trzeba umieścić w widoku, a przy otwartym oknie
 * wewnątrz `Dialog`: MUI ukrywa resztę strony przed czytnikiem ekranu, więc nie odczytałby go.
 */
export function useToast() {
  const [state, setState] = useState<{ id: number; text: string; severity: 'success' | 'error' }>({
    id: 0,
    text: '',
    severity: 'success',
  });
  const [open, setOpen] = useState(false);

  const showSuccess = useCallback((text: string) => {
    setState(({ id }) => ({ id: id + 1, text, severity: 'success' }));
    setOpen(true);
  }, []);

  const showError = useCallback((text: string, err?: unknown) => {
    if (err) console.error(text, err);
    setState(({ id }) => ({ id: id + 1, text, severity: 'error' }));
    setOpen(true);
  }, []);

  const toast = (
    <Snackbar
      // Nowy element za każdym razem, żeby czytnik odczytał też powtórzony błąd.
      key={state.id}
      open={open}
      autoHideDuration={state.severity === 'error' ? 8000 : 4000}
      onClose={(_, reason) => reason !== 'clickaway' && setOpen(false)}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
    >
      <Alert onClose={() => setOpen(false)} severity={state.severity} variant="filled">
        {state.text}
      </Alert>
    </Snackbar>
  );

  return { showSuccess, showError, toast };
}
