// Wymagania hasła. Muszą być takie same jak w aplikacji (`PasswordPolicy.kt`) i w zasadach haseł Firebase Auth.

export const MIN_LENGTH = 8;

// Tylko te znaki Firebase uznaje za specjalne, więc np. „+” i „=” się nie liczą.
const SPECIAL_CHARACTERS = '^$*.[]{}()?"!@#%&/\\,><\':;|_~`-';

/** Zwraca, które wymagania spełnia hasło. */
export function checkPassword(password) {
  return {
    length: password.length >= MIN_LENGTH,
    lowercase: /\p{Lowercase}/u.test(password),
    uppercase: /\p{Uppercase}/u.test(password),
    special: [...password].some((character) => SPECIAL_CHARACTERS.includes(character)),
  };
}
