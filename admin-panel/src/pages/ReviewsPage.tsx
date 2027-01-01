import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Box,
  Card,
  IconButton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import PhotoIcon from '@mui/icons-material/PhotoOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import StarIcon from '@mui/icons-material/Star';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { ListFooter } from '../components/ListFooter';
import { PageHeader } from '../components/PageHeader';
import { SortableCell } from '../components/SortableCell';
import { TableStates } from '../components/TableStates';
import { useActionDialog } from '../hooks/useActionDialog';
import { useCollection } from '../hooks/useCollection';
import { useLazyLookup } from '../hooks/useLookup';
import { usePagination } from '../hooks/usePagination';
import { useToast } from '../hooks/useToast';
import { placeNames } from '../services/lookups';
import { reviewDeletion } from '../services/reviewDeletion';
import { Review } from '../types';
import { compareValues, formatDateTime, SortDir } from '../utils/format';
import { ReviewDialog } from './reviews/ReviewDialog';

type SortField = 'createdAtMillis' | 'authorName' | 'rating';

export default function ReviewsPage() {
  const [searchParams] = useSearchParams();
  const linkedId = searchParams.get('q') ?? '';
  const [search, setSearch] = useState(linkedId);
  const [sort, setSort] = useState<{ field: SortField; dir: SortDir }>({
    field: 'createdAtMillis',
    dir: 'desc',
  });
  const [detail, setDetail] = useState<{ id: string; editing: boolean } | null>(null);
  const { ask, actionDialog } = useActionDialog();
  const { showSuccess, toast } = useToast();

  const { items, total, loading, failed, patch, refresh, loadMore } = useCollection<Review>(
    'reviews',
    linkedId,
  );
  const { values: places, load: loadPlaces } = useLazyLookup(placeNames);
  const text = useDeferredValue(search.trim().toLowerCase());

  const filtered = useMemo(
    () =>
      (items ?? [])
        .filter(
          (r) =>
            !text ||
            `${r.comment} ${r.authorName} ${places[r.placeId] ?? ''} ${r.id}`
              .toLowerCase()
              .includes(text),
        )
        .sort((a, b) => compareValues(a[sort.field], b[sort.field], sort.dir)),
    [items, places, text, sort],
  );
  const { rows, pagination } = usePagination(filtered, text);

  // Nazwa miejsca to osobny odczyt. Wszystkie są potrzebne dopiero do szukania, a link z ID
  // (`?q=`) i tak wskazuje jedną opinię.
  const exactId = !!items?.some((r) => r.id.toLowerCase() === text);
  const placeKey = (text && !exactId ? (items ?? []) : rows).map((r) => r.placeId).join(',');
  useEffect(() => {
    void loadPlaces(placeKey.split(','));
  }, [loadPlaces, placeKey]);

  const review = detail && items?.find((r) => r.id === detail.id);

  function askDelete(target: Review) {
    ask(
      reviewDeletion(target.id, () => {
        setDetail(null);
        patch(target.id, null);
        showSuccess('Opinia usunięta.');
      }),
    );
  }

  return (
    <>
      <PageHeader
        title={items ? `Opinie (${total})` : 'Opinie'}
        actions={
          <>
            <TextField
              label="Szukaj"
              placeholder="Treść, użytkownik, miejsce lub ID"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              size="small"
              sx={{ width: 300, '& .MuiInputBase-root': { bgcolor: 'background.paper' } }}
            />
            <Tooltip title="Odśwież listę">
              <span>
                <IconButton aria-label="Odśwież listę opinii" onClick={refresh} disabled={loading}>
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
                <SortableCell field="createdAtMillis" label="Data" sort={sort} onSort={setSort} />
                <TableCell>Opinia</TableCell>
                <SortableCell field="rating" label="Ocena" sort={sort} onSort={setSort} />
                <SortableCell field="authorName" label="Użytkownik" sort={sort} onSort={setSort} />
                <TableCell>Miejsce</TableCell>
                <TableCell align="right">Akcje</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((r) => (
                <TableRow
                  key={r.id}
                  hover
                  onClick={() => setDetail({ id: r.id, editing: false })}
                  sx={{ cursor: 'pointer' }}
                >
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>
                    {formatDateTime(r.createdAtMillis)}
                  </TableCell>
                  <TableCell sx={{ maxWidth: 360 }}>
                    <Box display="flex" alignItems="center" gap={1}>
                      <Typography variant="body2" noWrap title={r.comment}>
                        {r.comment || 'Bez komentarza'}
                      </Typography>
                      {!!r.photoUrls?.length && (
                        <PhotoIcon
                          titleAccess={`Zdjęcia: ${r.photoUrls.length}`}
                          sx={{ fontSize: 18, color: 'text.secondary' }}
                        />
                      )}
                    </Box>
                  </TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>
                    <StarIcon
                      sx={{ fontSize: 16, color: '#E0A800', verticalAlign: '-3px', mr: 0.5 }}
                    />
                    {r.rating}
                  </TableCell>
                  <TableCell>{r.authorName || 'Anonim'}</TableCell>
                  <TableCell>{places[r.placeId] ?? '…'}</TableCell>
                  <TableCell
                    align="right"
                    sx={{ whiteSpace: 'nowrap' }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Tooltip title="Szczegóły">
                      <IconButton
                        aria-label={`Pokaż szczegóły opinii ${r.id}`}
                        size="small"
                        onClick={() => setDetail({ id: r.id, editing: false })}
                      >
                        <VisibilityIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Edytuj">
                      <IconButton
                        aria-label={`Edytuj opinię ${r.id}`}
                        size="small"
                        onClick={() => setDetail({ id: r.id, editing: true })}
                      >
                        <EditIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Usuń">
                      <IconButton
                        aria-label={`Usuń opinię ${r.id}`}
                        size="small"
                        color="error"
                        onClick={() => askDelete(r)}
                      >
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              ))}
              <TableStates
                columns={6}
                loading={!items}
                failed={failed && !items}
                empty={rows.length === 0}
                emptyText="Nie znaleziono opinii."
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

      {review && (
        <ReviewDialog
          key={review.id}
          review={review}
          placeName={places[review.placeId]}
          startEditing={detail.editing}
          onClose={() => setDetail(null)}
          onSaved={(changes) => {
            patch(review.id, changes);
            showSuccess('Zmiany zapisane.');
          }}
          onDelete={() => askDelete(review)}
        />
      )}
      {actionDialog}
      {toast}
    </>
  );
}
