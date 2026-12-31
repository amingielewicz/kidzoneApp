import { FormControl, InputLabel, MenuItem, Select } from '@mui/material';
import { StatusFilter } from '../hooks/useModerationList';

interface StatusSelectProps {
  value: StatusFilter;
  onChange: (value: StatusFilter) => void;
  resolvedLabel: string;
}

export function StatusSelect({ value, onChange, resolvedLabel }: StatusSelectProps) {
  return (
    <FormControl size="small" sx={{ minWidth: 150 }}>
      <InputLabel id="status-label">Status</InputLabel>
      <Select
        labelId="status-label"
        label="Status"
        value={value}
        onChange={(e) => onChange(e.target.value as StatusFilter)}
        sx={{ bgcolor: 'background.paper' }}
      >
        <MenuItem value="pending">Oczekujące</MenuItem>
        <MenuItem value="resolved">{resolvedLabel}</MenuItem>
        <MenuItem value="dismissed">Odrzucone</MenuItem>
        <MenuItem value="all">Wszystkie</MenuItem>
      </Select>
    </FormControl>
  );
}
