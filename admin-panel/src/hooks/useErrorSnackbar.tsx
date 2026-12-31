import { useCallback, useState } from 'react';
import { Alert, Snackbar } from '@mui/material';

/** Komunikat o nieudanej akcji. `errorSnackbar` trzeba umieścić w widoku strony. */
export function useErrorSnackbar() {
  const [message, setMessage] = useState('');
  const [open, setOpen] = useState(false);

  const showError = useCallback((text: string, err?: unknown) => {
    if (err) console.error(text, err);
    setMessage(text);
    setOpen(true);
  }, []);

  const errorSnackbar = (
    <Snackbar
      open={open}
      autoHideDuration={8000}
      onClose={(_, reason) => reason !== 'clickaway' && setOpen(false)}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
    >
      <Alert onClose={() => setOpen(false)} severity="error" variant="filled">
        {message}
      </Alert>
    </Snackbar>
  );

  return { showError, errorSnackbar };
}
