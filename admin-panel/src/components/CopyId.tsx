import { Box, IconButton, Link, Tooltip } from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';

interface CopyIdProps {
  id: string;
  /** Czyje to ID, w dopełniaczu: „miejsca”, „użytkownika”. */
  of: string;
  /** Adres dokumentu w konsoli Firebase. */
  href: string;
}

/** ID jako link do Firebase, z kopiowaniem. Skraca się dopiero, gdy brakuje miejsca. */
export function CopyId({ id, of, href }: CopyIdProps) {
  return (
    <Box
      component="span"
      display="flex"
      alignItems="center"
      gap={0.25}
      // Długie ID nie może poszerzać kolumny tabeli.
      sx={{ contain: 'inline-size' }}
    >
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
