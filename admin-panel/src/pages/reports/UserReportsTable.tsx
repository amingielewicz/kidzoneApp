import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Box,
  IconButton,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tooltip,
} from '@mui/material';
import CancelIcon from '@mui/icons-material/Cancel';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import PersonSearchIcon from '@mui/icons-material/PersonSearch';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { UserReport, USER_REPORT_REASON_LABELS } from '../../types';
import { formatDate, statusChip } from './reportUtils';

interface UserReportsTableProps {
  reports: UserReport[];
  onResolve: (reportId: string) => void;
  onDismiss: (reportId: string) => void;
}

async function fetchUserName(userId: string): Promise<string> {
  try {
    const user = await getDoc(doc(db, 'users', userId));
    return user.exists() ? user.data().name || 'Bez nazwy' : 'Konto usunięte';
  } catch (err) {
    console.warn('Failed to fetch user name:', userId, err);
    return '—';
  }
}

/** Zgłoszenia użytkowników. Blokadę nakłada się na stronie „Użytkownicy”, do której prowadzi akcja. */
export function UserReportsTable({ reports, onResolve, onDismiss }: UserReportsTableProps) {
  const navigate = useNavigate();
  const [names, setNames] = useState<Record<string, string>>({});
  const userIds = [...new Set(reports.flatMap((r) => [r.reportedUserId, r.reporterId]))]
    .sort()
    .join(',');

  useEffect(() => {
    let active = true;
    const ids = userIds.split(',').filter(Boolean);
    Promise.all(ids.map(async (id) => [id, await fetchUserName(id)] as const)).then((entries) => {
      if (active) setNames(Object.fromEntries(entries));
    });
    return () => {
      active = false;
    };
  }, [userIds]);

  return (
    <TableContainer component={Paper}>
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell sx={{ width: 140 }}>Data</TableCell>
            <TableCell>Zgłoszony</TableCell>
            <TableCell>Powód</TableCell>
            <TableCell>Komentarz</TableCell>
            <TableCell>Zgłaszający</TableCell>
            <TableCell sx={{ width: 110 }}>Status</TableCell>
            <TableCell sx={{ width: 130 }}>Akcje</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {reports.map((report) => (
            <TableRow key={report.id} hover>
              <TableCell>{formatDate(report.createdAtMillis)}</TableCell>
              <TableCell>{names[report.reportedUserId] || '…'}</TableCell>
              <TableCell>{USER_REPORT_REASON_LABELS[report.reason] || report.reason}</TableCell>
              <TableCell sx={{ whiteSpace: 'pre-wrap' }}>{report.comment || '—'}</TableCell>
              <TableCell>{names[report.reporterId] || '…'}</TableCell>
              <TableCell>{statusChip(report.status)}</TableCell>
              <TableCell>
                <Box display="flex">
                  <Tooltip title="Pokaż użytkownika (tam go zablokujesz)">
                    <IconButton
                      size="small"
                      color="primary"
                      aria-label={`Pokaż zgłoszonego użytkownika ${report.reportedUserId}`}
                      onClick={() =>
                        navigate(`/users?q=${encodeURIComponent(report.reportedUserId)}`)
                      }
                    >
                      <PersonSearchIcon />
                    </IconButton>
                  </Tooltip>
                  {report.status === 'pending' && (
                    <>
                      <Tooltip title="Oznacz jako rozwiązane">
                        <IconButton
                          size="small"
                          color="success"
                          aria-label={`Oznacz zgłoszenie użytkownika ${report.id} jako rozwiązane`}
                          onClick={() => onResolve(report.id)}
                        >
                          <CheckCircleIcon />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Odrzuć">
                        <IconButton
                          size="small"
                          aria-label={`Odrzuć zgłoszenie użytkownika ${report.id}`}
                          onClick={() => onDismiss(report.id)}
                        >
                          <CancelIcon />
                        </IconButton>
                      </Tooltip>
                    </>
                  )}
                </Box>
              </TableCell>
            </TableRow>
          ))}
          {reports.length === 0 && (
            <TableRow>
              <TableCell colSpan={7} align="center">
                Brak zgłoszeń
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
