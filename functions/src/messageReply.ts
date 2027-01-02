import {escapeHtml} from "./adminHelpers";
import {EmailLanguage, wrapInTemplate} from "./emailTemplate";

/**
 * 🎯 Cel: Treść i załączniki odpowiedzi administratora na wiadomość z formularza kontaktowego.
 * ✅ Gwarancje: Funkcje czyste; teksty są zabezpieczone przed wstrzyknięciem HTML.
 */

export const REPLY_MAX_LENGTH = 2000;
export const ATTACHMENTS_MAX_COUNT = 5;
/** Gmail przyjmuje 25 MB już po zakodowaniu, więc zostaje zapas. */
export const ATTACHMENTS_MAX_BYTES = 10 * 1024 * 1024;
/** Gmail odrzuca całą wiadomość z programem lub skryptem, dlatego lista dozwolonych typów. */
const ATTACHMENT_EXTENSIONS = new Set([
  "jpg", "jpeg", "png", "gif", "webp", "pdf", "txt", "csv", "doc", "docx", "xls", "xlsx",
]);

export interface ReplyAttachment {
  filename: string;
  content: Buffer;
}

const TEXTS = {
  pl: {
    title: "Odpowiedź na Twoją wiadomość",
    greeting: (name: string) => `Cześć, ${name || "Użytkowniku"}.`,
    regards: "Pozdrawiamy",
    team: "Zespół kidZone",
    original: "Twoja wiadomość:",
    writeAgain: "Aby napisać do nas ponownie, użyj formularza kontaktowego w aplikacji.",
  },
  en: {
    title: "Reply to your message",
    greeting: (name: string) => name ? `Hi ${name},` : "Hi,",
    regards: "Best regards",
    team: "The kidZone team",
    original: "Your message:",
    writeAgain: "To write to us again, please use the contact form in the app.",
  },
};

/** Pusty tekst, gdy odpowiedzi brak lub jest za długa. */
export function replyText(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  return text.length <= REPLY_MAX_LENGTH ? text : "";
}

export function replyLanguage(value: unknown): EmailLanguage {
  return value === "en" ? "en" : "pl";
}

/** Załączniki z żądania (`[{name, data}]`, `data` w base64) albo `null`, gdy któryś jest nieprawidłowy. */
export function replyAttachments(value: unknown): ReplyAttachment[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > ATTACHMENTS_MAX_COUNT) return null;
  const attachments: ReplyAttachment[] = [];
  let bytes = 0;
  for (const item of value) {
    if (typeof item?.name !== "string" || typeof item?.data !== "string") return null;
    // Sama nazwa pliku, bez ścieżki i znaków sterujących.
    // eslint-disable-next-line no-control-regex
    const filename = item.name.replace(/[\u0000-\u001f\u007f]/g, "").split(/[\\/]/).pop().trim().slice(-150);
    const extension = filename.includes(".") ? filename.split(".").pop().toLowerCase() : "";
    const content = Buffer.from(item.data, "base64");
    bytes += content.length;
    if (!ATTACHMENT_EXTENSIONS.has(extension) || content.length === 0 || bytes > ATTACHMENTS_MAX_BYTES) return null;
    attachments.push({filename, content});
  }
  return attachments;
}

const multiline = (text: string) => escapeHtml(text).replace(/\r?\n/g, "<br>");

export function replyEmail(
  name: string,
  original: {subject: string; message: string},
  reply: string,
  language: EmailLanguage = "pl",
): {subject: string; html: string} {
  const texts = TEXTS[language];
  return {
    // Nowa linia w temacie mogłaby dopisać nagłówki do e-maila.
    subject: `[kidZone] Re: ${original.subject.replace(/[\r\n]+/g, " ")}`,
    html: wrapInTemplate(texts.title, `
      <p>${escapeHtml(texts.greeting(name))}</p>
      <p>${multiline(reply)}</p>
      <p>${texts.regards}<br>${texts.team}</p>
      <table>
        <tr><td>${texts.original}</td><td>${escapeHtml(original.subject)}<br>${multiline(original.message)}</td></tr>
      </table>
      <p>${texts.writeAgain}</p>
    `, language),
  };
}
