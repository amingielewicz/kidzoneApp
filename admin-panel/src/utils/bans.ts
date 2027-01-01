/** `0` lub brak to konto aktywne, `-1` blokada stała, wartość dodatnia to jej koniec. */
export function isBanned(bannedUntilMillis: number | undefined, now = Date.now()): boolean {
  return bannedUntilMillis === -1 || (bannedUntilMillis ?? 0) > now;
}
