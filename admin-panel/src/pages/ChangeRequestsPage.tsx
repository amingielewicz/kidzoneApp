import { useState } from 'react';
import {
  Card,
  Chip,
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
import DoNotDisturbIcon from '@mui/icons-material/DoNotDisturb';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { doc, getDoc, updateDoc } from 'firebase/firestore';
import { PageHeader } from '../components/PageHeader';
import { SortableCell } from '../components/SortableCell';
import { StatusChip } from '../components/StatusChip';
import { StatusSelect } from '../components/StatusSelect';
import { TableStates } from '../components/TableStates';
import { useActionDialog } from '../hooks/useActionDialog';
import { useLinkedDetail } from '../hooks/useLinkedDetail';
import { useLookup } from '../hooks/useLookup';
import { MODERATION_LIMIT, StatusFilter, useModerationList } from '../hooks/useModerationList';
import { usePagination } from '../hooks/usePagination';
import { usePending } from '../hooks/usePending';
import { useToast } from '../hooks/useToast';
import { db } from '../services/firebase';
import { placeNames } from '../services/lookups';
import { PlaceChangeRequest, ReportStatus } from '../types';
import { fieldLabel, formatFieldValue } from '../utils/changeLabels';
import { compareValues, formatDateTime, SortDir } from '../utils/format';
import { buildPlaceUpdates } from '../utils/placeChanges';
import { UserFacingError } from '../utils/userFacingError';
import { ChangeRequestDialog } from './changeRequests/ChangeRequestDialog';

type SortField = 'createdAtMillis' | 'type';

export default function ChangeRequestsPage() {
  const [status, setStatusFilter] = useState<StatusFilter>('pending');
  const [type, setType] = useState('all');
  const [sort, setSort] = useState<{ field: SortField; dir: SortDir }>({
    field: 'createdAtMillis',
    dir: 'desc',
  });
  const [detail, setDetail] = useState<PlaceChangeRequest | null>(null);
  const { refresh: refreshPending } = usePending();
  const { ask, actionDialog } = useActionDialog();
  const { showError, showSuccess, toast } = useToast();

  const list = useModerationList<PlaceChangeRequest>('place_change_requests', status);
  useLinkedDetail(list.items, setDetail);
  const sorted = (list.items ?? [])
    .filter((r) => type === 'all' || r.type === type)
    .sort((a, b) => compareValues(a[sort.field], b[sort.field], sort.dir));
  const { rows, pagination } = usePagination(sorted, `${status}/${type}`);
  const places = useLookup(
    placeNames,
    rows.map((r) => r.placeId),
  );

  async function saveStatus(request: PlaceChangeRequest, next: ReportStatus) {
    await updateDoc(doc(db, 'place_change_requests', request.id), {
      status: next,
      resolvedAtMillis: next === 'pending' ? null : Date.now(),
    });
    list.setStatus(request.id, next);
    setDetail(null);
    void refreshPending();
  }

  async function approve(request: PlaceChangeRequest) {
    const placeRef = doc(db, 'places', request.placeId);
    if (!(await getDoc(placeRef)).exists()) {
      throw new UserFacingError('To miejsce zostało usunięte. Możesz odrzucić propozycję.');
    }
    await updateDoc(placeRef, buildPlaceUpdates(request.changes || {}));
    placeNames.forget(request.placeId);
    await saveStatus(request, 'resolved');
    showSuccess('Zmiany zapisane w miejscu.');
  }

  function askApprove(request: PlaceChangeRequest) {
    ask({
      title: 'Zatwierdzić propozycję?',
      text: 'Zmiany od razu pojawią się w aplikacji.',
      confirmLabel: 'Zatwierdź',
      color: 'success',
      errorText: 'Nie udało się zapisać zmian. Spróbuj ponownie.',
      action: () => approve(request),
    });
  }

  function askDismiss(request: PlaceChangeRequest) {
    ask({
      title: 'Odrzucić propozycję?',
      text: 'Miejsce zostanie bez zmian.',
      confirmLabel: 'Odrzuć',
      errorText: 'Nie udało się odrzucić propozycji. Spróbuj ponownie.',
      action: () => saveStatus(request, 'dismissed'),
    });
  }

  return (
    <>
      <PageHeader
        title="Propozycje zmian"
        actions={
          <>
            <StatusSelect value={status} onChange={setStatusFilter} resolvedLabel="Zatwierdzone" />
            <FormControl size="small" sx={{ minWidth: 140 }}>
              <InputLabel id="type-label">Typ</InputLabel>
              <Select
                labelId="type-label"
                label="Typ"
                value={type}
                onChange={(e) => setType(e.target.value)}
                sx={{ bgcolor: 'background.paper' }}
              >
                <MenuItem value="all">Wszystkie</MenuItem>
                <MenuItem value="EDIT">Dane</MenuItem>
                <MenuItem value="LOCATION">Lokalizacja</MenuItem>
              </Select>
            </FormControl>
          </>
        }
      />

      <Card>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <SortableCell field="createdAtMillis" label="Data" sort={sort} onSort={setSort} />
                <SortableCell field="type" label="Typ" sort={sort} onSort={setSort} />
                <TableCell>Miejsce</TableCell>
                <TableCell>Proponowane zmiany</TableCell>
                <TableCell>Status</TableCell>
                <TableCell align="right">Akcje</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((request) => {
                const summary = Object.entries(request.changes || {})
                  .map(
                    ([field, value]) => `${fieldLabel(field)}: ${formatFieldValue(field, value)}`,
                  )
                  .join(' · ');
                return (
                  <TableRow
                    key={request.id}
                    hover
                    onClick={() => setDetail(request)}
                    sx={{ cursor: 'pointer' }}
                  >
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>
                      {formatDateTime(request.createdAtMillis)}
                    </TableCell>
                    <TableCell>
                      <Chip
                        label={request.type === 'LOCATION' ? 'Lokalizacja' : 'Dane'}
                        size="small"
                      />
                    </TableCell>
                    <TableCell sx={{ fontWeight: 600 }}>{places[request.placeId] ?? '…'}</TableCell>
                    <TableCell sx={{ maxWidth: 420 }}>
                      <Typography variant="body2" noWrap title={summary}>
                        {summary || '—'}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <StatusChip status={request.status} resolvedLabel="Zatwierdzone" />
                    </TableCell>
                    <TableCell
                      align="right"
                      sx={{ whiteSpace: 'nowrap' }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Tooltip title="Szczegóły">
                        <IconButton
                          aria-label={`Pokaż szczegóły propozycji ${request.id}`}
                          size="small"
                          onClick={() => setDetail(request)}
                        >
                          <VisibilityIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      {request.status === 'pending' && (
                        <>
                          <Tooltip title="Odrzuć">
                            <IconButton
                              aria-label={`Odrzuć propozycję ${request.id}`}
                              size="small"
                              onClick={() => askDismiss(request)}
                            >
                              <DoNotDisturbIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title="Zatwierdź">
                            <IconButton
                              aria-label={`Zatwierdź propozycję ${request.id}`}
                              size="small"
                              color="success"
                              onClick={() => askApprove(request)}
                            >
                              <CheckCircleIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        </>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
              <TableStates
                columns={6}
                loading={!list.items}
                failed={list.failed}
                empty={rows.length === 0}
                emptyText="Brak propozycji zmian."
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
        <ChangeRequestDialog
          toast={toast}
          request={detail}
          onClose={() => setDetail(null)}
          onApprove={() => askApprove(detail)}
          onDismiss={() => askDismiss(detail)}
          onRestore={() =>
            saveStatus(detail, 'pending').catch((err) =>
              showError('Nie udało się przywrócić propozycji. Spróbuj ponownie.', err),
            )
          }
        />
      )}
      {actionDialog}
      {!detail && toast}
    </>
  );
}
