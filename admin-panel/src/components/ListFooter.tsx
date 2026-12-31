import { Box, Button, Typography } from '@mui/material';

interface ListFooterProps {
  loaded: number;
  total: number;
  loading: boolean;
  onLoadMore: () => void;
}

/** Widoczny, gdy w bazie jest więcej pozycji niż wczytano; wyszukiwarka obejmuje tylko wczytane. */
export function ListFooter({ loaded, total, loading, onLoadMore }: ListFooterProps) {
  if (loaded === 0 || loaded >= total) return null;
  return (
    <Box display="flex" alignItems="center" flexWrap="wrap" gap={1.5} mt={2}>
      <Typography variant="body2" color="text.secondary">
        Wczytano {loaded} najnowszych z {total}. Szukanie i sortowanie obejmuje tylko wczytane.
      </Typography>
      <Button size="small" variant="outlined" loading={loading} onClick={onLoadMore}>
        Wczytaj kolejne
      </Button>
    </Box>
  );
}
