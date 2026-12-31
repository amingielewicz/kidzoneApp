import { createTheme } from '@mui/material';

/** Kolory z aplikacji (`Color.kt`) i logo. */
export const theme = createTheme({
  palette: {
    primary: { main: '#1565C0', light: '#E3F0FC' },
    secondary: { main: '#C2410C' },
    success: { main: '#2E7D32' },
    background: { default: '#F0F4F8' },
    text: { primary: '#1A1A1A', secondary: '#4B5563' },
    divider: '#E5E7EB',
  },
  shape: { borderRadius: 10 },
  typography: {
    fontFamily: ['-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto', 'sans-serif'].join(
      ',',
    ),
    h4: { fontSize: '1.75rem', fontWeight: 700 },
    h6: { fontSize: '1.05rem', fontWeight: 600 },
    button: { textTransform: 'none', fontWeight: 600 },
  },
  components: {
    MuiPaper: { defaultProps: { elevation: 0 } },
    MuiAppBar: { defaultProps: { elevation: 0 } },
    // Na telefonie tabela przewija się w bok, zamiast ściskać kolumny.
    MuiTableContainer: { styleOverrides: { root: { '& > table': { minWidth: 820 } } } },
    MuiCard: { defaultProps: { variant: 'outlined' } },
    MuiTableCell: {
      styleOverrides: {
        head: ({ theme: t }) => ({
          fontWeight: 600,
          color: t.palette.text.secondary,
          backgroundColor: '#F8F9FA',
          whiteSpace: 'nowrap',
        }),
      },
    },
    MuiTableRow: { styleOverrides: { root: { '&:last-child td': { borderBottom: 0 } } } },
    MuiTab: { styleOverrides: { root: { textTransform: 'none', fontWeight: 600 } } },
    MuiButton: { defaultProps: { disableElevation: true } },
    MuiDialogTitle: { styleOverrides: { root: { fontSize: '1.15rem', fontWeight: 600 } } },
  },
});
