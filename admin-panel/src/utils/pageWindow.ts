const WINDOW = 10;

/** Numery stron w bieżącej dziesiątce oraz strony, do których prowadzą „…” po bokach. */
export function pageWindow(page: number, total: number) {
  const start = Math.floor((page - 1) / WINDOW) * WINDOW + 1;
  const end = Math.min(start + WINDOW - 1, total);
  return {
    pages: Array.from({ length: Math.max(0, end - start + 1) }, (_, i) => start + i),
    previous: start > 1 ? start - 1 : null,
    next: end < total ? end + 1 : null,
  };
}
