import { Box, IconButton, Link, Tooltip, Typography } from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';

interface CopyIdProps {
  id: string;
  /** Czyje to ID, w dopełniaczu: „miejsca”, „użytkownika”. */
  of: string;
  full?: boolean;
  /** Adres w konsoli Firebase. ID jest wtedy linkiem i skraca się dopiero, gdy brakuje miejsca. */
  href?: string;
}

export function CopyId({ id, of, full, href }: CopyIdProps) {
  return (
    <Box
      component="span"
      display={href ? 'flex' : 'inline-flex'}
      alignItems="center"
      gap={0.25}
      // Długie ID nie może poszerzać kolumny tabeli.
      sx={href ? { contain: 'inline-size' } : undefined}
    >
      {href ? (
        <Link
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          variant="caption"
          noWrap
          title={`${id} – otwórz w Firebase`}
          sx={{ fontFamily: 'monospace', minWidth: 0 }}
        >
          {id}
        </Link>
      ) : (
        <Typography
          variant="caption"
          color="text.secondary"
          title={id}
          sx={{ fontFamily: 'monospace', ...(full && { overflowWrap: 'anywhere' }) }}
        >
          {full || id.length <= 10 ? id : `${id.slice(0, 8)}…`}
        </Typography>
      )}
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
