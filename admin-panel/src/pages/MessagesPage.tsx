import { useState } from 'react';
import {
  Card,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import RefreshIcon from '@mui/icons-material/Refresh';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { doc, updateDoc } from 'firebase/firestore';
import { PageHeader } from '../components/PageHeader';
import { SortableCell } from '../components/SortableCell';
import { TableStates } from '../components/TableStates';
import { useLookup } from '../hooks/useLookup';
import { MODERATION_LIMIT, useModerationList } from '../hooks/useModerationList';
import { usePagination } from '../hooks/usePagination';
import { usePending } from '../hooks/usePending';
import { useToast } from '../hooks/useToast';
import { postFunction } from '../services/cloudFunctions';
import { db } from '../services/firebase';
import { userNames } from '../services/lookups';
import { ContactMessage, MessageStatus } from '../types';
import { compareValues, formatDateTime, SortDir } from '../utils/format';
import { readBase64, ReplyDraft } from '../utils/messages';
import { MessageDialog } from './messages/MessageDialog';
import { MessageStatusChip } from './messages/MessageStatusChip';

export default function MessagesPage() {
  const [status, setStatusFilter] = useState<MessageStatus | 'all'>('new');
  const [sort, setSort] = useState<{ field: 'date'; dir: SortDir }>({ field: 'date', dir: 'desc' });
  const [detail, setDetail] = useState<ContactMessage | null>(null);
  const { refresh: refreshPending } = usePending();
  const { showError, showSuccess, toast } = useToast();

  const list = useModerationList<ContactMessage>('contact_messages', status);
  const sorted = [...(list.items ?? [])].sort((a, b) =>
    compareValues(a.createdAtMillis, b.createdAtMillis, sort.dir),
  );
  const { rows, pagination } = usePagination(sorted, status);
  const names = useLookup(
    userNames,
    rows.map((m) => m.reporterId),
  );

  async function changeStatus(message: ContactMessage, next: MessageStatus) {
    try {
      await updateDoc(doc(db, 'contact_messages', message.id), {
        status: next,
        resolvedAtMillis: next === 'done' ? Date.now() : null,
      });
      list.setStatus(message.id, next);
      setDetail(null);
      void refreshPending();
    } catch (err) {
      showError('Nie udało się zmienić statusu wiadomości. Spróbuj ponownie.', err);
    }
  }

  async function sendReply(message: ContactMessage, { text, language, files }: ReplyDraft) {
    const attachments = await Promise.all(
      files.map(async (file) => ({ name: file.name, data: await readBase64(file) })),
    );
    const response = await postFunction('adminReplyMessage', {
      messageId: message.id,
      reply: text,
      language,
      attachments,
    });
    const { saved, sentAtMillis } = (await response.json()) as {
      saved: boolean;
      sentAtMillis: number;
    };
    setDetail(null);
    if (!saved) {
      showError('Odpowiedź wysłana, ale nie zapisała się w panelu. Nie wysyłaj jej ponownie.');
      return;
    }
    list.patch(message.id, {
      status: 'done',
      replies: [
        ...(message.replies ?? []),
        { text, sentAtMillis, language, attachments: files.map((f) => f.name) },
      ],
    });
    showSuccess('Odpowiedź wysłana. Wiadomość oznaczona jako załatwiona.');
    void refreshPending();
  }

  return (
    <>
      <PageHeader
        title="Wiadomości"
        actions={
          <>
            <FormControl size="small" sx={{ minWidth: 150 }}>
              <InputLabel id="message-status">Status</InputLabel>
              <Select
                labelId="message-status"
                label="Status"
                value={status}
                onChange={(e) => setStatusFilter(e.target.value as MessageStatus | 'all')}
                sx={{ bgcolor: 'background.paper' }}
              >
                <MenuItem value="new">Nowe</MenuItem>
                <MenuItem value="done">Załatwione</MenuItem>
                <MenuItem value="all">Wszystkie</MenuItem>
              </Select>
            </FormControl>
            <Tooltip title="Odśwież listę">
              <IconButton
                aria-label="Odśwież listę wiadomości"
                onClick={() => {
                  void list.refresh();
                  void refreshPending();
                }}
              >
                <RefreshIcon />
              </IconButton>
            </Tooltip>
          </>
        }
      />

      <Card>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <SortableCell field="date" label="Data" sort={sort} onSort={setSort} />
                <TableCell>Użytkownik</TableCell>
                <TableCell>Wiadomość</TableCell>
                <TableCell>Status</TableCell>
                <TableCell align="right">Akcje</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((message) => (
                <TableRow
                  key={message.id}
                  hover
                  onClick={() => setDetail(message)}
                  sx={{ cursor: 'pointer' }}
                >
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>
                    {formatDateTime(message.createdAtMillis)}
                  </TableCell>
                  <TableCell>{names[message.reporterId] ?? '…'}</TableCell>
                  <TableCell sx={{ maxWidth: 420 }}>
                    <Typography variant="body2" fontWeight={600} noWrap>
                      {message.subject}
                    </Typography>
                    <Typography variant="body2" color="text.secondary" noWrap>
                      {message.message}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <MessageStatusChip status={message.status} />
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{ whiteSpace: 'nowrap' }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Tooltip title="Szczegóły">
                      <IconButton
                        aria-label={`Pokaż wiadomość ${message.id}`}
                        size="small"
                        onClick={() => setDetail(message)}
                      >
                        <VisibilityIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    {message.status !== 'done' && (
                      <Tooltip title="Oznacz jako załatwione">
                        <IconButton
                          aria-label={`Oznacz jako załatwioną wiadomość ${message.id}`}
                          size="small"
                          color="success"
                          onClick={() => void changeStatus(message, 'done')}
                        >
                          <CheckCircleIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              <TableStates
                columns={5}
                loading={!list.items}
                failed={list.failed}
                empty={rows.length === 0}
                emptyText={status === 'new' ? 'Brak nowych wiadomości.' : 'Brak wiadomości.'}
                onRetry={list.refresh}
              />
            </TableBody>
          </Table>
        </TableContainer>
        {pagination}
      </Card>
      {list.limited && (
        <Typography variant="body2" color="text.secondary" mt={2}>
          Pokazujemy {MODERATION_LIMIT} najnowszych.
        </Typography>
      )}

      {detail && (
        <MessageDialog
          toast={toast}
          message={detail}
          name={names[detail.reporterId]}
          onClose={() => setDetail(null)}
          onStatus={(next) => void changeStatus(detail, next)}
          onReply={(draft) => sendReply(detail, draft)}
        />
      )}
      {!detail && toast}
    </>
  );
}
