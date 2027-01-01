const MESSAGES: Record<string, string> = {
  'auth/invalid-credential': 'Nieprawidłowy e-mail lub hasło.',
  'auth/invalid-email': 'Nieprawidłowy adres e-mail.',
  'auth/user-not-found': 'Nieprawidłowy e-mail lub hasło.',
  'auth/wrong-password': 'Nieprawidłowy e-mail lub hasło.',
  'auth/user-disabled': 'To konto zostało wyłączone.',
  'auth/too-many-requests': 'Zbyt wiele prób. Spróbuj ponownie za kilka minut.',
  'auth/network-request-failed': 'Brak połączenia z internetem.',
  'auth/popup-blocked': 'Przeglądarka zablokowała okno logowania Google.',
};

/** `null`, gdy użytkownik sam zamknął okno logowania. */
export function authErrorMessage(err: unknown): string | null {
  const code = (err as { code?: string } | null)?.code ?? '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return null;
  return MESSAGES[code] ?? 'Nie udało się zalogować. Spróbuj ponownie.';
}
