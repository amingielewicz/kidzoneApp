import { ReactNode, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Avatar,
  Box,
  Button,
  Card,
  CardActionArea,
  Chip,
  List,
  ListItemAvatar,
  ListItemButton,
  ListItemText,
  Rating,
  Skeleton,
  Typography,
} from '@mui/material';
import PlaceIcon from '@mui/icons-material/Place';
import ReviewsIcon from '@mui/icons-material/RateReview';
import PeopleIcon from '@mui/icons-material/People';
import ReportIcon from '@mui/icons-material/Report';
import EditNoteIcon from '@mui/icons-material/EditNote';
import {
  collection,
  getCountFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { PageHeader } from '../components/PageHeader';
import { useAsync } from '../hooks/useAsync';
import { usePending } from '../hooks/usePending';
import { db } from '../services/firebase';
import {
  AnyReport,
  AppUser,
  Place,
  PlaceChangeRequest,
  reasonLabel,
  REPORT_COLLECTIONS,
  REPORT_KINDS,
  ReportKind,
  Review,
} from '../types';
import { fieldLabel } from '../utils/changeLabels';
import { formatDate, formatDateTime } from '../utils/format';

const KIND_LABELS: Record<ReportKind, string> = {
  place: 'Miejsce',
  review: 'Opinia',
  photo: 'Zdjęcie',
  user: 'Użytkownik',
};

async function loadTotals() {
  const [places, reviews, users] = await Promise.all(
    ['places', 'reviews', 'users'].map(
      async (name) => (await getCountFromServer(collection(db, name))).data().count,
    ),
  );
  return { places, reviews, users };
}

async function loadNewest<T>(name: string): Promise<T[]> {
  const newest = query(collection(db, name), orderBy('createdAtMillis', 'desc'), limit(5));
  return (await getDocs(newest)).docs.map((d) => ({ ...d.data(), id: d.id }) as T);
}
const loadNewUsers = () => loadNewest<AppUser>('users');
const loadNewPlaces = () => loadNewest<Place>('places');
const loadNewReviews = () => loadNewest<Review>('reviews');

/** Osobne zapytania, bo blokada bezterminowa ma wartość -1. */
async function loadBlockedUsers(): Promise<AppUser[]> {
  const users = collection(db, 'users');
  const [permanent, temporary] = await Promise.all([
    getDocs(query(users, where('bannedUntilMillis', '==', -1))),
    getDocs(
      query(users, where('bannedUntilMillis', '>', Date.now()), orderBy('bannedUntilMillis')),
    ),
  ]);
  return [...permanent.docs, ...temporary.docs].map((d) => ({ ...d.data(), id: d.id }) as AppUser);
}

async function loadPending<T>(name: string, after: number): Promise<T[]> {
  const snapshot = await getDocs(
    query(
      collection(db, name),
      where('status', '==', 'pending'),
      where('createdAtMillis', '>', after),
      orderBy('createdAtMillis', 'desc'),
      limit(5),
    ),
  );
  return snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as T);
}

/** Wspólny wiersz dla zgłoszenia i propozycji zmian. */
interface NewItem {
  title: string;
  label: string;
  comment?: string;
  createdAtMillis: number;
  to: string;
}

async function loadNewReports(kind: ReportKind, after: number): Promise<NewItem[]> {
  const reports = await loadPending<AnyReport>(REPORT_COLLECTIONS[kind], after);
  return reports.map((r) => ({
    title: reasonLabel(kind, r.reason),
    label: KIND_LABELS[kind],
    comment: r.comment,
    createdAtMillis: r.createdAtMillis,
    to: `/reports?tab=${REPORT_KINDS.indexOf(kind)}&id=${r.id}`,
  }));
}

async function loadNewChangeRequests(after: number): Promise<NewItem[]> {
  const requests = await loadPending<PlaceChangeRequest>('place_change_requests', after);
  return requests.map((r) => ({
    title:
      r.type === 'LOCATION'
        ? 'Korekta lokalizacji'
        : Object.keys(r.changes || {})
            .map(fieldLabel)
            .join(', ') || 'Brak zmian',
    label: 'Propozycja zmian',
    comment: r.comment,
    createdAtMillis: r.createdAtMillis,
    to: `/change-requests?id=${r.id}`,
  }));
}

async function loadNewItems(after: number): Promise<NewItem[]> {
  const lists = await Promise.all([
    loadNewChangeRequests(after),
    ...REPORT_KINDS.map((kind) => loadNewReports(kind, after)),
  ]);
  return lists
    .flat()
    .sort((a, b) => b.createdAtMillis - a.createdAtMillis)
    .slice(0, 5);
}

interface StatProps {
  label: string;
  value?: number | null;
  icon: ReactNode;
  to?: string;
  alert?: boolean;
}

function Stat({ label, value, icon, to, alert }: StatProps) {
  const highlighted = alert && !!value;
  const content = (
    <Box display="flex" alignItems="center" gap={1.5} p={2} width="100%">
      <Box
        sx={{
          display: 'flex',
          p: 1.25,
          borderRadius: 2,
          bgcolor: highlighted ? 'secondary.main' : 'primary.light',
          color: highlighted ? '#fff' : 'primary.main',
        }}
      >
        {icon}
      </Box>
      <Box>
        <Typography variant="h5" component="p" fontWeight={700} lineHeight={1.2}>
          {value ?? <Skeleton width={48} />}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {label}
        </Typography>
      </Box>
    </Box>
  );
  return (
    <Card>
      {to ? (
        <CardActionArea component={Link} to={to}>
          {content}
        </CardActionArea>
      ) : (
        content
      )}
    </Card>
  );
}

interface SectionProps<T> {
  title: string;
  state: { data: T[] | null; failed: boolean };
  emptyText: string;
  action?: ReactNode;
  children: (item: T) => ReactNode;
}

function Section<T>({ title, state, emptyText, action, children }: SectionProps<T>) {
  return (
    <Card component="section" sx={{ p: 2, minWidth: 0 }}>
      <Box display="flex" justifyContent="space-between" alignItems="center" minHeight={32} mb={1}>
        <Typography variant="h6" component="h2">
          {title}
        </Typography>
        {action}
      </Box>
      {state.failed && !state.data ? (
        <Typography variant="body2" color="error">
          Nie udało się wczytać danych. Odśwież stronę.
        </Typography>
      ) : !state.data ? (
        <>
          <Skeleton height={44} />
          <Skeleton height={44} />
          <Skeleton height={44} />
        </>
      ) : state.data.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          {emptyText}
        </Typography>
      ) : (
        <List dense disablePadding>
          {state.data.map(children)}
        </List>
      )}
    </Card>
  );
}

function UserAvatar({ user }: { user: AppUser }) {
  return (
    <ListItemAvatar>
      <Avatar src={user.avatarUrl} sx={{ width: 34, height: 34, fontSize: 14 }}>
        {user.name?.charAt(0) || '?'}
      </Avatar>
    </ListItemAvatar>
  );
}

const oneLine = { noWrap: true };
const row = { borderRadius: 2, px: 1 };

export default function DashboardPage() {
  const { reports, changeRequests, newItems, clearedAt, clearNew } = usePending();
  const totals = useAsync(loadTotals).data;
  const users = useAsync(loadNewUsers);
  const places = useAsync(loadNewPlaces);
  const reviews = useAsync(loadNewReviews);
  const blocked = useAsync(loadBlockedUsers);
  const recentItems = useAsync(useCallback(() => loadNewItems(clearedAt), [clearedAt]));
  const pendingReports = reports && REPORT_KINDS.reduce((sum, kind) => sum + reports[kind], 0);

  return (
    <>
      <PageHeader title="Pulpit" />

      <Box display="grid" gap={2} mb={2} gridTemplateColumns="repeat(auto-fit, minmax(160px, 1fr))">
        <Stat
          label="Oczekujące zgłoszenia"
          value={pendingReports}
          icon={<ReportIcon />}
          to="/reports"
          alert
        />
        <Stat
          label="Propozycje zmian"
          value={changeRequests}
          icon={<EditNoteIcon />}
          to="/change-requests"
          alert
        />
        <Stat label="Miejsca" value={totals?.places} icon={<PlaceIcon />} to="/places" />
        <Stat label="Użytkownicy" value={totals?.users} icon={<PeopleIcon />} to="/users" />
        <Stat label="Opinie" value={totals?.reviews} icon={<ReviewsIcon />} to="/reviews" />
      </Box>

      <Box
        display="grid"
        gap={2}
        gridTemplateColumns={{ xs: 'minmax(0, 1fr)', lg: 'repeat(2, minmax(0, 1fr))' }}
      >
        <Section
          title={`Nowe zgłoszenia i propozycje zmian${newItems > 0 ? ` (${newItems})` : ''}`}
          state={recentItems}
          emptyText="Brak nowych zgłoszeń i propozycji."
          action={
            <Button size="small" onClick={clearNew} disabled={newItems === 0}>
              Wyczyść
            </Button>
          }
        >
          {(item) => (
            <ListItemButton key={item.to} component={Link} to={item.to} sx={row}>
              <ListItemText
                primary={item.title}
                secondary={`${formatDateTime(item.createdAtMillis)}${item.comment ? ` · ${item.comment}` : ''}`}
                slotProps={{ primary: oneLine, secondary: oneLine }}
              />
              <Chip label={item.label} size="small" sx={{ ml: 1 }} />
            </ListItemButton>
          )}
        </Section>

        <Section
          title="Zablokowani użytkownicy"
          state={blocked}
          emptyText="Nikt nie jest teraz zablokowany."
        >
          {(u) => (
            <ListItemButton key={u.id} component={Link} to={`/users?q=${u.id}`} sx={row}>
              <UserAvatar user={u} />
              <ListItemText
                primary={u.name || 'Bez nazwy'}
                secondary={`${u.bannedUntilMillis === -1 ? 'Na stałe' : `Do ${formatDateTime(u.bannedUntilMillis ?? 0)}`} · ${u.banReason || 'brak powodu'}`}
                slotProps={{ primary: oneLine, secondary: oneLine }}
              />
            </ListItemButton>
          )}
        </Section>

        <Section title="Nowe miejsca" state={places} emptyText="Brak miejsc.">
          {(p) => (
            <ListItemButton key={p.id} component={Link} to={`/places?q=${p.id}`} sx={row}>
              <ListItemText
                primary={p.name}
                secondary={`${formatDate(p.createdAtMillis)} · ${p.address || 'brak adresu'}`}
                slotProps={{ primary: oneLine, secondary: oneLine }}
              />
            </ListItemButton>
          )}
        </Section>

        <Section title="Nowi użytkownicy" state={users} emptyText="Brak użytkowników.">
          {(u) => (
            <ListItemButton key={u.id} component={Link} to={`/users?q=${u.id}`} sx={row}>
              <UserAvatar user={u} />
              <ListItemText
                primary={u.name || 'Bez nazwy'}
                secondary={formatDate(u.createdAtMillis)}
                slotProps={{ primary: oneLine }}
              />
            </ListItemButton>
          )}
        </Section>

        <Box gridColumn={{ lg: '1 / -1' }}>
          <Section title="Nowe opinie" state={reviews} emptyText="Brak opinii.">
            {(r) => (
              <ListItemButton
                key={r.id}
                component={Link}
                to={`/reviews?q=${r.id}`}
                sx={{ ...row, gap: 2 }}
              >
                <ListItemText
                  primary={r.comment || 'Bez komentarza'}
                  secondary={`${r.authorName || 'Anonim'} · ${formatDate(r.createdAtMillis)}`}
                  slotProps={{ primary: oneLine }}
                />
                <Rating value={r.rating} size="small" readOnly />
              </ListItemButton>
            )}
          </Section>
        </Box>
      </Box>
    </>
  );
}
