import { ContactMessage } from '../types';

/** Otwiera odpowiedź w programie pocztowym; pusty tekst, gdy nie ma adresu. */
export function replyUrl({ reporterEmail, subject }: ContactMessage): string {
  if (!reporterEmail) return '';
  // Małpa zostaje czytelna, a reszta nie może dopisać własnych pól do wiadomości.
  const to = encodeURIComponent(reporterEmail).replace('%40', '@');
  return `mailto:${to}?subject=${encodeURIComponent(`Re: ${subject}`)}`;
}
