import { useCallback, useState } from 'react';
import { Alert, Snackbar } from '@mui/material';

/** Krótki komunikat na dole ekranu. `toast` trzeba umieścić w widoku. */
export function useToast() {
  const [state, setState] = useState<{ text: string; severity: 'success' | 'error' }>({
    text: '',
    severity: 'success',
  });
  const [open, setOpen] = useState(false);

  const showSuccess = useCallback((text: string) => {
    setState({ text, severity: 'success' });
    setOpen(true);
  }, []);

  const showError = useCallback((text: string, err?: unknown) => {
    if (err) console.error(text, err);
    setState({ text, severity: 'error' });
    setOpen(true);
  }, []);

  const toast = (
    <Snackbar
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
