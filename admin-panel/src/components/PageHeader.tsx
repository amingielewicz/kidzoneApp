import { ReactNode } from 'react';
import { Box, Typography } from '@mui/material';

export function PageHeader({ title, actions }: { title: string; actions?: ReactNode }) {
  return (
    <Box
      display="flex"
      flexWrap="wrap"
      alignItems="center"
      justifyContent="space-between"
      gap={2}
      mb={2.5}
    >
      <Typography variant="h4" component="h1">
        {title}
      </Typography>
      {actions && (
        <Box display="flex" flexWrap="wrap" gap={1.5} alignItems="center">
          {actions}
        </Box>
      )}
    </Box>
  );
}
