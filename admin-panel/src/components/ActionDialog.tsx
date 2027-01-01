import { ReactNode, useState } from 'react';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  TextField,
  Typography,
} from '@mui/material';
import { UserFacingError } from '../utils/userFacingError';

export interface ActionOptions {
  title: string;
  text: ReactNode;
  confirmLabel: string;
  color?: 'primary' | 'error' | 'success';
  /** Gdy ustawione, trzeba podać powód; trafia on do `action`. */
  needsReason?: boolean;
  reasonMaxLength?: number;
  errorText: string;
  action: (reason: string) => Promise<void>;
}

interface ActionDialogProps extends ActionOptions {
  open: boolean;
  onClose: () => void;
}

/** Zamyka się dopiero po udanej akcji, a błąd pokazuje w środku. */
export function ActionDialog(props: ActionDialogProps) {
  const { open, title, text, confirmLabel, color = 'primary', needsReason, onClose } = props;
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run() {
    setBusy(true);
    setError('');
    try {
      await props.action(reason.trim());
      onClose();
    } catch (err) {
      console.error(props.errorText, err);
      setError(err instanceof UserFacingError ? err.message : props.errorText);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary">
          {text}
        </Typography>
        {needsReason && (
          <TextField
            autoFocus
            fullWidth
            multiline
            rows={3}
            label="Powód"
            value={reason}
            slotProps={{ htmlInput: { maxLength: props.reasonMaxLength } }}
            onChange={(e) => setReason(e.target.value)}
            sx={{ mt: 2 }}
          />
        )}
        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={busy}>
          Anuluj
        </Button>
        <Button
          variant="contained"
          color={color}
          autoFocus={!needsReason}
          loading={busy}
          disabled={needsReason && !reason.trim()}
          onClick={run}
        >
          {confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
