import { useDeferredValue, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Box,
  Button,
  Card,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import EditOffIcon from '@mui/icons-material/EditOff';
import RefreshIcon from '@mui/icons-material/Refresh';
import StarIcon from '@mui/icons-material/Star';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { doc, getDoc } from 'firebase/firestore';
import { CopyId } from '../components/CopyId';
import { ListFooter } from '../components/ListFooter';
import { PageHeader } from '../components/PageHeader';
import { SortableCell } from '../components/SortableCell';
import { TableStates } from '../components/TableStates';
import { useActionDialog } from '../hooks/useActionDialog';
import { useCollection } from '../hooks/useCollection';
import { usePagination } from '../hooks/usePagination';
import { useToast } from '../hooks/useToast';
import { callFunction } from '../services/cloudFunctions';
import { db } from '../services/firebase';
import { firestoreUrl } from '../services/firebaseConsole';
import { placeNames } from '../services/lookups';
import { Place, PLACE_CATEGORY_LABELS } from '../types';
import { deleteAndVerify } from '../utils/deletion';
import { compareValues, formatDate, SortDir } from '../utils/format';
import { PlaceForm } from './places/PlaceForm';
import { PlacePhotos } from './places/PlacePhotos';
import { PlaceReviews } from './places/PlaceReviews';

type SortField = 'name' | 'averageRating' | 'reviewsCount' | 'createdAtMillis';

export default function PlacesPage() {
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get('q') || '');
  const [category, setCategory] = useState('all');
  const [sort, setSort] = useState<{ field: SortField; dir: SortDir }>({
    field: 'createdAtMillis',
    dir: 'desc',
  });
  const [detailId, setDetailId] = useState<string | null>(null);
  const [tab, setTab] = useState(0);
  const [editing, setEditing] = useState(false);
  const { ask, actionDialog } = useActionDialog();
  const { showError, showSuccess, toast } = useToast();

  const { items, total, loading, failed, patch, refresh, loadMore } = useCollection<Place>(
    'places',
    searchParams.get('q') ?? '',
  );
  const text = useDeferredValue(search.trim().toLowerCase());
  const filtered = useMemo(
    () =>
      (items ?? [])
        .filter(
          (p) =>
            (category === 'all' || p.category === category) &&
            (!text || `${p.name} ${p.address} ${p.id}`.toLowerCase().includes(text)),
        )
        .sort((a, b) => compareValues(a[sort.field], b[sort.field], sort.dir)),
    [items, category, text, sort],
  );
  const { rows, pagination } = usePagination(filtered, `${text}/${category}`);
  const detail = items?.find((p) => p.id === detailId);

  function openDetail(place: Place) {
    setTab(0);
    setEditing(false);
    setDetailId(place.id);
  }

  function askDelete(place: Place) {
    ask({
      title: `Usunąć „${place.name}”?`,
      text: 'Tego nie można cofnąć. Powód wyślemy właścicielowi miejsca.',
      confirmLabel: 'Usuń',
      color: 'error',
      needsReason: true,
      errorText: 'Nie udało się usunąć miejsca. Spróbuj ponownie.',
      action: async (reason) => {
        await deleteAndVerify(
          () => callFunction('adminDeletePlace', { placeId: place.id, reason }),
          async () => !(await getDoc(doc(db, 'places', place.id))).exists(),
        );
        placeNames.forget(place.id);
        setDetailId(null);
        patch(place.id, null);
        showSuccess('Miejsce usunięte.');
      },
    });
  }

  return (
    <>
      <PageHeader
        title={items ? `Miejsca (${total})` : 'Miejsca'}
        actions={
          <>
            <TextField
              label="Szukaj"
              placeholder="Nazwa, adres lub ID"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              size="small"
              sx={{ width: 260, '& .MuiInputBase-root': { bgcolor: 'background.paper' } }}
            />
            <FormControl size="small" sx={{ minWidth: 170 }}>
              <InputLabel id="category-label">Kategoria</InputLabel>
              <Select
                labelId="category-label"
                label="Kategoria"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                sx={{ bgcolor: 'background.paper' }}
              >
                <MenuItem value="all">Wszystkie</MenuItem>
                {Object.entries(PLACE_CATEGORY_LABELS).map(([key, label]) => (
                  <MenuItem key={key} value={key}>
                    {label}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <Tooltip title="Odśwież listę">
              <span>
                <IconButton aria-label="Odśwież listę miejsc" onClick={refresh} disabled={loading}>
                  <RefreshIcon />
                </IconButton>
              </span>
            </Tooltip>
          </>
        }
      />

      <Card>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <SortableCell field="name" label="Nazwa" sort={sort} onSort={setSort} />
                <TableCell>Kategoria</TableCell>
                <TableCell>Adres</TableCell>
                <SortableCell field="averageRating" label="Ocena" sort={sort} onSort={setSort} />
                <SortableCell field="reviewsCount" label="Opinie" sort={sort} onSort={setSort} />
                <SortableCell field="createdAtMillis" label="Dodano" sort={sort} onSort={setSort} />
                <TableCell align="right">Akcje</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((place) => (
                <TableRow
                  key={place.id}
                  hover
                  onClick={() => openDetail(place)}
                  sx={{ cursor: 'pointer' }}
                >
                  <TableCell sx={{ fontWeight: 600 }}>{place.name}</TableCell>
                  <TableCell>{PLACE_CATEGORY_LABELS[place.category] || place.category}</TableCell>
                  <TableCell sx={{ maxWidth: 300 }}>
                    <Typography variant="body2" noWrap title={place.address}>
                      {place.address || '—'}
                    </Typography>
                  </TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>
                    {place.reviewsCount > 0 ? (
                      <>
                        <StarIcon
                          sx={{ fontSize: 16, color: '#E0A800', verticalAlign: '-3px', mr: 0.5 }}
                        />
                        {place.averageRating?.toFixed(1)}
                      </>
                    ) : (
                      '—'
                    )}
                  </TableCell>
                  <TableCell>{place.reviewsCount || 0}</TableCell>
                  <TableCell>{formatDate(place.createdAtMillis)}</TableCell>
                  <TableCell
                    align="right"
                    sx={{ whiteSpace: 'nowrap' }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Tooltip title="Szczegóły">
                      <IconButton
                        aria-label={`Pokaż szczegóły miejsca ${place.name}`}
                        size="small"
                        onClick={() => openDetail(place)}
                      >
                        <VisibilityIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Usuń">
                      <IconButton
                        aria-label={`Usuń miejsce ${place.name}`}
                        size="small"
                        color="error"
                        onClick={() => askDelete(place)}
                      >
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              ))}
              <TableStates
                columns={7}
                loading={!items}
                failed={failed && !items}
                empty={rows.length === 0}
                emptyText="Nie znaleziono miejsc."
                onRetry={refresh}
              />
            </TableBody>
          </Table>
        </TableContainer>
        {pagination}
      </Card>
      <ListFooter
        loaded={items?.length ?? 0}
        total={total}
        loading={loading}
        onLoadMore={loadMore}
      />

      {detail && (
        <Dialog open onClose={() => setDetailId(null)} maxWidth="md" fullWidth>
          <DialogTitle sx={{ pb: 0 }}>
            <Box display="flex" justifyContent="space-between" alignItems="flex-start" gap={2}>
              <Box flex={1} minWidth={0} sx={{ overflowWrap: 'anywhere' }}>
                {detail.name}
                <br />
                <CopyId id={detail.id} of="miejsca" href={firestoreUrl('places', detail.id)} />
              </Box>
              {/* Edycję danych kończy „Zapisz zmiany” albo „Anuluj” w formularzu. */}
              {!(editing && tab === 0) && (
                <Tooltip title={editing ? 'Zakończ edycję' : 'Edytuj miejsce'}>
                  <IconButton
                    aria-label={editing ? 'Zakończ edycję' : 'Edytuj miejsce'}
                    onClick={() => setEditing(!editing)}
                  >
                    {editing ? <EditOffIcon /> : <EditIcon />}
                  </IconButton>
                </Tooltip>
              )}
            </Box>
          </DialogTitle>
          <Tabs
            value={tab}
            onChange={(_, next) => {
              setTab(next);
              setEditing(false);
            }}
            sx={{ px: 2 }}
          >
            <Tab label="Dane" />
            <Tab
              label={`Zdjęcia (${detail.photoUrls?.length || 0})`}
              disabled={editing && tab === 0}
            />
            <Tab label={`Opinie (${detail.reviewsCount || 0})`} disabled={editing && tab === 0} />
          </Tabs>
          <DialogContent dividers sx={{ minHeight: 320 }}>
            {tab === 0 && (
              <PlaceForm
                place={detail}
                editing={editing}
                onCancel={() => setEditing(false)}
                onError={showError}
                onSaved={(changes) => {
                  patch(detail.id, changes);
                  setEditing(false);
                  showSuccess('Zmiany zapisane.');
                }}
              />
            )}
            {tab === 1 && (
              <PlacePhotos
                place={detail}
                editing={editing}
                ask={ask}
                onError={showError}
                onChanged={(changes) => patch(detail.id, changes)}
              />
            )}
            {tab === 2 && (
              <PlaceReviews
                placeId={detail.id}
                editing={editing}
                ask={ask}
                onError={showError}
                onDeleted={() =>
                  patch(detail.id, { reviewsCount: Math.max(0, (detail.reviewsCount || 0) - 1) })
                }
              />
            )}
          </DialogContent>
          <DialogActions sx={{ px: 3, py: 2, justifyContent: 'space-between' }}>
            <Button color="error" onClick={() => askDelete(detail)}>
              Usuń miejsce
            </Button>
            <Button variant="outlined" onClick={() => setDetailId(null)}>
              Zamknij
            </Button>
          </DialogActions>
          {toast}
        </Dialog>
      )}
      {actionDialog}
      {!detail && toast}
    </>
  );
}
