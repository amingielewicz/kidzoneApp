import { Chip } from '@mui/material';
import { MessageStatus } from '../../types';

export function MessageStatusChip({ status }: { status: MessageStatus }) {
  const done = status === 'done';
  return (
    <Chip
      label={done ? 'Załatwiona' : 'Nowa'}
      color={done ? 'success' : 'warning'}
      size="small"
      variant="outlined"
    />
  );
}
