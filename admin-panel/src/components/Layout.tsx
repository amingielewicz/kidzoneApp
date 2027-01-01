import { ReactNode, useCallback, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  AppBar,
  Avatar,
  Box,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Toolbar,
  Typography,
} from '@mui/material';
import MenuIcon from '@mui/icons-material/Menu';
import DashboardIcon from '@mui/icons-material/Dashboard';
import ReportIcon from '@mui/icons-material/Report';
import EditNoteIcon from '@mui/icons-material/EditNote';
import MailIcon from '@mui/icons-material/Mail';
import PlaceIcon from '@mui/icons-material/Place';
import ReviewsIcon from '@mui/icons-material/RateReview';
import PeopleIcon from '@mui/icons-material/People';
import LogoutIcon from '@mui/icons-material/Logout';
import { doc, getDoc } from 'firebase/firestore';
import { useAsync } from '../hooks/useAsync';
import { useAuth } from '../hooks/useAuth';
import { usePending } from '../hooks/usePending';
import { db } from '../services/firebase';
import { AppUser, REPORT_KINDS } from '../types';

const DRAWER_WIDTH = 248;

export function Layout({ children }: { children: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileAnchor, setProfileAnchor] = useState<HTMLElement | null>(null);
  const { pathname } = useLocation();
  const { signOut, user } = useAuth();
  const { reports, changeRequests, messages } = usePending();
  const uid = user?.uid;
  // Ten sam awatar co w aplikacji. Bez niego zostaje pierwsza litera nazwy.
  const avatarUrl = useAsync(
    useCallback(async () => {
      if (!uid) return undefined;
      const profile = await getDoc(doc(db, 'users', uid));
      return (profile.data() as AppUser | undefined)?.avatarUrl;
    }, [uid]),
  ).data;

  const pendingReports = reports ? REPORT_KINDS.reduce((sum, kind) => sum + reports[kind], 0) : 0;
  const pages = [
    { path: '/', label: 'Pulpit', icon: <DashboardIcon /> },
    { path: '/reports', label: 'Zgłoszenia', icon: <ReportIcon />, pending: pendingReports },
    {
      path: '/change-requests',
      label: 'Propozycje zmian',
      icon: <EditNoteIcon />,
      pending: changeRequests ?? 0,
    },
    { path: '/places', label: 'Miejsca', icon: <PlaceIcon /> },
    { path: '/reviews', label: 'Opinie', icon: <ReviewsIcon /> },
    { path: '/users', label: 'Użytkownicy', icon: <PeopleIcon /> },
    { path: '/messages', label: 'Wiadomości', icon: <MailIcon />, pending: messages ?? 0 },
  ];
  const name = user?.displayName?.trim() || user?.email || 'Administrator';

  const navigation = (
    <Box component="nav" aria-label="Menu panelu" sx={{ p: 1.5 }}>
      <Box display="flex" alignItems="center" gap={1.5} px={1} pt={1} pb={2.5}>
        <Box component="img" src="/logo.png" alt="" sx={{ width: 40, height: 40 }} />
        <Typography fontWeight={700} fontSize="1.1rem">
          kidZone Admin
        </Typography>
      </Box>
      <List disablePadding>
        {pages.map(({ path, label, icon, pending }) => (
          <ListItemButton
            key={path}
            component={Link}
            to={path}
            selected={pathname === path}
            aria-current={pathname === path ? 'page' : undefined}
            aria-label={pending ? `${label}, oczekujące: ${pending}` : undefined}
            onClick={() => setMobileOpen(false)}
            sx={{
              borderRadius: 2,
              mb: 0.5,
              '&:hover': { bgcolor: 'rgba(255,255,255,0.12)' },
              '&.Mui-focusVisible': { outline: '2px solid #fff', outlineOffset: -2 },
              '&.Mui-selected, &.Mui-selected:hover, &.Mui-selected.Mui-focusVisible': {
                bgcolor: '#fff',
                color: 'primary.main',
              },
            }}
          >
            <ListItemIcon sx={{ color: 'inherit', minWidth: 34 }}>{icon}</ListItemIcon>
            <ListItemText primary={label} slotProps={{ primary: { fontWeight: 600 } }} />
            {!!pending && (
              <Box
                sx={{
                  bgcolor: 'secondary.main',
                  color: '#fff',
                  borderRadius: 5,
                  px: 1,
                  fontSize: 13,
                  fontWeight: 700,
                }}
              >
                {pending > 99 ? '99+' : pending}
              </Box>
            )}
          </ListItemButton>
        ))}
      </List>
    </Box>
  );

  const drawerPaper = {
    '& .MuiDrawer-paper': {
      width: DRAWER_WIDTH,
      border: 0,
      bgcolor: 'primary.main',
      color: '#fff',
    },
  };

  return (
    <Box>
      <AppBar
        position="sticky"
        color="inherit"
        sx={{
          ml: { md: `${DRAWER_WIDTH}px` },
          width: { md: `calc(100% - ${DRAWER_WIDTH}px)` },
          borderBottom: 1,
          borderColor: 'divider',
        }}
      >
        <Toolbar variant="dense" sx={{ minHeight: 56 }}>
          <IconButton
            aria-label={mobileOpen ? 'Zamknij menu' : 'Otwórz menu'}
            aria-expanded={mobileOpen}
            edge="start"
            onClick={() => setMobileOpen(!mobileOpen)}
            sx={{ display: { md: 'none' } }}
          >
            <MenuIcon />
          </IconButton>
          <Box flexGrow={1} />
          <IconButton
            aria-label="Otwórz menu profilu"
            aria-haspopup="true"
            aria-expanded={!!profileAnchor}
            onClick={(event) => setProfileAnchor(event.currentTarget)}
            sx={{ p: 0.5 }}
          >
            <Avatar
              src={avatarUrl ?? undefined}
              sx={{ width: 44, height: 44, bgcolor: 'secondary.main', fontSize: 18 }}
            >
              {name.charAt(0).toUpperCase()}
            </Avatar>
          </IconButton>
          <Menu
            anchorEl={profileAnchor}
            open={!!profileAnchor}
            onClose={() => setProfileAnchor(null)}
          >
            <Box sx={{ px: 2, py: 1, maxWidth: 280 }}>
              <Typography variant="body2" fontWeight={600} noWrap>
                {name}
              </Typography>
              {user?.email !== name && (
                <Typography variant="caption" color="text.secondary" noWrap>
                  {user?.email}
                </Typography>
              )}
            </Box>
            <MenuItem onClick={() => void signOut()}>
              <ListItemIcon>
                <LogoutIcon fontSize="small" />
              </ListItemIcon>
              Wyloguj
            </MenuItem>
          </Menu>
        </Toolbar>
      </AppBar>

      <Drawer
        variant="temporary"
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        sx={{ display: { md: 'none' }, ...drawerPaper }}
      >
        {navigation}
      </Drawer>
      <Drawer
        variant="permanent"
        sx={{ display: { xs: 'none', md: 'block' }, ...drawerPaper }}
        open
      >
        {navigation}
      </Drawer>

      <Box component="main" sx={{ ml: { md: `${DRAWER_WIDTH}px` }, p: { xs: 2, md: 3 } }}>
        <Box sx={{ maxWidth: 1400, mx: 'auto' }}>{children}</Box>
      </Box>
    </Box>
  );
}
