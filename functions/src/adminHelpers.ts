import Mailer from "nodemailer/lib/mailer";

/**
 * 🎯 Cel: Funkcje pomocnicze dla operacji administracyjnych i powiadomień.
 * ✅ Gwarancje: Bezpieczne formatowanie HTML, mapowanie technicznych kodów na czytelne etykiety.
 */

export type HttpRequestHeaders = {
  authorization?: string | string[];
};

const EMAIL_DECORATOR_FLAG = Symbol.for("kidzone.adminEmailDecoratorInstalled");

type MailOptions = {
  html?: string;
  subject?: string;
};

type MailerPrototype = {
  sendMail: (mailOptions: MailOptions, callback?: unknown) => unknown;
  [EMAIL_DECORATOR_FLAG]?: boolean;
};

function installAdminEmailDecorator(): void {
  const prototype = Mailer.prototype as MailerPrototype;
  if (prototype[EMAIL_DECORATOR_FLAG]) return;

  const originalSendMail = prototype.sendMail;
  prototype.sendMail = function sendMailWithChangeLabel(
    mailOptions: MailOptions,
    callback?: unknown
  ): unknown {
    const decoratedOptions: MailOptions = {...mailOptions};
    if (typeof decoratedOptions.html === "string") {
      decoratedOptions.html = decoratedOptions.html
        .replace(/Zmiana danych/g, "Propozycja zmiany danych");
    }
    if (typeof decoratedOptions.subject === "string") {
      decoratedOptions.subject = decoratedOptions.subject
        .replace(/Zmiana danych/g, "Propozycja zmiany danych");
    }
    return originalSendMail.call(this, decoratedOptions, callback);
  };
  prototype[EMAIL_DECORATOR_FLAG] = true;
}

installAdminEmailDecorator();

export function extractBearerToken(headers: HttpRequestHeaders): string | null {
  const rawAuthHeader = headers.authorization || "";
  const authHeader = Array.isArray(rawAuthHeader) ? rawAuthHeader[0] || "" : rawAuthHeader;
  if (!authHeader.startsWith("Bearer ")) {
    return null;
  }
  const token = authHeader.slice("Bearer ".length).trim();
  return token || null;
}

export function escapeHtml(text: unknown): string {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/** Zwraca adres tylko dla https, bo `photoUrl` w zgłoszeniu pochodzi od użytkownika. */
export function safePhotoUrl(url: unknown): string {
  return typeof url === "string" && url.startsWith("https://") ? url : "";
}

/**
 * Ścieżka zdjęcia miejsca lub opinii w naszym bucketcie. Pusta dla każdego innego adresu, bo `photoUrl`
 * pochodzi od użytkownika, a funkcja kasuje plik z pełnymi uprawnieniami.
 */
export function photoStoragePath(photoUrl: unknown, bucketName: string): string {
  try {
    const url = new URL(String(photoUrl));
    const [, bucket, file] = /^\/v0\/b\/([^/]+)\/o\/([^/]+)$/.exec(url.pathname) ?? [];
    if (url.origin !== "https://firebasestorage.googleapis.com" || bucket !== bucketName) return "";
    const path = decodeURIComponent(file);
    return /^(places|reviews)\/./.test(path) ? path : "";
  } catch {
    return "";
  }
}

/**
 * Adres do pożegnalnego maila z usuniętego `private/profile`. Pusty, gdy brak adresu
 * lub konto usunął administrator (wtedy wychodzi osobny email z powodem).
 */
export function farewellRecipient(profile: Record<string, unknown> | undefined): string {
  if (!profile || profile.deletedByAdmin === true) return "";
  return typeof profile.email === "string" ? profile.email.trim() : "";
}

/** Koniec blokady w polskim czasie; serwer działa w UTC. */
export function banEndText(bannedUntilMillis: number): string {
  return new Date(bannedUntilMillis).toLocaleDateString("pl-PL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Warsaw",
  });
}

/** Sprawdza warunek do `attempts` razy, z przerwą `delayMs` między próbami. */
export async function waitUntil(
  condition: () => Promise<boolean>,
  attempts: number,
  delayMs: number
): Promise<boolean> {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    if (await condition()) return true;
    if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  return false;
}

/** Średnia ocen zaokrąglona do 2 miejsc; 0 gdy brak opinii. */
export function averageRating(ratings: unknown[]): number {
  const valid = ratings.filter((r): r is number => typeof r === "number");
  if (valid.length === 0) return 0;
  return Math.round(valid.reduce((sum, r) => sum + r, 0) / valid.length * 100) / 100;
}

/**
 * Pola dokumentu (miejsce lub opinia) po usunięciu zdjęcia. Reguły nie pozwalają, by
 * przybywało zdjęć bez wpisu w `photoHashes`, a hash bez zdjęcia odrzucają.
 * Stary format `photoHashes` (lista) zostaje bez zmian.
 */
export function removePhotoFields(data: Record<string, unknown>, photoUrl: string): Record<string, unknown> {
  const urls = Array.isArray(data.photoUrls) ? data.photoUrls : [];
  const updates: Record<string, unknown> = {photoUrls: urls.filter((u) => u !== photoUrl)};
  for (const field of ["photoHashes", "photoUploadedBy"]) {
    const value = data[field];
    if (value && typeof value === "object" && !Array.isArray(value) && photoUrl in value) {
      updates[field] = Object.fromEntries(Object.entries(value).filter(([url]) => url !== photoUrl));
    }
  }
  return updates;
}

/**
 * Plik, którego `adminDeletePhoto` nie zdołała skasować. Zgłoszenie można też rozwiązać bez usuwania
 * zdjęcia; wtedy zdjęcie jest nadal używane i sprzątanie nie może go ruszyć.
 */
export function leftoverPhotoPath(report: Record<string, unknown>): string {
  return report.action === "deleted" && typeof report.leftoverFile === "string" ? report.leftoverFile : "";
}

export function mapReason(reason: string): string {
  const reasons: Record<string, string> = {
    "NOT_EXISTS": "Miejsce nie istnieje / zamknięte",
    "INAPPROPRIATE": "Nieodpowiednia treść (wulgaryzmy, reklama)",
    "DUPLICATE": "Duplikat innego miejsca",
    "FALSE_DATA": "Fałszywe dane (adres, udogodnienia)",
    "OTHER": "Inne",
  };
  return reasons[reason] || reason;
}

export function mapReviewReason(reason: string): string {
  const reasons: Record<string, string> = {
    "SPAM": "Spam / reklama",
    "OFFENSIVE": "Obraźliwa treść",
    "FALSE_INFO": "Fałszywe informacje",
    "NOT_RELEVANT": "Nie dotyczy tego miejsca",
    "OTHER": "Inne",
  };
  return reasons[reason] || reason;
}

export function mapPhotoReason(reason: string): string {
  const reasons: Record<string, string> = {
    "INAPPROPRIATE": "Nieodpowiednia treść",
    "NOT_RELEVANT": "Niezwiązane z miejscem",
    "COPYRIGHT": "Narusza prawa autorskie",
    "OFFENSIVE": "Obraźliwe / wulgarne",
    "OTHER": "Inne",
  };
  return reasons[reason] || reason;
}

/** Regulamin można zaakceptować dopiero w aplikacji, czyli po potwierdzeniu e-maila i pierwszym zalogowaniu. */
export function isFirstTermsAcceptance(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): boolean {
  return !Number(before.tosAcceptedAtMillis) && Number(after.tosAcceptedAtMillis) > 0;
}

export function mapUserReason(reason: string): string {
  const reasons: Record<string, string> = {
    "HARASSMENT": "Nękanie lub obrażanie innych",
    "SPAM": "Spam / reklama",
    "IMPERSONATION": "Podszywanie się pod kogoś",
    "INAPPROPRIATE_PROFILE": "Nieodpowiednia nazwa lub zdjęcie",
    "OTHER": "Inne",
  };
  return reasons[reason] || reason;
}

export function renderAdminResponse(title: string, message: string): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>kidZone Admin - ${escapeHtml(title)}</title>
  <style>
    body { margin: 0; padding: 40px 20px; background: #f5f8fb; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; text-align: center; }
    .card { max-width: 500px; margin: 0 auto; background: #fff; border-radius: 12px; padding: 32px; box-shadow: 0 2px 8px rgba(0,0,0,0.08); }
    h1 { color: #1976D2; margin-bottom: 12px; font-size: 24px; }
    p { color: #555; font-size: 16px; line-height: 1.5; }
    .logo { color: #1976D2; font-size: 14px; margin-top: 24px; font-weight: 600; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(message)}</p>
    <p class="logo">kidZone Admin Panel</p>
  </div>
</body>
</html>`;
}
