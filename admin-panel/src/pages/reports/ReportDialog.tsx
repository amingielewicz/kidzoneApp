import { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Rating,
  Typography,
} from '@mui/material';
import { CopyId } from '../../components/CopyId';
import { StatusChip } from '../../components/StatusChip';
import { useLookup } from '../../hooks/useLookup';
import { placeNames, reviews, userEmails, userNames } from '../../services/lookups';
import { AnyReport, reasonLabel, ReportKind, ReportStatus } from '../../types';
import { formatDateTime } from '../../utils/format';

const TITLES: Record<ReportKind, string> = {
  place: 'Zgłoszenie miejsca',
  review: 'Zgłoszenie opinii',
  photo: 'Zgłoszenie zdjęcia',
  user: 'Zgłoszenie użytkownika',
};

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box>
      <Typography variant="caption" color="text.secondary" component="p">
        {label}
      </Typography>
      <Box sx={{ overflowWrap: 'anywhere' }}>{children}</Box>
    </Box>
  );
}

interface ReportDialogProps {
  kind: ReportKind;
  report: AnyReport;
  onClose: () => void;
  onStatus: (status: ReportStatus) => void;
}

export function ReportDialog({ kind, report, onClose, onStatus }: ReportDialogProps) {
  const review = useLookup(reviews, [report.reviewId ?? ''])[report.reviewId ?? ''];
  const placeId = report.placeId ?? review?.placeId ?? '';
  const place = useLookup(placeNames, [placeId])[placeId];
  const names = useLookup(userNames, [report.reporterId, report.reportedUserId ?? '']);
  const email = useLookup(userEmails, [report.reporterId])[report.reporterId];

  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle display="flex" justifyContent="space-between" alignItems="center">
        {TITLES[kind]}
        <StatusChip status={report.status} />
      </DialogTitle>
      <DialogContent dividers>
        <Box display="flex" flexDirection="column" gap={2}>
          {placeId && (
            <Field label="Miejsce">
              <Link to={`/places?q=${placeId}`}>{place ?? '…'}</Link>{' '}
              <CopyId id={placeId} of="miejsca" />
            </Field>
          )}
          {kind === 'review' && (
            <Field label="Opinia">
              {review === null && 'Opinia została usunięta.'}
              {review && (
                <>
                  <Box display="flex" alignItems="center" gap={1}>
                    {review.authorName || 'Anonim'}
                    <Rating value={review.rating} size="small" readOnly />
                  </Box>
                  {review.comment || 'Bez komentarza'}
                </>
              )}
            </Field>
          )}
          {kind === 'photo' && (
            <Field label="Zdjęcie">
              {report.photoUrl ? (
                <a href={report.photoUrl} target="_blank" rel="noopener noreferrer">
                  <img
                    src={report.photoUrl}
                    alt="Zgłoszone zdjęcie"
                    style={{ maxWidth: '100%', maxHeight: 320, borderRadius: 8 }}
                  />
                </a>
              ) : (
                'Zdjęcie zostało usunięte.'
              )}
            </Field>
          )}
          {report.reportedUserId && (
            <Field label="Zgłoszony użytkownik">
              <Link to={`/users?q=${report.reportedUserId}`}>
                {names[report.reportedUserId] ?? '…'}
              </Link>{' '}
              <CopyId id={report.reportedUserId} of="użytkownika" />
            </Field>
          )}
          <Field label="Powód">{reasonLabel(kind, report.reason)}</Field>
          <Field label="Komentarz">{report.comment || 'Brak'}</Field>
          <Field label="Zgłaszający">
            {names[report.reporterId] ?? '…'}
            {email && ` (${email})`}
          </Field>
          <Field label="Data">{formatDateTime(report.createdAtMillis)}</Field>
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2, flexWrap: 'wrap', gap: 1 }}>
        {report.status !== 'pending' && (
          <Button onClick={() => onStatus('pending')}>Przywróć do oczekujących</Button>
        )}
        {report.status !== 'dismissed' && (
          <Button onClick={() => onStatus('dismissed')}>Odrzuć</Button>
        )}
        {report.status !== 'resolved' && (
          <Button color="success" onClick={() => onStatus('resolved')}>
            Oznacz jako rozwiązane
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
