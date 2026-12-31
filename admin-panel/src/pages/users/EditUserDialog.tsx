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
import { deleteField, doc, updateDoc } from 'firebase/firestore';
import { callFunction } from '../../services/cloudFunctions';
import { db } from '../../services/firebase';
import { userEmails, userNames } from '../../services/lookups';
import { AppUser } from '../../types';

interface EditUserDialogProps {
  user: AppUser;
  email: string;
  isSelf: boolean;
  onClose: () => void;
  onSaved: (changes: Partial<AppUser>, email: string) => void;
}

export function EditUserDialog({ user, email, isSelf, onClose, onSaved }: EditUserDialogProps) {
  const [name, setName] = useState(user.name || '');
  const [newEmail, setNewEmail] = useState(email);
  const [role, setRole] = useState(user.role === 'admin' ? 'admin' : 'user');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  async function save() {
    setSaving(true);
    setFailed(false);
    try {
      const isAdmin = role === 'admin';
      await updateDoc(doc(db, 'users', user.id), {
        name,
        ...(!isSelf && { role: isAdmin ? 'admin' : deleteField() }),
      });
      userNames.forget(user.id);
      // E-mail zmienia funkcja, bo musi być taki sam w Firebase Auth i w profilu.
      const trimmed = newEmail.trim();
      if (trimmed && trimmed !== email) {
        await callFunction('adminUpdateUserEmail', { userId: user.id, email: trimmed });
        userEmails.forget(user.id);
      }
      onSaved(isSelf ? { name } : { name, role: isAdmin ? 'admin' : undefined }, trimmed || email);
    } catch (err) {
      console.error('Failed to save user:', err);
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onClose={saving ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Edytuj użytkownika</DialogTitle>
      <DialogContent>
        <Box display="flex" flexDirection="column" gap={2} pt={1}>
          <TextField
            label="Nazwa"
            value={name}
            onChange={(e) => setName(e.target.value)}
            size="small"
          />
          <TextField
            label="E-mail"
            type="email"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            size="small"
          />
          <FormControl size="small" disabled={isSelf}>
            <InputLabel id="role-label">Rola</InputLabel>
            <Select
              labelId="role-label"
              label="Rola"
              value={role}
              onChange={(e) => setRole(e.target.value)}
            >
              <MenuItem value="user">Użytkownik</MenuItem>
              <MenuItem value="admin">Administrator</MenuItem>
            </Select>
          </FormControl>
          {isSelf && <Alert severity="info">Nie możesz zmienić własnej roli.</Alert>}
          {failed && (
            <Alert severity="error">
              Nie udało się zapisać wszystkich zmian. Sprawdź dane i spróbuj ponownie.
            </Alert>
          )}
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={saving}>
          Anuluj
        </Button>
        <Button variant="contained" onClick={save} loading={saving}>
          Zapisz
        </Button>
      </DialogActions>
    </Dialog>
  );
}
