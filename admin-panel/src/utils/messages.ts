import { ContactMessage, ReplyLanguage } from '../types';

/** Te same wartości co w `functions/src/messageReply.ts`. */
export const REPLY_MAX_LENGTH = 2000;
export const ATTACHMENTS_MAX_COUNT = 5;
export const ATTACHMENTS_MAX_BYTES = 10 * 1024 * 1024;
export const ATTACHMENT_TYPES = '.jpg,.jpeg,.png,.gif,.webp,.pdf,.txt,.csv,.doc,.docx,.xls,.xlsx';

type FileInfo = Pick<File, 'name' | 'size'>;

/** Komunikat, dlaczego plików nie można wysłać; pusty, gdy wszystko jest w porządku. */
export function attachmentsError(files: FileInfo[]): string {
  const allowed = ATTACHMENT_TYPES.split(',');
  const bad = files.find((f) => !allowed.some((type) => f.name.toLowerCase().endsWith(type)));
  if (bad) return `Nie można dołączyć pliku „${bad.name}”. Dozwolone są zdjęcia i dokumenty.`;
  const empty = files.find((f) => f.size === 0);
  if (empty) return `Plik „${empty.name}” jest pusty.`;
  if (files.length > ATTACHMENTS_MAX_COUNT) {
    return `Można dołączyć najwyżej ${ATTACHMENTS_MAX_COUNT} plików.`;
  }
  if (files.reduce((sum, f) => sum + f.size, 0) > ATTACHMENTS_MAX_BYTES) {
    return 'Załączniki mogą mieć razem najwyżej 10 MB.';
  }
  return '';
}

export interface ReplyDraft {
  text: string;
  language: ReplyLanguage;
  files: File[];
}

export function canSend({ text, files }: ReplyDraft): boolean {
  const length = text.trim().length;
  return length > 0 && length <= REPLY_MAX_LENGTH && !attachmentsError(files);
}

export function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/** Otwiera odpowiedź w programie pocztowym; pusty tekst, gdy nie ma adresu. */
export function replyUrl({ reporterEmail, subject }: ContactMessage): string {
  if (!reporterEmail) return '';
  // Małpa zostaje czytelna, a reszta nie może dopisać własnych pól do wiadomości.
  const to = encodeURIComponent(reporterEmail).replace('%40', '@');
  return `mailto:${to}?subject=${encodeURIComponent(`Re: ${subject}`)}`;
}
