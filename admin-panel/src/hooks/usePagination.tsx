import { useState } from 'react';
import { TablePagination } from '@mui/material';

/** Dzieli wiersze na strony. Zmiana `resetKey` (np. filtra) wraca na pierwszą. */
export function usePagination<T>(items: T[], resetKey: string) {
  const [state, setState] = useState({ page: 0, resetKey });
  const [size, setSize] = useState(25);
  const lastPage = Math.max(0, Math.ceil(items.length / size) - 1);
  const page = state.resetKey === resetKey ? Math.min(state.page, lastPage) : 0;

  const pagination = items.length > 25 && (
    <TablePagination
      component="div"
      count={items.length}
      page={page}
      rowsPerPage={size}
      rowsPerPageOptions={[25, 50, 100]}
      onPageChange={(_, next) => setState({ page: next, resetKey })}
      onRowsPerPageChange={(e) => {
        setSize(Number(e.target.value));
        setState({ page: 0, resetKey });
      }}
      labelRowsPerPage="Na stronie:"
      labelDisplayedRows={({ from, to, count }) => `${from}–${to} z ${count}`}
      getItemAriaLabel={(type) => (type === 'next' ? 'Następna strona' : 'Poprzednia strona')}
    />
  );

  return { rows: items.slice(page * size, (page + 1) * size), pagination };
}
