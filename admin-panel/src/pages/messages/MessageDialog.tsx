import { ReactNode, useState } from 'react';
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
import { DELETED_USER } from '../../services/lookups';
import { ContactMessage, MessageStatus } from '../../types';
import { formatDateTime } from '../../utils/format';
import { canSend, ReplyDraft, replyUrl } from '../../utils/messages';
import { MessageStatusChip } from './MessageStatusChip';
import { ReplyForm } from './ReplyForm';

interface MessageDialogProps {
  message: ContactMessage;
  /** Obecna nazwa użytkownika; `undefined`, dopóki się nie wczyta. */
  name?: string;
  onClose: () => void;
  onStatus: (status: MessageStatus) => void;
  /** Odrzucona obietnica zostawia wpisaną odpowiedź w formularzu. */
  onReply: (draft: ReplyDraft) => Promise<void>;
  toast: ReactNode;
}

export function MessageDialog(props: MessageDialogProps) {
  const { message, name, onClose, onStatus, onReply, toast } = props;
  const [draft, setDraft] = useState<ReplyDraft>({ text: '', language: 'pl', files: [] });
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  // Serwer pisze tylko na adres istniejącego konta.
  const accountGone = name === DELETED_USER;
  const mailUrl = replyUrl(message);

  async function send() {
    setSending(true);
    setFailed(false);
    try {
      await onReply({ ...draft, text: draft.text.trim() });
    } catch (err) {
      console.error('Failed to send reply:', err);
      setFailed(true);
      setSending(false);
    }
  }

  return (
    <Dialog open onClose={sending ? undefined : onClose} maxWidth="sm" fullWidth>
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

        {message.replies?.map((sent) => (
          <Box
            key={sent.sentAtMillis}
            sx={{ mt: 2, p: 2, borderRadius: 2, bgcolor: 'primary.light' }}
          >
            <Typography variant="caption" color="text.secondary" component="p">
              Odpowiedź wysłana {formatDateTime(sent.sentAtMillis)}
              {sent.language === 'en' && ' · po angielsku'}
            </Typography>
            <Typography variant="body2" sx={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
              {sent.text}
            </Typography>
            {!!sent.attachments?.length && (
              <Typography
                variant="caption"
                color="text.secondary"
                component="p"
                sx={{ mt: 1, overflowWrap: 'anywhere' }}
              >
                Załączniki: {sent.attachments.join(', ')}
              </Typography>
            )}
          </Box>
        ))}

        {accountGone ? (
          <Alert severity="info" sx={{ mt: 2 }}>
            Autor usunął konto, więc odpowiedzi nie można wysłać z panelu.
          </Alert>
        ) : (
          <ReplyForm draft={draft} disabled={sending} onChange={setDraft} />
        )}
        {failed && (
          <Alert severity="error" sx={{ mt: 2 }}>
            Nie udało się potwierdzić wysłania. Sprawdź folder Wysłane, zanim spróbujesz ponownie.
          </Alert>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2, flexWrap: 'wrap', gap: 1 }}>
        {accountGone ? (
          mailUrl && <Button href={mailUrl}>Napisz z własnej poczty</Button>
        ) : (
          <Button
            variant="contained"
            onClick={() => void send()}
            loading={sending}
            disabled={!canSend(draft)}
          >
            Wyślij odpowiedź
          </Button>
        )}
        {message.status === 'done' ? (
          <Button disabled={sending} onClick={() => onStatus('new')}>
            Przywróć do nowych
          </Button>
        ) : (
          <Button color="success" disabled={sending} onClick={() => onStatus('done')}>
            Oznacz jako załatwione
          </Button>
        )}
        <Box flexGrow={1} />
        <Button variant="outlined" disabled={sending} onClick={onClose}>
          Zamknij
        </Button>
      </DialogActions>
      {toast}
    </Dialog>
  );
}
