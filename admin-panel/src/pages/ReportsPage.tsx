import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Box,
  Card,
  IconButton,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  Tooltip,
  Typography,
} from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import DeleteIcon from '@mui/icons-material/Delete';
import DoNotDisturbIcon from '@mui/icons-material/DoNotDisturb';
import PersonSearchIcon from '@mui/icons-material/PersonSearch';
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
import { callFunction } from '../services/cloudFunctions';
import { db } from '../services/firebase';
import { placeNames, reviews, userNames } from '../services/lookups';
import {
  AnyReport,
  reasonLabel,
  REPORT_COLLECTIONS,
  REPORT_KINDS,
  ReportKind,
  ReportStatus,
} from '../types';
import { deleteAndVerify } from '../utils/deletion';
import { compareValues, formatDateTime, SortDir } from '../utils/format';
import { ReportDialog } from './reports/ReportDialog';
import { ReportSubject } from './reports/ReportSubject';

const TABS: Record<ReportKind, string> = {
  place: 'Miejsca',
  review: 'Opinie',
  photo: 'Zdjęcia',
  user: 'Użytkownicy',
};

/** Co usuwa administrator. Użytkownika nie usuwa się stąd, tylko na jego stronie. */
const DELETE_LABELS: Record<ReportKind, string | null> = {
  place: 'Usuń miejsce',
  review: 'Usuń opinię',
  photo: 'Usuń zdjęcie',
  user: null,
};

const exists = async (collectionName: string, id: string) =>
  (await getDoc(doc(db, collectionName, id))).exists();

export default function ReportsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const kind = REPORT_KINDS[Number(searchParams.get('tab'))] ?? 'place';
  const [status, setStatusFilter] = useState<StatusFilter>('pending');
  const [sort, setSort] = useState<{ field: 'date'; dir: SortDir }>({ field: 'date', dir: 'desc' });
  const [detail, setDetail] = useState<AnyReport | null>(null);
  const { reports: pending, refresh: refreshPending } = usePending();
  const { ask, actionDialog } = useActionDialog();
  const { showError, toast } = useToast();

  const list = useModerationList<AnyReport>(REPORT_COLLECTIONS[kind], status);
  useLinkedDetail(list.items, setDetail);
  const sorted = [...(list.items ?? [])].sort((a, b) =>
    compareValues(a.createdAtMillis, b.createdAtMillis, sort.dir),
  );
  const { rows, pagination } = usePagination(sorted, `${kind}/${status}`);
  const ids = (pick: (report: AnyReport) => string | undefined) =>
    rows.map((report) => pick(report) ?? '');
  const places = useLookup(
    placeNames,
    ids((r) => r.placeId),
  );
  const users = useLookup(
    userNames,
    ids((r) => r.reportedUserId),
  );
  const reviewsById = useLookup(
    reviews,
    ids((r) => r.reviewId),
  );

  async function saveStatus(report: AnyReport, next: ReportStatus) {
    await updateDoc(doc(db, REPORT_COLLECTIONS[kind], report.id), {
      status: next,
      resolvedAtMillis: next === 'pending' ? null : Date.now(),
    });
    list.setStatus(report.id, next);
    void refreshPending();
  }

  async function changeStatus(report: AnyReport, next: ReportStatus) {
    try {
      await saveStatus(report, next);
      setDetail(null);
    } catch (err) {
      showError('Nie udało się zmienić statusu zgłoszenia. Spróbuj ponownie.', err);
    }
  }

  async function deleteContent(report: AnyReport, reason: string) {
    if (kind === 'photo') {
      // Funkcja sama oznacza zgłoszenie jako rozwiązane, gdy usunie zdjęcie.
      const reportRef = doc(db, REPORT_COLLECTIONS.photo, report.id);
      await deleteAndVerify(
        () => callFunction('adminDeletePhoto', { reportId: report.id, reason }),
        async () => (await getDoc(reportRef)).data()?.status === 'resolved',
      );
      list.setStatus(report.id, 'resolved');
      void refreshPending();
      return;
    }
    if (report.placeId) {
      const placeId = report.placeId;
      await deleteAndVerify(
        () => callFunction('adminDeletePlace', { placeId, reason }),
        async () => !(await exists('places', placeId)),
      );
      placeNames.forget(placeId);
    } else if (report.reviewId) {
      const reviewId = report.reviewId;
      await deleteAndVerify(
        () => callFunction('adminDeleteReview', { reviewId, reason }),
        async () => !(await exists('reviews', reviewId)),
      );
      reviews.forget(reviewId);
    }
    await saveStatus(report, 'resolved');
  }

  const deleteLabel = DELETE_LABELS[kind];

  function askDelete(report: AnyReport) {
    ask({
      title: `${deleteLabel}?`,
      text: 'Tego nie można cofnąć. Powód wyślemy autorowi e-mailem.',
      confirmLabel: 'Usuń',
      color: 'error',
      needsReason: true,
      errorText: 'Nie udało się usunąć treści. Zgłoszenie nadal oczekuje.',
      action: (reason) => deleteContent(report, reason),
    });
  }

  function askDismiss(report: AnyReport) {
    ask({
      title: 'Odrzucić zgłoszenie?',
      text: 'Zgłoszona treść zostanie bez zmian.',
      confirmLabel: 'Odrzuć',
      errorText: 'Nie udało się odrzucić zgłoszenia. Spróbuj ponownie.',
      action: () => saveStatus(report, 'dismissed'),
    });
  }

  return (
    <>
      <PageHeader
        title="Zgłoszenia"
        actions={
          <StatusSelect value={status} onChange={setStatusFilter} resolvedLabel="Rozwiązane" />
        }
      />

      <Card>
        <Tabs
          value={REPORT_KINDS.indexOf(kind)}
          onChange={(_, tab) => setSearchParams({ tab: String(tab) }, { replace: true })}
          variant="scrollable"
          allowScrollButtonsMobile
          sx={{ px: 1, borderBottom: 1, borderColor: 'divider' }}
        >
          {REPORT_KINDS.map((k) => (
            <Tab key={k} label={pending?.[k] ? `${TABS[k]} (${pending[k]})` : TABS[k]} />
          ))}
        </Tabs>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <SortableCell field="date" label="Data" sort={sort} onSort={setSort} />
                <TableCell>Czego dotyczy</TableCell>
                <TableCell>Powód</TableCell>
                <TableCell>Komentarz</TableCell>
                <TableCell>Status</TableCell>
                <TableCell align="right">Akcje</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((report) => {
                const photoGone = kind === 'photo' && !report.photoUrl;
                return (
                  <TableRow
                    key={report.id}
                    hover
                    onClick={() => setDetail(report)}
                    sx={{ cursor: 'pointer' }}
                  >
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>
                      {formatDateTime(report.createdAtMillis)}
                    </TableCell>
                    <TableCell>
                      <ReportSubject
                        kind={kind}
                        report={report}
                        name={
                          kind === 'user'
                            ? users[report.reportedUserId ?? '']
                            : places[report.placeId ?? '']
                        }
                        review={reviewsById[report.reviewId ?? '']}
                      />
                    </TableCell>
                    <TableCell>{reasonLabel(kind, report.reason)}</TableCell>
                    <TableCell sx={{ maxWidth: 260 }}>
                      <Typography variant="body2" noWrap title={report.comment}>
                        {report.comment || '—'}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <StatusChip status={report.status} />
                    </TableCell>
                    <TableCell
                      align="right"
                      sx={{ whiteSpace: 'nowrap' }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Tooltip title="Szczegóły">
                        <IconButton
                          aria-label={`Pokaż szczegóły zgłoszenia ${report.id}`}
                          size="small"
                          onClick={() => setDetail(report)}
                        >
                          <VisibilityIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      {kind === 'user' && (
                        <Tooltip title="Pokaż użytkownika">
                          <IconButton
                            aria-label={`Pokaż zgłoszonego użytkownika ${report.reportedUserId}`}
                            size="small"
                            onClick={() => navigate(`/users?q=${report.reportedUserId}`)}
                          >
                            <PersonSearchIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      )}
                      {report.status === 'pending' && (
                        <>
                          {(!deleteLabel || photoGone) && (
                            <Tooltip title="Oznacz jako rozwiązane">
                              <IconButton
                                aria-label={`Oznacz jako rozwiązane zgłoszenie ${report.id}`}
                                size="small"
                                color="success"
                                onClick={() => changeStatus(report, 'resolved')}
                              >
                                <CheckCircleIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          )}
                          <Tooltip title="Odrzuć zgłoszenie">
                            <IconButton
                              aria-label={`Odrzuć zgłoszenie ${report.id}`}
                              size="small"
                              onClick={() => askDismiss(report)}
                            >
                              <DoNotDisturbIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                          {deleteLabel && !photoGone && (
                            <Tooltip title={deleteLabel}>
                              <IconButton
                                aria-label={`${deleteLabel} ze zgłoszenia ${report.id}`}
                                size="small"
                                color="error"
                                onClick={() => askDelete(report)}
                              >
                                <DeleteIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          )}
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
                emptyText="Brak zgłoszeń."
                onRetry={list.refresh}
              />
            </TableBody>
          </Table>
        </TableContainer>
        {pagination}
      </Card>
      {list.limited && (
        <Box mt={2}>
          <Typography variant="body2" color="text.secondary">
            Pokazujemy {MODERATION_LIMIT} najnowszych.
          </Typography>
        </Box>
      )}

      {detail && (
        <ReportDialog
          toast={toast}
          kind={kind}
          report={detail}
          onClose={() => setDetail(null)}
          onStatus={(next) => changeStatus(detail, next)}
        />
      )}
      {actionDialog}
      {!detail && toast}
    </>
  );
}
