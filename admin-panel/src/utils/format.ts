export function formatDate(millis: number): string {
  return new Date(millis).toLocaleDateString('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function formatDateTime(millis: number): string {
  return new Date(millis).toLocaleString('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const HOUR_MS = 60 * 60 * 1000;

/** Sesja odświeża się co około godzinę, więc dokładniej nie da się stwierdzić, kto teraz korzysta. */
export function isRecentlyActive(millis: number | undefined, now = Date.now()): boolean {
  return !!millis && now - millis < HOUR_MS;
}

export type SortDir = 'asc' | 'desc';

/** Porównuje teksty po polsku (bez względu na wielkość liter), a resztę jako liczby. */
export function compareValues(a: unknown, b: unknown, dir: SortDir): number {
  const result =
    typeof a === 'string' || typeof b === 'string'
      ? String(a ?? '').localeCompare(String(b ?? ''), 'pl', { sensitivity: 'base' })
      : Number(a ?? 0) - Number(b ?? 0);
  return dir === 'asc' ? result : -result;
}
