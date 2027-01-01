import {escapeHtml} from "./adminHelpers";
import {wrapInTemplate} from "./emailTemplate";

/**
 * 🎯 Cel: Treść odpowiedzi administratora na wiadomość z formularza kontaktowego.
 * ✅ Gwarancje: Funkcje czyste; teksty są zabezpieczone przed wstrzyknięciem HTML.
 */

export const REPLY_MAX_LENGTH = 2000;

/** Pusty tekst, gdy odpowiedzi brak lub jest za długa. */
export function replyText(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  return text.length <= REPLY_MAX_LENGTH ? text : "";
}

const multiline = (text: string) => escapeHtml(text).replace(/\r?\n/g, "<br>");

export function replyEmail(
  name: string,
  original: {subject: string; message: string},
  reply: string,
): {subject: string; html: string} {
  return {
    // Nowa linia w temacie mogłaby dopisać nagłówki do e-maila.
    subject: `[kidZone] Re: ${original.subject.replace(/[\r\n]+/g, " ")}`,
    html: wrapInTemplate("Odpowiedź na Twoją wiadomość", `
      <p>Cześć, ${escapeHtml(name || "Użytkowniku")}.</p>
      <p>${multiline(reply)}</p>
      <p>Pozdrawiamy<br>Zespół kidZone</p>
      <table>
        <tr><td>Twoja wiadomość:</td><td>${escapeHtml(original.subject)}<br>${multiline(original.message)}</td></tr>
      </table>
      <p>Aby napisać do nas ponownie, użyj formularza kontaktowego w aplikacji.</p>
    `),
  };
}
