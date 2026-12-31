import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { ThemeProvider, CssBaseline } from '@mui/material';
import App from './App';
import { AuthProvider } from './components/AuthProvider';
import { theme } from './theme';

// Po wdrożeniu nowej wersji otwarta karta nie znajdzie starych plików stron, więc ją odświeżamy.
// Najwyżej raz na minutę, żeby trwały błąd sieci nie zapętlił odświeżania.
window.addEventListener('vite:preloadError', (event) => {
  const last = Number(sessionStorage.getItem('kidzone:reloaded-at')) || 0;
  if (Date.now() - last < 60_000) return;
  event.preventDefault();
  sessionStorage.setItem('kidzone:reloaded-at', String(Date.now()));
  window.location.reload();
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <BrowserRouter>
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>
    </ThemeProvider>
  </React.StrictMode>,
);
