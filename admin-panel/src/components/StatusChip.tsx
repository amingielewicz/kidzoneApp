import { Chip } from '@mui/material';
import { ReportStatus } from '../types';

const COLORS = { pending: 'warning', resolved: 'success', dismissed: 'default' } as const;

interface StatusChipProps {
  status: ReportStatus;
  resolvedLabel?: string;
}

export function StatusChip({ status, resolvedLabel = 'Rozwiązane' }: StatusChipProps) {
  const labels = { pending: 'Oczekuje', resolved: resolvedLabel, dismissed: 'Odrzucone' };
  return (
    <Chip
      label={labels[status] ?? status}
      color={COLORS[status] ?? 'default'}
      size="small"
      variant="outlined"
    />
  );
}
