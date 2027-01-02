/**
 * 🎯 Cel: Wspólny wygląd e-maili kidZone oraz treści e-maili logowania.
 *
 * Style są wpisane w znaczniki, a układ zbudowany z tabel, bo wiele programów pocztowych
 * pomija `<style>`. Logo to plik ze strony kidZone (`public/assets`).
 *
 * ✅ Gwarancje: Funkcje czyste; dane od użytkownika w `title` i `body` trzeba wcześniej przepuścić przez `escapeHtml`.
 */
import {escapeHtml} from "./adminHelpers";

const LOGO_URL = "https://playground-705e7162.web.app/assets/kidzone-logo.png";
const FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;";

export type EmailLanguage = "pl" | "en";
export type AuthEmailType = "verify" | "reset" | "change";

const FRAME = {
  pl: {tagline: "Mapa miejsc przyjaznych dzieciom", footer: "Ta wiadomość została wysłana automatycznie przez kidZone."},
  en: {tagline: "Map of kid-friendly places", footer: "This message was sent automatically by kidZone."},
};

/** Przycisk widoczny także w Outlooku (tło na komórce tabeli). */
export function emailButton(url: string, label: string): string {
  return "<table role=\"presentation\" cellpadding=\"0\" cellspacing=\"0\" align=\"center\" style=\"margin:24px auto;\">" +
    "<tr><td bgcolor=\"#1565C0\" style=\"border-radius:24px;\">" +
    `<a href="${escapeHtml(url)}" target="_blank" style="display:inline-block;padding:14px 32px;${FONT}` +
    `font-size:16px;font-weight:600;color:#ffffff;text-decoration:none;">${escapeHtml(label)}</a></td></tr></table>`;
}

/** Dopisuje style do prostych znaczników; znaczniki z własnymi atrybutami zostają bez zmian. */
function inlineStyles(body: string): string {
  const cell = "border-bottom:1px solid #ECEFF1;font-size:14px;vertical-align:top;";
  return body
    .replace(/<p>/g, "<p style=\"margin:0 0 16px;\">")
    .replace(/<ul>/g, "<ul style=\"margin:0 0 16px;padding-left:20px;\">")
    .replace(/<li>/g, "<li style=\"margin-bottom:8px;\">")
    .replace(/<table>/g, "<table cellpadding=\"0\" cellspacing=\"0\" width=\"100%\" " +
      "style=\"margin:0 0 16px;border-collapse:collapse;\">")
    .replace(/<tr><td>/g, `<tr><td style="padding:10px 12px 10px 0;${cell}font-weight:600;color:#5F6B76;width:130px;">`)
    .replace(/<td>/g, `<td style="padding:10px 0;${cell}word-break:break-word;">`);
}

/** Składa pełny e-mail: logo, tytuł, treść i stopka. */
export function wrapInTemplate(title: string, body: string, language: EmailLanguage = "pl"): string {
  const {tagline, footer} = FRAME[language];
  return `<!DOCTYPE html>
<html lang="${language}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body style="margin:0;padding:0;background:#F3F6F9;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" bgcolor="#F3F6F9"><tr><td align="center" style="padding:24px 12px;">
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;">
      <tr><td align="center" bgcolor="#FFF3E6" style="padding:0 24px 24px;${FONT}">
        <img src="${LOGO_URL}" width="160" height="160" alt="" style="display:block;border:0;margin:0 auto;">
        <div style="font-size:28px;line-height:1.2;font-weight:700;color:#23424A;">kidZone</div>
        <div style="font-size:14px;color:#5F6B76;margin-top:4px;">${tagline}</div>
      </td></tr>
      <tr><td style="padding:32px 28px 16px;${FONT}font-size:16px;line-height:1.55;color:#2B3640;">
        <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#23424A;">${title}</h1>
        ${inlineStyles(body)}
      </td></tr>
      <tr><td align="center" style="padding:16px 28px 24px;border-top:1px solid #ECEFF1;${FONT}font-size:12px;color:#5F6B76;">${footer}</td></tr>
    </table>
  </td></tr></table>
</body>
</html>`;
}

type AuthEmailText = {
  subject: string;
  title: string;
  intro: string;
  button: string;
  ignore: string;
};

const AUTH_TEXTS: Record<EmailLanguage, Record<AuthEmailType, AuthEmailText>> = {
  pl: {
    verify: {
      subject: "Potwierdź adres e-mail w kidZone",
      title: "Potwierdź swój adres e-mail",
      intro: "Dziękujemy za założenie konta. Został jeden krok: potwierdź, że to Twój adres.",
      button: "Potwierdź adres",
      ignore: "Jeśli to nie Ty zakładasz konto w kidZone, zignoruj tę wiadomość.",
    },
    reset: {
      subject: "Ustaw nowe hasło w kidZone",
      title: "Ustaw nowe hasło",
      intro: "Otrzymaliśmy prośbę o zmianę hasła do Twojego konta. Kliknij przycisk i wpisz nowe hasło.",
      button: "Ustaw nowe hasło",
      ignore: "Jeśli to nie Twoja prośba, zignoruj tę wiadomość. Hasło się nie zmieni.",
    },
    change: {
      subject: "Potwierdź nowy adres e-mail w kidZone",
      title: "Potwierdź nowy adres e-mail",
      intro: "Ten adres ma zastąpić dotychczasowy adres konta kidZone. Zmiana nastąpi dopiero po potwierdzeniu.",
      button: "Potwierdź nowy adres",
      ignore: "Jeśli to nie Twoja prośba, zignoruj tę wiadomość. Adres konta się nie zmieni.",
    },
  },
  en: {
    verify: {
      subject: "Confirm your email address for kidZone",
      title: "Confirm your email address",
      intro: "Thanks for creating an account. There is one step left: confirm that this address is yours.",
      button: "Confirm address",
      ignore: "If you are not creating a kidZone account, ignore this message.",
    },
    reset: {
      subject: "Set a new kidZone password",
      title: "Set a new password",
      intro: "We received a request to change your account password. Tap the button and enter a new one.",
      button: "Set a new password",
      ignore: "If you did not ask for this, ignore this message. Your password will not change.",
    },
    change: {
      subject: "Confirm your new kidZone email address",
      title: "Confirm your new email address",
      intro: "This address is about to replace the current one on a kidZone account. Nothing changes until you confirm.",
      button: "Confirm new address",
      ignore: "If you did not ask for this, ignore this message. The account address will not change.",
    },
  },
};

/**
 * Zamienia stronę Firebase na stronę kidZone (`public/account-action.html`), która jest po polsku
 * i pokazuje nasze wymagania hasła. Domena zostaje z linku: klucz API strony działa tylko na niej.
 */
function pageLink(link: string, language: EmailLanguage): string {
  const source = new URL(link).searchParams;
  const url = new URL("/account-action", link);
  url.searchParams.set("mode", source.get("mode") ?? "");
  url.searchParams.set("oobCode", source.get("oobCode") ?? "");
  url.searchParams.set("lang", language);
  return url.toString();
}

/** Buduje e-mail weryfikacyjny, resetu hasła albo zmiany adresu. */
export function authEmail(
  type: AuthEmailType,
  language: EmailLanguage,
  name: string,
  link: string
): {subject: string; html: string; text: string} {
  const content = AUTH_TEXTS[language][type];
  const hello = language === "pl" ? "Cześć" : "Hi";
  const greeting = name ? `${hello}, ${name}!` : `${hello}!`;
  const url = pageLink(link, language);
  const html = wrapInTemplate(content.title, `
        <p>${escapeHtml(greeting)}</p>
        <p>${content.intro}</p>
        ${emailButton(url, content.button)}
        <p style="margin:0 0 16px;font-size:14px;color:#5F6B76;">${content.ignore}</p>`, language);
  return {
    subject: content.subject,
    html,
    text: `${greeting}\n\n${content.intro}\n\n${content.button}: ${url}\n\n${content.ignore}\n`,
  };
}

/**
 * Nazwa do powitania albo "". Niepotwierdzony lub nowy adres może należeć do kogoś innego,
 * więc nie dostaje tekstu wpisanego przez właściciela konta.
 */
export function greetingName(type: AuthEmailType, user: {displayName?: string; emailVerified: boolean}): string {
  return type !== "change" && user.emailVerified ? user.displayName || "" : "";
}

/** Kod błędu Firebase Auth, np. `TOO_MANY_ATTEMPTS_TRY_LATER`; bez reszty odpowiedzi, bo może zawierać adres. */
export function authErrorReason(err: unknown): string {
  const {code, message} = (err ?? {}) as {code?: string; message?: string};
  return message?.match(/\b[A-Z]+(?:_[A-Z]+)+\b/)?.[0] ?? code ?? "unknown";
}

/**
 * E-mail na poprzedni adres po zmianie adresu konta. Wysyła go sam Firebase, więc treść wkleja się
 * w konsoli z pliku `docs/backend/email-address-changed.html`, a `%...%` uzupełnia Firebase.
 */
export function addressChangedTemplate(): string {
  const html = wrapInTemplate("Adres e-mail Twojego konta został zmieniony", `
        <p>Cześć!</p>
        <p>Adres logowania do kidZone zmieniono na <strong>%NEW_EMAIL%</strong>.</p>
        <p>Jeśli to Twoja zmiana, nie musisz nic robić. Jeśli nie, przywróć poprzedni adres i ustaw nowe hasło.</p>
        ${emailButton("%LINK%", "Przywróć poprzedni adres")}`);
  return html.slice(html.indexOf("<table"), html.indexOf("</body>")).trim() + "\n";
}

/** Najwyżej `max` wysyłek w ciągu ostatnich `minutes` minut. */
export interface SendLimit {
  max: number;
  minutes: number;
}

/** Zwraca wysyłki z najdłuższego okna razem z nową albo `null`, gdy któryś limit jest wyczerpany. */
export function nextSendTimes(previous: unknown, now: number, limits: SendLimit[]): number[] | null {
  const since = (minutes: number) => (Array.isArray(previous) ? previous : [])
    .filter((time): time is number => typeof time === "number" && time > now - minutes * 60 * 1000);
  if (limits.some(({max, minutes}) => since(minutes).length >= max)) return null;
  return [...since(Math.max(...limits.map(({minutes}) => minutes))), now];
}
