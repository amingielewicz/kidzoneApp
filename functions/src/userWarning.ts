import {escapeHtml} from "./adminHelpers";
import {wrapInTemplate} from "./emailTemplate";

/**
 * 🎯 Cel: Treść ostrzeżenia, które administrator wysyła przed blokadą konta.
 * ✅ Gwarancje: Funkcje czyste; nazwa i powód są zabezpieczone przed wstrzyknięciem HTML.
 */

export const WARNING_REASON_MAX_LENGTH = 500;
const CONSEQUENCE = "Kolejne naruszenie regulaminu spowoduje blokadę konta.";

/** Pusty tekst, gdy powodu brak lub jest za długi. */
export function warningReason(value: unknown): string {
  const reason = typeof value === "string" ? value.trim() : "";
  return reason.length <= WARNING_REASON_MAX_LENGTH ? reason : "";
}

/** Najpierw konsekwencja, bo telefon pokazuje tylko początek powiadomienia. */
export function warningPush(reason: string): Record<string, string> {
  return {type: "account_warning", title: "Ostrzeżenie od kidZone", body: `${CONSEQUENCE} Powód: ${reason}`};
}

export function warningEmail(name: string, reason: string): {subject: string; html: string} {
  return {
    subject: "[kidZone] Ostrzeżenie dotyczące Twojego konta",
    html: wrapInTemplate("Ostrzeżenie", `
      <p>Cześć, ${escapeHtml(name || "Użytkowniku")}.</p>
      <p>Twoje działania w aplikacji kidZone naruszyły regulamin.</p>
      <table>
        <tr><td>Powód:</td><td>${escapeHtml(reason)}</td></tr>
      </table>
      <p><strong>${CONSEQUENCE}</strong></p>
      <p>Jeśli uważasz, że to pomyłka, skontaktuj się z nami odpowiadając na ten email.</p>
    `),
  };
}
