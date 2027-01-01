import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Typography,
} from '@mui/material';
import { CopyId } from '../../components/CopyId';
import { UserLink } from '../../components/UserLink';
import { firestoreUrl } from '../../services/firebaseConsole';
import { ContactMessage, MessageStatus } from '../../types';
import { formatDateTime } from '../../utils/format';
import { replyUrl } from '../../utils/messages';
import { MessageStatusChip } from './MessageStatusChip';

interface MessageDialogProps {
  message: ContactMessage;
  /** Obecna nazwa użytkownika; `undefined`, dopóki się nie wczyta. */
  name?: string;
  onClose: () => void;
  onStatus: (status: MessageStatus) => void;
}

export function MessageDialog({ message, name, onClose, onStatus }: MessageDialogProps) {
  const reply = replyUrl(message);
  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle display="flex" justifyContent="space-between" alignItems="center" gap={2}>
        <Box component="span" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
          {message.subject}
        </Box>
        <MessageStatusChip status={message.status} />
      </DialogTitle>
      <DialogContent dividers>
        <Typography variant="body2" color="text.secondary" component="div" mb={2}>
          <UserLink id={message.reporterId} name={name} />
          {message.reporterEmail && ` (${message.reporterEmail})`} ·{' '}
          {formatDateTime(message.createdAtMillis)}
          <CopyId
            id={message.id}
            of="wiadomości"
            href={firestoreUrl('contact_messages', message.id)}
          />
        </Typography>
        <Typography sx={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
          {message.message}
        </Typography>
        {message.emailStatus === 'failed' && (
          <Alert severity="warning" sx={{ mt: 2 }}>
            Powiadomienie e-mail o tej wiadomości nie dotarło. Widać ją tylko tutaj.
          </Alert>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2, flexWrap: 'wrap', gap: 1 }}>
        {reply && (
          <Button variant="contained" href={reply}>
            Odpowiedz e-mailem
          </Button>
        )}
        {message.status === 'done' ? (
          <Button onClick={() => onStatus('new')}>Przywróć do nowych</Button>
        ) : (
          <Button color="success" onClick={() => onStatus('done')}>
            Oznacz jako załatwione
          </Button>
        )}
        <Box flexGrow={1} />
        <Button variant="outlined" onClick={onClose}>
          Zamknij
        </Button>
      </DialogActions>
    </Dialog>
  );
}
