import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';

/**
 * Otwiera pozycję wskazaną w adresie (`?id=`), np. po kliknięciu na pulpicie.
 * Potem usuwa `id` z adresu, żeby odświeżenie strony nie otwierało jej ponownie.
 */
export function useLinkedDetail<T extends { id: string }>(
  items: T[] | undefined,
  open: (item: T) => void,
) {
  const [searchParams, setSearchParams] = useSearchParams();
  const id = searchParams.get('id');

  useEffect(() => {
    if (!id || !items) return;
    const item = items.find((i) => i.id === id);
    if (item) open(item);
    setSearchParams(
      (prev) => {
        prev.delete('id');
        return prev;
      },
      { replace: true },
    );
  }, [id, items, open, setSearchParams]);
}
