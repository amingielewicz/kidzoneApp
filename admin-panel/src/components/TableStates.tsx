import { Button, Skeleton, TableCell, TableRow } from '@mui/material';

interface TableStatesProps {
  columns: number;
  loading: boolean;
  failed: boolean;
  empty: boolean;
  emptyText: string;
  onRetry: () => void;
}

/** Wiersze zastępcze tabeli: wczytywanie, błąd albo brak danych. */
export function TableStates(props: TableStatesProps) {
  const { columns, loading, failed, empty, emptyText, onRetry } = props;
  if (failed) {
    return (
      <TableRow>
        <TableCell colSpan={columns} align="center" sx={{ py: 5 }}>
          Nie udało się wczytać danych. <Button onClick={onRetry}>Spróbuj ponownie</Button>
        </TableCell>
      </TableRow>
    );
  }
  if (loading) {
    return Array.from({ length: 6 }, (_, row) => (
      <TableRow key={row}>
        {Array.from({ length: columns }, (_, cell) => (
          <TableCell key={cell}>
            <Skeleton />
          </TableCell>
        ))}
      </TableRow>
    ));
  }
  if (!empty) return null;
  return (
    <TableRow>
      <TableCell colSpan={columns} align="center" sx={{ py: 5, color: 'text.secondary' }}>
        {emptyText}
      </TableCell>
    </TableRow>
  );
}
