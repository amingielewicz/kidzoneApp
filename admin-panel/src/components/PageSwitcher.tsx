import { Box, ButtonBase } from '@mui/material';
import { pageWindow } from '../utils/pageWindow';

interface PageSwitcherProps {
  label: string;
  page: number;
  total: number;
  onChange: (page: number) => void;
}

/** Strony po dziesięć; „…” przechodzi do sąsiedniej dziesiątki. Przy jednej stronie nic nie pokazuje. */
export function PageSwitcher({ label, page, total, onChange }: PageSwitcherProps) {
  if (total <= 1) return null;
  const { pages, previous, next } = pageWindow(page, total);
  const button = (target: number, text: string, name: string) => (
    <ButtonBase
      key={name}
      aria-label={name}
      aria-current={target === page ? 'page' : undefined}
      onClick={() => onChange(target)}
      sx={{
        minWidth: 32,
        height: 32,
        px: 0.5,
        borderRadius: 2,
        fontSize: 14,
        fontWeight: 600,
        color: 'primary.main',
        '&:hover': { bgcolor: 'primary.light' },
        '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' },
        '&[aria-current], &[aria-current]:hover': { bgcolor: 'primary.main', color: '#fff' },
      }}
    >
      {text}
    </ButtonBase>
  );
  return (
    <Box
      component="nav"
      aria-label={label}
      sx={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 0.5, mt: 1 }}
    >
      {previous && button(previous, '…', 'Poprzednie strony')}
      {pages.map((n) => button(n, String(n), `Strona ${n}`))}
      {next && button(next, '…', 'Następne strony')}
    </Box>
  );
}
