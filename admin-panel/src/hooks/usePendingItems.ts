import { useEffect, useRef, useState } from 'react';
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  QueryDocumentSnapshot,
  startAfter,
  where,
} from 'firebase/firestore';
import { db } from '../services/firebase';
import {
  AnyReport,
  PlaceChangeRequest,
  reasonLabel,
  REPORT_COLLECTIONS,
  REPORT_KINDS,
  ReportKind,
} from '../types';
import { fieldLabel } from '../utils/changeLabels';

export const PENDING_PAGE_SIZE = 5;

const KIND_LABELS: Record<ReportKind, string> = {
  place: 'Miejsce',
  review: 'Opinia',
  photo: 'Zdjęcie',
  user: 'Użytkownik',
};

/** Wspólny wiersz dla zgłoszenia i propozycji zmian. */
export interface PendingItem {
  title: string;
  label: string;
  comment?: string;
  createdAtMillis: number;
  to: string;
}

/** Jedna kolekcja, doczytywana po kawałku od najnowszych. */
interface Source {
  name: string;
  toItem: (snapshot: QueryDocumentSnapshot) => PendingItem;
  items: PendingItem[];
  last?: QueryDocumentSnapshot;
  done: boolean;
}

function createSources(): Source[] {
  const reports = REPORT_KINDS.map(
    (kind, tab): Source => ({
      name: REPORT_COLLECTIONS[kind],
      toItem: (snapshot) => {
        const report = snapshot.data() as AnyReport;
        return {
          title: reasonLabel(kind, report.reason),
          label: KIND_LABELS[kind],
          comment: report.comment,
          createdAtMillis: report.createdAtMillis,
          to: `/reports?tab=${tab}&id=${snapshot.id}`,
        };
      },
      items: [],
      done: false,
    }),
  );
  const changes: Source = {
    name: 'place_change_requests',
    toItem: (snapshot) => {
      const request = snapshot.data() as PlaceChangeRequest;
      const fields = Object.keys(request.changes || {}).map(fieldLabel);
      return {
        title:
          request.type === 'LOCATION' ? 'Korekta lokalizacji' : fields.join(', ') || 'Brak zmian',
        label: 'Propozycja zmian',
        comment: request.comment,
        createdAtMillis: request.createdAtMillis,
        to: `/change-requests?id=${snapshot.id}`,
      };
    },
    items: [],
    done: false,
  };
  return [changes, ...reports];
}

/** Doczytuje tylko brakujące wpisy, żeby zmiana strony nie czytała bazy od nowa. */
async function loadUpTo(source: Source, count: number) {
  const missing = count - source.items.length;
  if (source.done || missing <= 0) return;
  const { docs } = await getDocs(
    query(
      collection(db, source.name),
      where('status', '==', 'pending'),
      orderBy('createdAtMillis', 'desc'),
      ...(source.last ? [startAfter(source.last)] : []),
      limit(missing),
    ),
  );
  source.items.push(...docs.map(source.toItem));
  source.last = docs[docs.length - 1] ?? source.last;
  source.done = docs.length < missing;
}

/** Strona oczekujących zgłoszeń i propozycji zmian, razem od najnowszych. */
export function usePendingItems(page: number) {
  const [state, setState] = useState<{ data: PendingItem[] | null; failed: boolean }>({
    data: null,
    failed: false,
  });
  const sources = useRef<Source[] | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let active = true;
    // Po kolei, bo dwa równoległe odczyty dopisałyby te same wpisy dwa razy.
    queue.current = queue.current.then(async () => {
      if (!active) return;
      const all = (sources.current ??= createSources());
      const end = page * PENDING_PAGE_SIZE;
      try {
        await Promise.all(all.map((source) => loadUpTo(source, end)));
        if (!active) return;
        const data = all
          .flatMap((source) => source.items)
          .sort((a, b) => b.createdAtMillis - a.createdAtMillis)
          .slice(end - PENDING_PAGE_SIZE, end);
        setState({ data, failed: false });
      } catch (err) {
        console.error('Failed to load pending items:', err);
        if (active) setState({ data: null, failed: true });
      }
    });
    return () => {
      active = false;
    };
  }, [page]);

  return state;
}
