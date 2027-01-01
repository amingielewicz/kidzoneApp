import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Avatar,
  Box,
  Card,
  Chip,
  Divider,
  FormControl,
  IconButton,
  InputLabel,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Select,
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
import AdminPanelSettingsIcon from '@mui/icons-material/AdminPanelSettings';
import BlockIcon from '@mui/icons-material/Block';
import DeleteForeverIcon from '@mui/icons-material/DeleteForever';
import EditIcon from '@mui/icons-material/Edit';
import LockOpenIcon from '@mui/icons-material/LockOpen';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import PersonOffIcon from '@mui/icons-material/PersonOff';
import RefreshIcon from '@mui/icons-material/Refresh';
import WarningIcon from '@mui/icons-material/WarningAmber';
import VpnKeyIcon from '@mui/icons-material/VpnKey';
import { deleteField, doc, getDoc, updateDoc } from 'firebase/firestore';
import { CopyId } from '../components/CopyId';
import { ListFooter } from '../components/ListFooter';
import { PageHeader } from '../components/PageHeader';
import { SortableCell } from '../components/SortableCell';
import { TableStates } from '../components/TableStates';
import { useActionDialog } from '../hooks/useActionDialog';
import { useAuth } from '../hooks/useAuth';
import { useAdminIds } from '../hooks/useAdminIds';
import { useCollection } from '../hooks/useCollection';
import { useLazyLookup } from '../hooks/useLookup';
import { usePagination } from '../hooks/usePagination';
import { useToast } from '../hooks/useToast';
import { useUserActivity } from '../hooks/useUserActivity';
import { callFunction } from '../services/cloudFunctions';
import { db } from '../services/firebase';
import { firestoreUrl } from '../services/firebaseConsole';
import { userEmails, userNames } from '../services/lookups';
import { sendPasswordReset } from '../services/passwordReset';
import { setAdminRole } from '../services/userRole';
import { AppUser } from '../types';
import { isBanned } from '../utils/bans';
import { deleteAndVerify } from '../utils/deletion';
import {
  compareValues,
  formatDate,
  formatDateTime,
  isRecentlyActive,
  SortDir,
} from '../utils/format';
import { UserFacingError } from '../utils/userFacingError';
import { BanDialog } from './users/BanDialog';
import { EditUserDialog } from './users/EditUserDialog';

type SortField =
  | 'name'
  | 'email'
  | 'placesAddedCount'
  | 'reviewsCount'
  | 'createdAtMillis'
  | 'activity';

export default function UsersPage() {
  const { user: currentUser } = useAuth();
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get('q') || '');
  const [role, setRole] = useState('all');
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState<{ field: SortField; dir: SortDir }>({
    field: 'createdAtMillis',
    dir: 'desc',
  });
  const [menu, setMenu] = useState<{ anchor: HTMLElement; user: AppUser } | null>(null);
  const [editing, setEditing] = useState<AppUser | null>(null);
  const [banning, setBanning] = useState<AppUser | null>(null);
  const { ask, actionDialog } = useActionDialog();
  const { showSuccess, toast } = useToast();

  const {
    items: profiles,
    total,
    loading,
    failed: profilesFailed,
    patch,
    refresh: refreshProfiles,
    loadMore,
  } = useCollection<AppUser>('users', searchParams.get('q') ?? '');
  const admins = useAdminIds();
  const { activity, failed: activityFailed, refresh: refreshActivity } = useUserActivity();
  const failed = profilesFailed || admins.failed;
  // Bez listy ról nie pokazujemy osób, bo administratorzy wyglądaliby jak zwykli użytkownicy.
  const items = useMemo(
    () =>
      profiles && admins.ids
        ? profiles.map((u) => ({ ...u, role: admins.ids?.has(u.id) ? 'admin' : 'user' }))
        : null,
    [profiles, admins.ids],
  );
  const refresh = () => {
    void refreshProfiles();
    void admins.refresh();
    void refreshActivity();
  };
  const { values: emails, load: loadEmails, set: setEmail } = useLazyLookup(userEmails);
  const text = useDeferredValue(search.trim().toLowerCase());

  const filtered = useMemo(() => {
    const emailOf = (u: AppUser) => emails[u.id] || u.email || '';
    const valueOf = (u: AppUser) => {
      if (sort.field === 'email') return emailOf(u);
      if (sort.field === 'activity') return activity?.[u.id];
      return u[sort.field];
    };
    return (items ?? [])
      .filter(
        (u) =>
          (role === 'all' || (role === 'admin') === (u.role === 'admin')) &&
          (status === 'all' || (status === 'banned') === isBanned(u.bannedUntilMillis)) &&
          (!text || `${u.name} ${emailOf(u)} ${u.id}`.toLowerCase().includes(text)),
      )
      .sort((a, b) => compareValues(valueOf(a), valueOf(b), sort.dir));
  }, [items, emails, activity, role, status, text, sort]);
  const { rows, pagination } = usePagination(filtered, `${text}/${role}/${status}`);

  // E-mail to osobny odczyt na osobę, więc wystarczą widoczne wiersze. Wszystkie są potrzebne
  // dopiero do szukania i sortowania po e-mailu; link z ID (`?q=`) ich nie wymaga.
  const exactId = !!items?.some((u) => u.id.toLowerCase() === text);
  const needsAll = (!!text && !exactId) || sort.field === 'email';
  const emailKey = (needsAll ? (items ?? []) : rows).map((u) => u.id).join(',');
  useEffect(() => {
    void loadEmails(emailKey.split(','));
  }, [loadEmails, emailKey]);

  const emailOf = (u: AppUser) => emails[u.id] || u.email || '';
  const recentlyActive = (u: AppUser) => isRecentlyActive(activity?.[u.id]);
  const activityOf = (u: AppUser) => {
    if (!activity) return activityFailed ? '—' : '…';
    const millis = activity[u.id];
    return millis ? formatDateTime(millis) : '—';
  };
  const nameOf = (u: AppUser) => u.name || emailOf(u) || 'użytkownik bez nazwy';

  function askRole(user: AppUser, makeAdmin: boolean) {
    ask({
      title: makeAdmin ? 'Nadać rolę administratora?' : 'Odebrać rolę administratora?',
      text: makeAdmin
        ? `${nameOf(user)} dostanie pełny dostęp do panelu.`
        : `${nameOf(user)} straci dostęp do panelu.`,
      confirmLabel: makeAdmin ? 'Nadaj' : 'Odbierz',
      color: makeAdmin ? 'primary' : 'error',
      errorText: 'Nie udało się zmienić roli. Spróbuj ponownie.',
      action: async () => {
        await setAdminRole(user.id, makeAdmin);
        admins.set(user.id, makeAdmin);
      },
    });
  }

  function askWarning(user: AppUser) {
    ask({
      title: `Ostrzec: ${nameOf(user)}?`,
      text: 'Wyślemy powiadomienie na telefon i e-mail z powodem oraz informacją, że kolejne naruszenie regulaminu spowoduje blokadę konta.',
      confirmLabel: 'Wyślij ostrzeżenie',
      needsReason: true,
      reasonMaxLength: 500,
      errorText: 'Nie udało się wysłać ostrzeżenia. Spróbuj ponownie.',
      action: async (reason) => {
        const response = await callFunction('adminWarnUser', { userId: user.id, reason });
        const sent = (await response.json()) as { pushSent: boolean; emailSent: boolean };
        if (!sent.pushSent && !sent.emailSent) {
          throw new UserFacingError(
            'Ostrzeżenie nie dotarło: nie udało się wysłać ani powiadomienia, ani e-maila. Użytkownik mógł wyłączyć e-maile lub się wylogować.',
          );
        }
        showSuccess(
          sent.pushSent && sent.emailSent
            ? 'Ostrzeżenie wysłane na telefon i e-mailem.'
            : sent.pushSent
              ? 'Ostrzeżenie wysłane tylko na telefon.'
              : 'Ostrzeżenie wysłane tylko e-mailem.',
        );
      },
    });
  }

  function askUnban(user: AppUser) {
    ask({
      title: 'Odblokować użytkownika?',
      text: `${nameOf(user)} znów będzie mieć pełny dostęp do aplikacji.`,
      confirmLabel: 'Odblokuj',
      errorText: 'Nie udało się odblokować użytkownika. Spróbuj ponownie.',
      action: async () => {
        await updateDoc(doc(db, 'users', user.id), {
          bannedUntilMillis: deleteField(),
          banReason: deleteField(),
        });
        patch(user.id, { bannedUntilMillis: undefined, banReason: undefined });
      },
    });
  }

  function askDelete(user: AppUser) {
    ask({
      title: `Usunąć konto: ${nameOf(user)}?`,
      text: 'Tego nie można cofnąć. Opinie i miejsca zostaną bez powiązania z tą osobą. Powód wyślemy e-mailem.',
      confirmLabel: 'Usuń konto',
      color: 'error',
      needsReason: true,
      errorText: 'Nie udało się usunąć użytkownika. Spróbuj ponownie.',
      action: async (reason) => {
        await deleteAndVerify(
          () => callFunction('adminDeleteUser', { userId: user.id, reason }),
          async () => !(await getDoc(doc(db, 'users', user.id))).exists(),
        );
        userNames.forget(user.id);
        userEmails.forget(user.id);
        patch(user.id, null);
        showSuccess('Konto usunięte.');
      },
    });
  }

  function askPasswordReset(user: AppUser) {
    const email = emailOf(user);
    ask({
      title: 'Wysłać link do zmiany hasła?',
      text: `Wiadomość trafi na adres ${email}.`,
      confirmLabel: 'Wyślij',
      errorText: 'Nie udało się wysłać wiadomości. Spróbuj ponownie.',
      action: async () => {
        await sendPasswordReset(email).catch((err) => {
          if (err?.code === 'functions/resource-exhausted') {
            throw new UserFacingError('Za dużo resetów hasła. Spróbuj później.');
          }
          throw err;
        });
        showSuccess('Wiadomość wysłana.');
      },
    });
  }

  const menuUser = menu?.user;
  const menuItem = (
    label: string,
    icon: React.ReactNode,
    onClick: (user: AppUser) => void,
    { danger = false, iconColor = 'inherit' } = {},
  ) => (
    <MenuItem
      key={label}
      onClick={() => {
        setMenu(null);
        if (menuUser) onClick(menuUser);
      }}
      sx={danger ? { color: 'error.main' } : undefined}
    >
      <ListItemIcon sx={{ color: iconColor }}>{icon}</ListItemIcon>
      <ListItemText>{label}</ListItemText>
    </MenuItem>
  );

  return (
    <>
      <PageHeader
        title={items ? `Użytkownicy (${total})` : 'Użytkownicy'}
        actions={
          <>
            <TextField
              label="Szukaj"
              placeholder="Nazwa, e-mail lub ID"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              size="small"
              sx={{ width: 260, '& .MuiInputBase-root': { bgcolor: 'background.paper' } }}
            />
            <FormControl size="small" sx={{ minWidth: 150 }}>
              <InputLabel id="role-filter">Rola</InputLabel>
              <Select
                labelId="role-filter"
                label="Rola"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                sx={{ bgcolor: 'background.paper' }}
              >
                <MenuItem value="all">Wszystkie</MenuItem>
                <MenuItem value="admin">Administratorzy</MenuItem>
                <MenuItem value="user">Użytkownicy</MenuItem>
              </Select>
            </FormControl>
            <FormControl size="small" sx={{ minWidth: 140 }}>
              <InputLabel id="ban-filter">Status</InputLabel>
              <Select
                labelId="ban-filter"
                label="Status"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                sx={{ bgcolor: 'background.paper' }}
              >
                <MenuItem value="all">Wszystkie</MenuItem>
                <MenuItem value="active">Aktywni</MenuItem>
                <MenuItem value="banned">Zablokowani</MenuItem>
              </Select>
            </FormControl>
            <Tooltip title="Odśwież listę">
              <span>
                <IconButton
                  aria-label="Odśwież listę użytkowników"
                  onClick={refresh}
                  disabled={loading}
                >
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
            {/* Stała szerokość, żeby znaczki „Administrator” i „Ty” nie przesuwały kolumn. */}
            <colgroup>
              <col style={{ width: '31%' }} />
            </colgroup>
            <TableHead>
              <TableRow>
                <SortableCell field="name" label="Użytkownik" sort={sort} onSort={setSort} />
                <SortableCell field="email" label="E-mail" sort={sort} onSort={setSort} />
                <TableCell>Status</TableCell>
                <SortableCell
                  field="placesAddedCount"
                  label="Miejsca"
                  sort={sort}
                  onSort={setSort}
                />
                <SortableCell field="reviewsCount" label="Opinie" sort={sort} onSort={setSort} />
                <SortableCell
                  field="createdAtMillis"
                  label="Rejestracja"
                  sort={sort}
                  onSort={setSort}
                />
                <SortableCell
                  field="activity"
                  label="Ostatnia aktywność"
                  sort={sort}
                  onSort={setSort}
                />
                <TableCell align="right">Akcje</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((user) => (
                <TableRow key={user.id} hover>
                  <TableCell>
                    <Box display="flex" alignItems="center" gap={1.5} minWidth={200}>
                      <Tooltip title={recentlyActive(user) ? 'Aktywny w ostatniej godzinie' : ''}>
                        <Avatar
                          src={user.avatarUrl}
                          sx={{
                            width: 34,
                            height: 34,
                            fontSize: 14,
                            ...(recentlyActive(user) && {
                              outline: '3px solid',
                              outlineColor: 'success.main',
                              outlineOffset: '2px',
                            }),
                          }}
                        >
                          {user.name?.charAt(0) || '?'}
                        </Avatar>
                      </Tooltip>
                      <Box flex={1} minWidth={0}>
                        <Box display="flex" alignItems="center" gap={1}>
                          <Typography variant="body2" fontWeight={600}>
                            {user.name || 'Bez nazwy'}
                          </Typography>
                          {user.role === 'admin' && (
                            <Chip label="Administrator" color="primary" size="small" />
                          )}
                          {user.id === currentUser?.uid && <Chip label="Ty" size="small" />}
                        </Box>
                        <CopyId
                          id={user.id}
                          of="użytkownika"
                          href={firestoreUrl('users', user.id)}
                        />
                      </Box>
                    </Box>
                  </TableCell>
                  <TableCell>{emailOf(user) || (user.id in emails ? '—' : '…')}</TableCell>
                  <TableCell>
                    {isBanned(user.bannedUntilMillis) ? (
                      <Tooltip title={user.banReason || ''}>
                        <Chip
                          label={
                            user.bannedUntilMillis === -1
                              ? 'Zablokowany na stałe'
                              : `Zablokowany do ${formatDateTime(user.bannedUntilMillis ?? 0)}`
                          }
                          color="error"
                          size="small"
                        />
                      </Tooltip>
                    ) : (
                      'Aktywny'
                    )}
                  </TableCell>
                  <TableCell>{user.placesAddedCount || 0}</TableCell>
                  <TableCell>{user.reviewsCount || 0}</TableCell>
                  <TableCell>{formatDate(user.createdAtMillis)}</TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{activityOf(user)}</TableCell>
                  <TableCell align="right">
                    <IconButton
                      aria-label={`Otwórz akcje użytkownika ${nameOf(user)}`}
                      size="small"
                      onClick={(e) => setMenu({ anchor: e.currentTarget, user })}
                    >
                      <MoreVertIcon fontSize="small" />
                    </IconButton>
                  </TableCell>
                </TableRow>
              ))}
              <TableStates
                columns={8}
                loading={!items}
                failed={failed && !items}
                empty={rows.length === 0}
                emptyText="Nie znaleziono użytkowników."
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

      <Menu anchorEl={menu?.anchor} open={!!menu} onClose={() => setMenu(null)}>
        {menuItem('Edytuj', <EditIcon fontSize="small" />, setEditing)}
        {menuUser &&
          menuUser.id !== currentUser?.uid && [
            emailOf(menuUser) &&
              menuItem('Resetuj hasło', <VpnKeyIcon fontSize="small" />, askPasswordReset),
            menuUser.role === 'admin'
              ? menuItem('Odbierz rolę administratora', <PersonOffIcon fontSize="small" />, (u) =>
                  askRole(u, false),
                )
              : menuItem(
                  'Nadaj rolę administratora',
                  <AdminPanelSettingsIcon fontSize="small" />,
                  (u) => askRole(u, true),
                ),
            !isBanned(menuUser.bannedUntilMillis) &&
              menuItem('Wyślij ostrzeżenie', <WarningIcon fontSize="small" />, askWarning, {
                iconColor: '#F9A825',
              }),
            isBanned(menuUser.bannedUntilMillis)
              ? menuItem('Odblokuj', <LockOpenIcon fontSize="small" />, askUnban)
              : menuItem('Zablokuj', <BlockIcon fontSize="small" />, setBanning, {
                  iconColor: 'error.main',
                }),
            <Divider key="divider" />,
            menuItem('Usuń konto', <DeleteForeverIcon fontSize="small" />, askDelete, {
              danger: true,
            }),
          ]}
      </Menu>

      {editing && (
        <EditUserDialog
          user={editing}
          email={emailOf(editing)}
          isSelf={editing.id === currentUser?.uid}
          onClose={() => setEditing(null)}
          onSaved={({ role: newRole, ...changes }, email) => {
            patch(editing.id, changes);
            if (newRole) admins.set(editing.id, newRole === 'admin');
            setEmail(editing.id, email);
            setEditing(null);
            showSuccess('Zmiany zapisane.');
          }}
        />
      )}
      {banning && (
        <BanDialog
          user={banning}
          onClose={() => setBanning(null)}
          onSaved={(changes) => {
            patch(banning.id, changes);
            setBanning(null);
            showSuccess('Użytkownik zablokowany.');
          }}
        />
      )}
      {actionDialog}
      {toast}
    </>
  );
}
