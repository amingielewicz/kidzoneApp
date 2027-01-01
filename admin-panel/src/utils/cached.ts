const clearers: Array<() => void> = [];

/** Zapamiętuje wyniki po ID do wylogowania, żeby nie płacić za ten sam odczyt wiele razy. */
export function cached<T>(fetcher: (id: string) => Promise<T>) {
  const results = new Map<string, Promise<T>>();
  onCachesCleared(() => results.clear());
  return {
    get(id: string): Promise<T> {
      const known = results.get(id);
      if (known) return known;
      const pending = fetcher(id);
      results.set(id, pending);
      // Błędu nie zapamiętujemy, więc następne wywołanie spróbuje ponownie.
      pending.catch(() => results.delete(id));
      return pending;
    },
    forget(id: string) {
      results.delete(id);
    },
  };
}

export function onCachesCleared(clear: () => void) {
  clearers.push(clear);
}

/** Po wylogowaniu, żeby następna osoba nie zobaczyła cudzych danych. */
export function clearCaches() {
  clearers.forEach((clear) => clear());
}
