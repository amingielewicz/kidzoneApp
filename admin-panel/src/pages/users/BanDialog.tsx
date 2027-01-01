import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  TextField,
} from '@mui/material';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { AppUser } from '../../types';
import { formatDateTime } from '../../utils/format';

const DAY_MS = 24 * 60 * 60 * 1000;
const PERMANENT = -1;
const DEFAULT_REASON = 'Naruszenie regulaminu';

interface BanDialogProps {
  user: AppUser;
  onClose: () => void;
  onSaved: (changes: Partial<AppUser>) => void;
}

export function BanDialog({ user, onClose, onSaved }: BanDialogProps) {
  const [days, setDays] = useState(7);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const permanent = days === PERMANENT;

  async function save() {
    setSaving(true);
    setFailed(false);
    try {
      const changes = {
        bannedUntilMillis: permanent ? PERMANENT : Date.now() + days * DAY_MS,
        banReason: reason.trim() || DEFAULT_REASON,
      };
      await updateDoc(doc(db, 'users', user.id), changes);
      onSaved(changes);
    } catch (err) {
      console.error('Failed to ban user:', err);
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onClose={saving ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Zablokuj: {user.name || 'użytkownik bez nazwy'}</DialogTitle>
      <DialogContent>
        <Box display="flex" flexDirection="column" gap={2} pt={1}>
          <FormControl size="small">
            <InputLabel id="ban-label">Czas trwania</InputLabel>
            <Select
              labelId="ban-label"
              label="Czas trwania"
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
            >
              {[1, 3, 7, 14, 30, 90, 365].map((value) => (
                <MenuItem key={value} value={value}>
                  {value === 1 ? '1 dzień' : `${value} dni`}
                </MenuItem>
              ))}
              <MenuItem value={PERMANENT}>Na stałe</MenuItem>
            </Select>
          </FormControl>
          <TextField
            label="Powód"
            placeholder={DEFAULT_REASON}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            size="small"
          />
          <Alert severity="warning">
            {permanent
              ? 'Blokada nie wygaśnie sama.'
              : `Blokada wygaśnie ${formatDateTime(Date.now() + days * DAY_MS)}.`}{' '}
            Użytkownik dostanie powiadomienie z powodem.
          </Alert>
          {failed && (
            <Alert severity="error">Nie udało się zablokować użytkownika. Spróbuj ponownie.</Alert>
          )}
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={saving}>
          Anuluj
        </Button>
        <Button variant="contained" color="error" onClick={save} loading={saving}>
          Zablokuj
        </Button>
      </DialogActions>
    </Dialog>
  );
}
