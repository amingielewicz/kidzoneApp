/**
 * 🎯 Cel: Ostatnia aktywność kont na podstawie danych Firebase Auth.
 * ✅ Gwarancje: Funkcja czysta; zwraca tylko UID i czas, bez e-maili i innych danych konta.
 */

interface AuthAccount {
  uid: string;
  metadata: {lastSignInTime?: string | null; lastRefreshTime?: string | null};
}

/**
 * Późniejszy z czasów logowania i odświeżenia sesji. Sesja odświeża się co około godzinę
 * używania. Konta, które nigdy się nie zalogowały, są pomijane.
 */
export function lastActivity(accounts: AuthAccount[]): Record<string, number> {
  const result: Record<string, number> = {};
  for (const {uid, metadata} of accounts) {
    const times = [metadata.lastSignInTime, metadata.lastRefreshTime]
      .map((time) => Date.parse(time ?? ""))
      .filter((millis) => millis > 0);
    if (times.length > 0) result[uid] = Math.max(...times);
  }
  return result;
}
