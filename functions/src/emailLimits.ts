import {createHash} from "node:crypto";
import type {Firestore} from "firebase-admin/firestore";
import {AuthEmailType, nextSendTimes, SendLimit} from "./emailTemplate";

// Dzienny limit chroni cudzą skrzynkę i limit wysyłki Gmaila przed kimś, kto cierpliwie ponawia co 15 minut.
const DAY_MINUTES = 24 * 60;
const PER_ADDRESS: SendLimit[] = [{max: 5, minutes: 60}];
const PER_IP: SendLimit[] = [{max: 30, minutes: 60}];
const RESETS_PER_ADDRESS: SendLimit[] = [{max: 5, minutes: 15}, {max: 10, minutes: DAY_MINUTES}];
const RESETS_PER_IP: SendLimit[] = [{max: 20, minutes: 15}, {max: 60, minutes: DAY_MINUTES}];
const CHANGES_PER_ACCOUNT: SendLimit[] = [{max: 3, minutes: DAY_MINUTES}];
/** Wspólny dla całej aplikacji i osobny od resetu hasła, który musi działać zawsze. */
const CHANGES_TOTAL: SendLimit[] = [{max: 50, minutes: DAY_MINUTES}];
const FAREWELLS_PER_ACCOUNT: SendLimit[] = [{max: 1, minutes: DAY_MINUTES}];
const FAREWELLS_PER_ADDRESS: SendLimit[] = [{max: 3, minutes: DAY_MINUTES}];

/** Licznik wysyłek. E-mail wychodzi, gdy wszystkie jego liczniki mają wolne miejsce. */
export interface EmailQuota {
  key: string;
  limits: SendLimit[];
}

/** Adres IP klienta. Ostatni wpis `X-Forwarded-For` dopisuje Google, wcześniejsze może podać sam klient. */
export function clientIp(forwardedFor: string | string[] | undefined, fallback = ""): string {
  const last = [forwardedFor ?? []].flat().join(",").split(",").pop()?.trim();
  return last || fallback;
}

/** Liczniki e-maila logowania. Wspólny jest ostatni, żeby odrzucone próby go nie zużywały. */
export function authEmailQuotas(type: AuthEmailType, recipient: string, ip: string, uid = ""): EmailQuota[] {
  const address = `${type}:${recipient.toLowerCase()}`;
  if (type === "reset") {
    return [{key: `reset-ip:${ip}`, limits: RESETS_PER_IP}, {key: address, limits: RESETS_PER_ADDRESS}];
  }
  const quotas = [{key: `ip:${ip}`, limits: PER_IP}, {key: address, limits: PER_ADDRESS}];
  if (type === "change") {
    quotas.push({key: `change-account:${uid}`, limits: CHANGES_PER_ACCOUNT}, {key: "change-total", limits: CHANGES_TOTAL});
  }
  return quotas;
}

/**
 * Jedno pożegnanie na konto. Licznik znika po dobie, ale sesja usuniętego konta
 * wygasa najpóźniej po godzinie, więc później nie da się już odtworzyć jego profilu.
 */
export function farewellQuotas(uid: string, recipient: string): EmailQuota[] {
  return [
    {key: `farewell-account:${uid}`, limits: FAREWELLS_PER_ACCOUNT},
    {key: `farewell:${recipient.toLowerCase()}`, limits: FAREWELLS_PER_ADDRESS},
  ];
}

export const ADMIN_EMAILS_PER_DAY = 50;

/** Powiadomienia do administratora, wszystkie razem. */
export const ADMIN_EMAIL_QUOTAS: EmailQuota[] =
  [{key: "admin-total", limits: [{max: ADMIN_EMAILS_PER_DAY, minutes: DAY_MINUTES}]}];

/** Jedna informacja na dobę, że limit powiadomień się wyczerpał. */
export const ADMIN_LIMIT_NOTICE_QUOTAS: EmailQuota[] =
  [{key: "admin-limit-notice", limits: [{max: 1, minutes: DAY_MINUTES}]}];

/** Wiadomości z formularza kontaktowego na konto. */
export function contactQuotas(uid: string): EmailQuota[] {
  return [{key: `contact:${uid}`, limits: [{max: 5, minutes: DAY_MINUTES}]}];
}

/** Liczy wysyłkę w `email_limits`; klucz jest skrótem, żeby nie zapisywać adresu ani IP. `false` = limit wyczerpany. */
export async function reserveEmail(db: Firestore, quotas: EmailQuota[]): Promise<boolean> {
  for (const {key, limits} of quotas) {
    const ref = db.collection("email_limits").doc(createHash("sha256").update(key).digest("hex"));
    const allowed = await db.runTransaction(async (tx) => {
      const now = Date.now();
      const times = nextSendTimes((await tx.get(ref)).data()?.sentAtMillis, now, limits);
      if (!times) return false;
      tx.set(ref, {sentAtMillis: times, updatedAtMillis: now});
      return true;
    });
    if (!allowed) return false;
  }
  return true;
}
