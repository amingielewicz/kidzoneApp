import { Box, IconButton, Tooltip, Typography } from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';

interface CopyIdProps {
  id: string;
  /** Czyje to ID, w dopełniaczu: „miejsca”, „użytkownika”. */
  of: string;
  full?: boolean;
}

export function CopyId({ id, of, full }: CopyIdProps) {
  return (
    <Box component="span" display="inline-flex" alignItems="center" gap={0.25}>
      <Typography
        variant="caption"
        color="text.secondary"
        title={id}
        sx={{ fontFamily: 'monospace', ...(full && { overflowWrap: 'anywhere' }) }}
      >
        {full || id.length <= 10 ? id : `${id.slice(0, 8)}…`}
      </Typography>
      <Tooltip title="Kopiuj ID">
        <IconButton
          aria-label={`Kopiuj ID ${of} ${id}`}
          size="small"
          onClick={(e) => {
            e.stopPropagation();
            void navigator.clipboard.writeText(id);
          }}
        >
          <ContentCopyIcon sx={{ fontSize: 14 }} />
        </IconButton>
      </Tooltip>
    </Box>
  );
}
