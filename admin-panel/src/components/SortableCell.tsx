import { TableCell, TableSortLabel } from '@mui/material';
import { SortDir } from '../utils/format';

interface SortableCellProps<F extends string> {
  field: F;
  label: string;
  sort: { field: F; dir: SortDir };
  onSort: (sort: { field: F; dir: SortDir }) => void;
}

export function SortableCell<F extends string>(props: SortableCellProps<F>) {
  const { field, label, sort, onSort } = props;
  const active = sort.field === field;
  return (
    <TableCell sortDirection={active ? sort.dir : false}>
      <TableSortLabel
        active={active}
        direction={active ? sort.dir : 'asc'}
        onClick={() => onSort({ field, dir: active && sort.dir === 'asc' ? 'desc' : 'asc' })}
      >
        {label}
      </TableSortLabel>
    </TableCell>
  );
}
