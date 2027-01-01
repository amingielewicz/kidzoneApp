import { useCallback } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import { doc, getDoc } from 'firebase/firestore';
import { CopyId } from '../../components/CopyId';
import { StatusChip } from '../../components/StatusChip';
import { useAsync } from '../../hooks/useAsync';
import { useLookup } from '../../hooks/useLookup';
import { db } from '../../services/firebase';
import { userEmails, userNames } from '../../services/lookups';
import { PlaceChangeRequest } from '../../types';
import { fieldLabel, formatFieldValue } from '../../utils/changeLabels';
import { formatDateTime } from '../../utils/format';
import { isAllowedChange } from '../../utils/placeChanges';

interface ChangeRequestDialogProps {
  request: PlaceChangeRequest;
  onClose: () => void;
  onApprove: () => void;
  onDismiss: () => void;
  onRestore: () => void;
}

const mapUrl = (latitude: unknown, longitude: unknown) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${latitude},${longitude}`)}`;

export function ChangeRequestDialog(props: ChangeRequestDialogProps) {
  const { request, onClose, onApprove, onDismiss, onRestore } = props;
  const { placeId, requesterId } = request;
  // Zawsze z bazy, bo porównujemy z tym, co jest w miejscu teraz.
  const place = useAsync(
    useCallback(async () => (await getDoc(doc(db, 'places', placeId))).data() ?? {}, [placeId]),
  );
  const name = useLookup(userNames, [requesterId])[requesterId];
  const email = useLookup(userEmails, [requesterId])[requesterId];
  const changes = Object.entries(request.changes || {});
  const skipped = changes.map(([field]) => field).filter((field) => !isAllowedChange(field));
  const placeGone = !!place.data && Object.keys(place.data).length === 0;
  const { latitude, longitude } = request.changes || {};
  const firebaseUrl =
    `https://console.firebase.google.com/project/${db.app.options.projectId}` +
    `/firestore/data/place_change_requests/${request.id}`;

  return (
    <Dialog open onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle display="flex" justifyContent="space-between" alignItems="center">
        {request.type === 'LOCATION' ? 'Korekta lokalizacji' : 'Propozycja zmian'}
        <StatusChip status={request.status} resolvedLabel="Zatwierdzone" />
      </DialogTitle>
      <DialogContent dividers>
        <Typography fontWeight={600} component="div">
          {placeGone ? 'Miejsce usunięte' : place.data ? String(place.data.name || '') : '…'}{' '}
          <CopyId id={placeId} of="miejsca" />
        </Typography>
        <Typography variant="body2" color="text.secondary" mb={2}>
          {name ?? '…'}
          {email && ` (${email})`} · {formatDateTime(request.createdAtMillis)}
        </Typography>

        {request.comment && (
          <Alert severity="info" icon={false} sx={{ mb: 2 }}>
            {request.comment}
          </Alert>
        )}
        {place.failed && (
          <Alert severity="warning" sx={{ mb: 2 }}>
            Nie udało się wczytać obecnych danych miejsca.
          </Alert>
        )}

        <Table size="small" sx={{ tableLayout: 'fixed', '& td': { overflowWrap: 'anywhere' } }}>
          <TableHead>
            <TableRow>
              <TableCell sx={{ width: '22%' }}>Pole</TableCell>
              <TableCell>Teraz</TableCell>
              <TableCell>Propozycja</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {changes.map(([field, value]) => (
              <TableRow key={field}>
                <TableCell>{fieldLabel(field)}</TableCell>
                <TableCell sx={{ color: 'text.secondary' }}>
                  {place.data ? formatFieldValue(field, place.data[field]) : '…'}
                </TableCell>
                <TableCell sx={{ fontWeight: 600 }}>{formatFieldValue(field, value)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>

        {skipped.length > 0 && (
          <Alert severity="warning" sx={{ mt: 2 }}>
            Tych pól nie można zmienić przez propozycję, więc zostaną pominięte:{' '}
            {skipped.join(', ')}
          </Alert>
        )}
        <Box display="flex" flexWrap="wrap" gap={1} mt={1.5}>
          {latitude !== undefined && longitude !== undefined && (
            <Button size="small" href={mapUrl(latitude, longitude)} target="_blank" rel="noopener">
              Nowe miejsce na mapie
            </Button>
          )}
          <Button size="small" href={firebaseUrl} target="_blank" rel="noopener">
            Otwórz w Firebase
          </Button>
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2, flexWrap: 'wrap', gap: 1 }}>
        {request.status !== 'pending' && (
          <Button onClick={onRestore}>Przywróć do oczekujących</Button>
        )}
        {request.status === 'pending' && <Button onClick={onDismiss}>Odrzuć</Button>}
        {request.status !== 'resolved' && (
          <Button color="success" variant="contained" onClick={onApprove} disabled={placeGone}>
            Zatwierdź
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
