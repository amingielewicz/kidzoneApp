import {onDocumentCreated, onDocumentDeleted, onDocumentUpdated, onDocumentWritten} from "firebase-functions/v2/firestore";
import {onSchedule} from "firebase-functions/v2/scheduler";
import {HttpsError, onCall, onRequest} from "firebase-functions/v2/https";
import {defineSecret} from "firebase-functions/params";
import * as admin from "firebase-admin";
import {FieldValue} from "firebase-admin/firestore";
import * as nodemailer from "nodemailer";
import {createHash} from "node:crypto";
import {
  averageRating,
  escapeHtml,
  extractBearerToken,
  farewellRecipient,
  mapPhotoReason,
  mapReason,
  mapReviewReason,
  isFirstTermsAcceptance,
  mapUserReason,
  removePhotoFields,
  renderAdminResponse,
  safePhotoUrl,
  waitUntil,
  wasPhotoDeletedByAdmin,
} from "./adminHelpers";
import {anonymizeUserContent} from "./accountDeletion";
import {syncAdminClaim, USER_ROLES} from "./adminRole";
import {authEmail, AuthEmailType, emailButton, EmailLanguage, nextSendTimes, SendLimit, wrapInTemplate} from "./emailTemplate";
import {replyAttachments, replyEmail, replyLanguage, replyText} from "./messageReply";
import {lastActivity} from "./userActivity";
import {warningEmail, warningPush, warningReason} from "./userWarning";

admin.initializeApp();

const db = admin.firestore();

type HttpRequestLike = {
  headers: {
    authorization?: string | string[];
  };
};

type HttpResponseLike = {
  status: (code: number) => {
    send: (body: string) => void;
  };
};

type ReviewInfo = {
  comment: string;
  rating: number;
  authorName: string;
  placeId: string;
};

const CONTACT_SUBJECT_MIN_LENGTH = 3;
const CONTACT_SUBJECT_MAX_LENGTH = 80;
const CONTACT_MESSAGE_MIN_LENGTH = 10;
const CONTACT_MESSAGE_MAX_LENGTH = 1000;

function privateMessagingRef(userId: string) {
  return db.collection("users").doc(userId).collection("private").doc("messaging");
}

async function getFcmTokens(
  userId: string,
  legacyUserData?: admin.firestore.DocumentData
): Promise<string[]> {
  const messagingDoc = await privateMessagingRef(userId).get();
  const privateTokens = messagingDoc.data()?.fcmTokens;
  if (Array.isArray(privateTokens) && privateTokens.length > 0) {
    return privateTokens;
  }
  const legacyTokens = legacyUserData?.fcmTokens;
  if (!Array.isArray(legacyTokens) || legacyTokens.length === 0) {
    return [];
  }

  await privateMessagingRef(userId).set({
    userId,
    fcmTokens: admin.firestore.FieldValue.arrayUnion(...legacyTokens),
    updatedAtMillis: Date.now(),
  }, {merge: true});
  await db.collection("users").doc(userId).set({
    fcmTokens: admin.firestore.FieldValue.delete(),
  }, {merge: true});

  return legacyTokens;
}

/**
 * Weryfikuje czy request pochodzi od zalogowanego admina.
 * Zwraca UID admina lub null (+ wysyła error response).
 */
async function verifyAdminRequest(
  req: HttpRequestLike,
  res: HttpResponseLike
): Promise<string | null> {
  const idToken = extractBearerToken(req.headers);
  if (!idToken) {
    res.status(401).send(renderAdminResponse("Brak autoryzacji", "Wymagany token w nagłówku Authorization."));
    return null;
  }
  try {
    const decoded = await admin.auth().verifyIdToken(idToken);
    const uid = decoded.uid;

    // Claim ustawia tylko onAdminRoleChanged na podstawie `user_roles`
    if (decoded.admin === true) {
      return uid;
    }

    res.status(403).send(renderAdminResponse("Brak uprawnień", "Tylko administrator może wykonać tę akcję."));
    return null;
  } catch (err) {
    res.status(401).send(renderAdminResponse("Nieprawidłowy token", "Token wygasł lub jest nieprawidłowy."));
    return null;
  }
}

/**
 * Loguje akcje administracyjne do kolekcji audit_logs.
 */
async function logAudit(adminUid: string, action: string, details: Record<string, unknown>) {
  try {
    await db.collection("audit_logs").add({
      adminUid,
      action,
      details,
      timestamp: admin.firestore.FieldValue.serverTimestamp(),
    });
  } catch (err) {
    console.error("Failed to log audit:", err);
  }
}

const gmailEmail = defineSecret("GMAIL_EMAIL");
const gmailPassword = defineSecret("GMAIL_PASSWORD");
const adminEmail = defineSecret("ADMIN_EMAIL");

// --- Helpers ---

/** Przycisk do panelu i mały link do Firebase Console w e-mailach do administratora. */
function adminButtons(firestoreUrl: string, panelUrl = "https://kidzone-admin-panel.web.app/"): string {
  return emailButton(panelUrl, "Otwórz panel admina") +
    "<p style=\"margin:0 0 16px;text-align:center;font-size:13px;\">" +
    `<a href="${escapeHtml(firestoreUrl)}" style="color:#1565C0;">Otwórz w Firebase Console</a></p>`;
}

async function getPlaceName(placeId: string): Promise<string> {
  try {
    const doc = await db.collection("places").doc(placeId).get();
    return doc.exists ? (doc.data()?.name || "Bez nazwy") : "Nieznane miejsce";
  } catch {
    return "Nieznane miejsce";
  }
}

type UserContact = {
  exists: boolean;
  name: string;
  email: string;
  emailEnabled: boolean;
};

/**
 * Dane kontaktowe użytkownika. Email i zgoda na maile są w `users/{uid}/private/profile`
 * (reguły zabraniają ich w publicznym dokumencie); pola z `users/{uid}` to fallback dla starych kont.
 */
async function getUserContact(userId: string): Promise<UserContact> {
  const userRef = db.collection("users").doc(userId);
  const [userDoc, privateDoc] = await Promise.all([
    userRef.get(),
    userRef.collection("private").doc("profile").get(),
  ]);
  const userData = userDoc.data();
  const privateData = privateDoc.data();
  return {
    exists: userDoc.exists,
    name: userData?.name || "",
    email: privateData?.email || userData?.email || "",
    emailEnabled: (privateData?.emailNotificationsEnabled ?? userData?.emailNotificationsEnabled) !== false,
  };
}

async function getUserInfo(userId: string): Promise<string> {
  try {
    const {exists, name, email} = await getUserContact(userId);
    if (!exists) return "Nieznany";
    if (name && email) return `${name} (${email})`;
    return name || email || "Nieznany";
  } catch {
    return "Nieznany";
  }
}

async function getReviewInfo(reviewId: string): Promise<ReviewInfo> {
  try {
    const doc = await db.collection("reviews").doc(reviewId).get();
    if (!doc.exists) return {comment: "", rating: 0, authorName: "Nieznany", placeId: ""};
    const data = doc.data();
    return {
      comment: data?.comment || "",
      rating: data?.rating || 0,
      authorName: data?.authorName || "Anonim",
      placeId: data?.placeId || "",
    };
  } catch {
    return {comment: "", rating: 0, authorName: "Nieznany", placeId: ""};
  }
}

/**
 * 🎯 Cel: Bezpieczny zapis wiadomości z formularza kontaktowego aplikacji.
 * ⚡ Wyzwalacz (Trigger): Callable Function (onCall).
 * 📥 Wejście: { subject: string, message: string }.
 * ✅ Efekty uboczne: Zapis do kolekcji `contact_messages` (wyzwala onContactMessage).
 * 🛡️ Bezpieczeństwo: Wymaga uwierzytelnienia. Walidacja długości tekstu.
 */
export const submitContactMessage = onCall(
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError("unauthenticated", "Wymagane logowanie.");
    }

    const subject = String(request.data?.subject || "").trim();
    const message = String(request.data?.message || "").trim();
    if (
      subject.length < CONTACT_SUBJECT_MIN_LENGTH ||
      subject.length > CONTACT_SUBJECT_MAX_LENGTH ||
      message.length < CONTACT_MESSAGE_MIN_LENGTH ||
      message.length > CONTACT_MESSAGE_MAX_LENGTH
    ) {
      throw new HttpsError("invalid-argument", "Nieprawidłowa treść formularza.");
    }

    const authToken = (request.auth?.token || {}) as Record<string, unknown>;
    const docRef = await db.collection("contact_messages").add({
      reporterId: uid,
      reporterName: String(authToken.name || ""),
      reporterEmail: String(authToken.email || ""),
      subject,
      message,
      status: "new",
      emailRequested: true,
      emailStatus: "pending",
      createdAtMillis: Date.now(),
    });

    return {messageId: docRef.id};
  }
);

const AUTH_EMAILS_PER_ADDRESS: SendLimit[] = [{max: 5, minutes: 60}];
const AUTH_EMAILS_PER_IP: SendLimit[] = [{max: 30, minutes: 60}];
// Dzienny limit chroni cudzą skrzynkę i limit wysyłki Gmaila przed kimś, kto cierpliwie ponawia co 15 minut.
const DAY_MINUTES = 24 * 60;
const RESETS_PER_ADDRESS: SendLimit[] = [{max: 5, minutes: 15}, {max: 10, minutes: DAY_MINUTES}];
const RESETS_PER_IP: SendLimit[] = [{max: 20, minutes: 15}, {max: 60, minutes: DAY_MINUTES}];
const RECENT_LOGIN_SECONDS = 5 * 60;

/** Liczy wysyłki w `email_limits`; klucz jest skrótem, żeby nie zapisywać adresu ani IP. */
async function reserveAuthEmail(key: string, limits: SendLimit[]): Promise<void> {
  const ref = db.collection("email_limits").doc(createHash("sha256").update(key).digest("hex"));
  const allowed = await db.runTransaction(async (tx) => {
    const now = Date.now();
    const times = nextSendTimes((await tx.get(ref)).data()?.sentAtMillis, now, limits);
    if (!times) return false;
    tx.set(ref, {sentAtMillis: times, updatedAtMillis: now});
    return true;
  });
  if (!allowed) throw new HttpsError("resource-exhausted", "Za dużo wiadomości. Spróbuj później.");
}

/**
 * 🎯 Cel: E-maile logowania (weryfikacja, reset hasła, zmiana adresu) w szacie kidZone.
 * ⚡ Wyzwalacz (Trigger): Callable Function (onCall).
 * 📥 Wejście: { type: "verify" | "reset" | "change", language: "pl" | "en", email?: string }.
 * ✅ Efekty uboczne: Wysyłka e-maila, licznik w `email_limits`.
 * 🛡️ Bezpieczeństwo: "verify" i "change" wymagają zalogowania, a "change" także świeżego logowania.
 * "reset" jest publiczny, więc nie zdradza, czy konto istnieje. Limity na adres i na IP.
 * Gdy funkcja zawiedzie, klient wysyła standardowy e-mail Firebase.
 */
export const sendAuthEmail = onCall(
  {secrets: [gmailEmail, gmailPassword]},
  async (request) => {
    const type = request.data?.type as AuthEmailType;
    if (!["verify", "reset", "change"].includes(type)) {
      throw new HttpsError("invalid-argument", "Nieznany rodzaj wiadomości.");
    }
    const language: EmailLanguage = request.data?.language === "en" ? "en" : "pl";
    const requested = String(request.data?.email || "").trim();
    const accountEmail = type === "reset" ? requested : String(request.auth?.token.email || "");
    const recipient = type === "verify" ? accountEmail : requested;

    if (type !== "reset" && !request.auth) {
      throw new HttpsError("unauthenticated", "Wymagane logowanie.");
    }
    if (!accountEmail || recipient.length > 254 || !/^[^\s@,;<>]+@[^\s@,;<>]+$/.test(recipient)) {
      throw new HttpsError("invalid-argument", "Nieprawidłowy adres e-mail.");
    }
    if (type === "change" && Date.now() / 1000 - (request.auth?.token.auth_time || 0) > RECENT_LOGIN_SECONDS) {
      throw new HttpsError("failed-precondition", "Wymagane ponowne logowanie.");
    }

    const isReset = type === "reset";
    await reserveAuthEmail(
      `${isReset ? "reset-ip" : "ip"}:${request.rawRequest.ip}`,
      isReset ? RESETS_PER_IP : AUTH_EMAILS_PER_IP,
    );
    await reserveAuthEmail(
      `${type}:${recipient.toLowerCase()}`,
      isReset ? RESETS_PER_ADDRESS : AUTH_EMAILS_PER_ADDRESS,
    );

    let link: string;
    let name: string;
    try {
      name = (await admin.auth().getUserByEmail(accountEmail)).displayName || "";
      if (type === "verify") {
        link = await admin.auth().generateEmailVerificationLink(accountEmail);
      } else if (type === "reset") {
        link = await admin.auth().generatePasswordResetLink(accountEmail);
      } else {
        link = await admin.auth().generateVerifyAndChangeEmailLink(accountEmail, recipient);
      }
    } catch (err) {
      const code = (err as {code?: string}).code;
      if (type === "reset" && code === "auth/user-not-found") return {sent: true};
      console.error(`sendAuthEmail: ${type} link failed`, code);
      throw new HttpsError("internal", "Nie udało się przygotować wiadomości.");
    }

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {user: gmailEmail.value(), pass: gmailPassword.value()},
    });
    await transporter.sendMail({
      from: `kidZone <${gmailEmail.value()}>`,
      to: recipient,
      ...authEmail(type, language, name, link),
    });
    return {sent: true};
  }
);

// --- Trigger: formularz kontaktowy ---
export const onContactMessage = onDocumentCreated(
  {
    document: "contact_messages/{messageId}",
    secrets: [gmailEmail, gmailPassword, adminEmail],
  },
  async (event) => {
    const data = event.data?.data();
    if (!data) return;

    const messageId = event.params.messageId;
    const reporterId = data.reporterId || "";
    const reporterInfo = reporterId ? await getUserInfo(reporterId) : "Nieznany";
    const subject = data.subject || "(brak tematu)";
    const message = data.message || "";
    const reporterName = data.reporterName || "";
    const reporterEmail = data.reporterEmail || "";
    const projectId = process.env.GCLOUD_PROJECT || "playground-705e7162";
    const firestoreUrl =
      `https://console.firebase.google.com/project/${projectId}/firestore/data/contact_messages/${messageId}`;

    const html = wrapInTemplate("Nowa wiadomość z formularza kontaktowego", `
      <table>
        <tr><td>Temat:</td><td>${escapeHtml(subject)}</td></tr>
        <tr><td>Zgłaszający:</td><td>${escapeHtml(reporterInfo)}</td></tr>
        <tr><td>Nazwa z aplikacji:</td><td>${escapeHtml(reporterName || "(brak)")}</td></tr>
        <tr><td>Email konta:</td><td>${escapeHtml(reporterEmail || "(brak)")}</td></tr>
      </table>
      <h3 style="color:#1976D2; margin-top:16px;">Wiadomość:</h3>
      <p style="white-space:pre-wrap;">${escapeHtml(message)}</p>
      ${adminButtons(firestoreUrl)}
    `);

    try {
      const transporter = nodemailer.createTransport({
        service: "gmail",
        auth: {user: gmailEmail.value(), pass: gmailPassword.value()},
      });

      await transporter.sendMail({
        from: `kidZone <${gmailEmail.value()}>`,
        to: adminEmail.value(),
        subject: `[kidZone] Kontakt: ${subject}`,
        html,
      });

      await event.data?.ref.update({
        emailStatus: "sent",
        emailedAtMillis: Date.now(),
      });
      console.log(`Contact email sent for ${messageId}`);
    } catch (err) {
      await event.data?.ref.update({
        emailStatus: "failed",
        emailError: String(err).slice(0, 500),
        emailFailedAtMillis: Date.now(),
      });
      console.error(`Contact email failed for ${messageId}:`, err);
      throw err;
    }
  }
);

function mapCategory(category: string): string {
  const categories: Record<string, string> = {
    "PLAYGROUND": "Plac zabaw",
    "PLAY_ROOM": "Sala zabaw",
    "CAFE": "Kawiarnia rodzinna",
    "RESTAURANT": "Restauracja",
    "PARK": "Park",
    "ATTRACTION": "Atrakcja",
    "OTHER": "Inne",
  };
  return categories[category] || category;
}

function mapAmenities(amenities: string[]): string {
  const amenityNames: Record<string, string> = {
    "CHANGING_TABLE": "Przewijak",
    "TOILET": "Czysta toaleta",
    "STROLLER_ACCESS": "Dostęp dla wózka",
    "PARKING": "Parking",
    "FENCING": "Ogrodzenie",
    "SOFT_SURFACE": "Miękka nawierzchnia",
    "SHADED_BENCHES": "Ławki w cieniu",
    "TODDLER_ZONE": "Strefa 0\u20133",
    "CAR_FREE_AREA": "Brak ruchu samochodowego",
    "KIDS_MENU": "Menu dziecięce",
    "HIGH_CHAIR": "Krzesełka do karmienia",
    "KIDS_TABLEWARE": "Naczynia dziecięce",
    "FAST_SERVICE": "Szybka obsługa",
    "KIDS_ENTERTAINMENT": "Kredki, zabawki",
    "KIDS_CORNER_VISIBLE": "Kącik widoczny od stolika",
    "AGE_ZONES": "Podział na strefy wiekowe",
    "ANIMATOR": "Animator",
    "MONITORING": "Monitoring",
    "TOY_SANITIZATION": "Dezynfekcja zabawek",
    "PARENT_ZONE": "Strefa dla rodziców",
    "LOCKERS": "Szafki na rzeczy",
    "SOFT_PROTECTION": "Miękkie zabezpieczenia",
    "QUIET_FEEDING": "Ciche miejsce do karmienia",
    "MICROWAVE": "Mikrofal\u00F3wka",
    "NO_LOUD_MUSIC": "Bez głośnej muzyki",
    "SENSORY_TOYS": "Zabawki sensoryczne",
    "PICNIC_AREA": "Strefa piknikowa",
    "SAFE_PATHS": "Bezpieczne alejki",
    "DRINKING_WATER": "Woda pitna",
    "BREASTFEEDING_AREA": "Miejsce do karmienia piersią",
    "GOOD_LIGHTING": "Dobre oświetlenie",
    "STROLLER_RENTAL": "Wypożyczalnia wózków",
    "REST_AREAS": "Strefy odpoczynku",
    "FAMILY_FAST_TRACK": "Priorytet dla rodzin",
    "PARENT_CHILD_ROOM": "Pokój rodzic + dziecko",
    "LOST_CHILD_POINT": "Punkt zgubionych dzieci",
    "WIDE_DOORS": "Szerokie drzwi",
    "FAMILY_PARKING": "Miejsca parkingowe family",
    "KID_FRIENDLY_SIGNS": "Oznaczenia dla dzieci",
    "WIFI": "WiFi",
    "QUIET_AREAS": "Strefy ciszy",
  };
  return amenities.map((a) => amenityNames[a] || a).join(", ");
}

// --- Trigger: zgłoszenie naruszenia ---
export const onPlaceReport = onDocumentCreated(
  {
    document: "place_reports/{reportId}",
    secrets: [gmailEmail, gmailPassword, adminEmail],
  },
  async (event) => {
    const data = event.data?.data();
    if (!data) return;

    const placeId = data.placeId || "";
    const reporterId = data.reporterId || "";

    const [placeInfo, reporterInfo] = await Promise.all([
      getPlaceName(placeId),
      getUserInfo(reporterId),
    ]);

    const reason = mapReason(data.reason || "");
    const comment = data.comment || "";
    const projectId = process.env.GCLOUD_PROJECT || "playground-705e7162";
    const firestoreUrl =
      `https://console.firebase.google.com/project/${projectId}/firestore/data/place_reports/${event.params.reportId}`;

    const html = wrapInTemplate("Nowe zgłoszenie naruszenia", `
      <table>
        <tr><td>Miejsce:</td><td>${escapeHtml(placeInfo)}</td></tr>
        <tr><td>Powód:</td><td>${escapeHtml(reason)}</td></tr>
        <tr><td>Komentarz:</td><td>${escapeHtml(comment || "(brak)")}</td></tr>
        <tr><td>Zgłaszający:</td><td>${escapeHtml(reporterInfo)}</td></tr>
      </table>
      ${adminButtons(firestoreUrl)}
    `);

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {user: gmailEmail.value(), pass: gmailPassword.value()},
    });

    await transporter.sendMail({
      from: `kidZone <${gmailEmail.value()}>`,
      to: adminEmail.value(),
      subject: `[kidZone] Zgłoszenie: ${placeInfo}`,
      html,
    });

    console.log(`Email sent for report ${event.params.reportId}`);
  }
);

// --- Trigger: propozycja zmiany ---
export const onPlaceChangeRequest = onDocumentCreated(
  {
    document: "place_change_requests/{requestId}",
    secrets: [gmailEmail, gmailPassword, adminEmail],
  },
  async (event) => {
    const data = event.data?.data();
    if (!data) return;

    const placeId = data.placeId || "";
    const requesterId = data.requesterId || "";
    const type = data.type || "EDIT";
    const changes = data.changes || {};

    const [placeInfo, requesterInfo] = await Promise.all([
      getPlaceName(placeId),
      getUserInfo(requesterId),
    ]);

    const projectId = process.env.GCLOUD_PROJECT || "playground-705e7162";
    const firestoreUrl =
      `https://console.firebase.google.com/project/${projectId}/firestore/data/place_change_requests/${event.params.requestId}`;

    const typeLabel = type === "LOCATION" ? "Korekta lokalizacji" : "Zmiana danych";

    let changesHtml = "";
    for (const [key, value] of Object.entries(changes)) {
      let displayValue: string;
      if (key === "category") {
        displayValue = mapCategory(value as string);
      } else if (key === "amenities" && Array.isArray(value)) {
        displayValue = mapAmenities(value as string[]);
      } else {
        displayValue = String(value);
      }
      const keyLabel: Record<string, string> = {
        "name": "Nazwa",
        "description": "Opis",
        "category": "Kategoria",
        "amenities": "Udogodnienia",
        "latitude": "Szerokość geo.",
        "longitude": "Długość geo.",
        "address": "Adres",
      };
      changesHtml += `<tr><td>${escapeHtml(keyLabel[key] || key)}:</td><td>${escapeHtml(displayValue)}</td></tr>`;
    }

    const html = wrapInTemplate(`${typeLabel}`, `
      <table>
        <tr><td>Miejsce:</td><td>${escapeHtml(placeInfo)}</td></tr>
        <tr><td>Zgłaszający:</td><td>${escapeHtml(requesterInfo)}</td></tr>
      </table>
      <h3 style="color:#1976D2; margin-top:16px;">Proponowane zmiany:</h3>
      <table>
        ${changesHtml}
      </table>
      ${adminButtons(firestoreUrl)}
    `);

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {user: gmailEmail.value(), pass: gmailPassword.value()},
    });

    await transporter.sendMail({
      from: `kidZone <${gmailEmail.value()}>`,
      to: adminEmail.value(),
      subject: `[kidZone] ${typeLabel}: ${placeInfo}`,
      html,
    });

    console.log(`Email sent for change request ${event.params.requestId}`);
  }
);

/** Zapamiętuje w profilu prywatnym, że powitanie poszło. Zdarzenia mogą przyjść dwa razy, a e-mail ma być jeden. */
async function claimWelcomeEmail(userId: string): Promise<boolean> {
  const profileRef = db.collection("users").doc(userId).collection("private").doc("profile");
  return db.runTransaction(async (tx) => {
    const profile = await tx.get(profileRef);
    if (!profile.exists || profile.data()?.welcomeEmailSentAtMillis) return false;
    tx.update(profileRef, {welcomeEmailSentAtMillis: Date.now()});
    return true;
  });
}

async function sendWelcomeEmail(userId: string, userName: string): Promise<void> {
  try {
    const {email, emailVerified} = await admin.auth().getUser(userId);
    if (!email || !emailVerified) {
      console.log(`Welcome email skipped for ${userId} - email not verified`);
      return;
    }
    if (!await claimWelcomeEmail(userId)) return;

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {user: gmailEmail.value(), pass: gmailPassword.value()},
    });
    await transporter.sendMail({
      from: `kidZone <${gmailEmail.value()}>`,
      to: email,
      subject: "Witaj w kidZone! 🐻",
      html: wrapInTemplate(`Cześć, ${escapeHtml(userName)}!`, `
        <p>Dziękujemy za dołączenie do społeczności kidZone.</p>
        <p>Teraz możesz:</p>
        <ul>
          <li>Odkrywać miejsca przyjazne dzieciom w okolicy</li>
          <li>Dodawać własne miejsca i dzielić się z innymi rodzicami</li>
          <li>Wystawiać opinie i zdobywać odznaki</li>
        </ul>
        <p>Miłego odkrywania! 🚀</p>
      `),
    });
    console.log(`Welcome email sent for ${userId}`);
  } catch (err) {
    console.error(`Welcome email failed for ${userId}:`, err);
  }
}

// --- Trigger: nowy użytkownik (powiadomienie admina) ---
export const onUserCreated = onDocumentCreated(
  {
    document: "users/{userId}",
    secrets: [gmailEmail, gmailPassword, adminEmail],
  },
  async (event) => {
    const data = event.data?.data();
    if (!data) return;

    const userName = data.name || "Użytkowniku";
    const userEmail = data.email || (await getUserContact(event.params.userId)).email;
    if (!userEmail) return;

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {user: gmailEmail.value(), pass: gmailPassword.value()},
    });

    // Powiadomienie do admina
    const adminHtml = wrapInTemplate("Nowa rejestracja", `
      <table>
        <tr><td>Nazwa:</td><td>${escapeHtml(userName)}</td></tr>
        <tr><td>Email:</td><td>${escapeHtml(userEmail)}</td></tr>
      </table>
    `);

    await transporter.sendMail({
      from: `kidZone <${gmailEmail.value()}>`,
      to: adminEmail.value(),
      subject: `[kidZone] Nowy użytkownik: ${userName}`,
      html: adminHtml,
    });

    console.log(`Registration email sent for ${event.params.userId}`);
  }
);

// --- Trigger: zgłoszenie opinii jako spam ---
export const onReviewReport = onDocumentCreated(
  {
    document: "review_reports/{reportId}",
    secrets: [gmailEmail, gmailPassword, adminEmail],
  },
  async (event) => {
    const data = event.data?.data();
    if (!data) return;

    const reviewId = data.reviewId || "";
    const reporterId = data.reporterId || "";
    const reason = mapReviewReason(data.reason || "");
    const comment = data.comment || "";

    const [reviewInfo, reporterInfo] = await Promise.all([
      getReviewInfo(reviewId),
      getUserInfo(reporterId),
    ]);

    const placeInfo = reviewInfo.placeId ?
      await getPlaceName(reviewInfo.placeId) : "Nieznane miejsce";

    const projectId = process.env.GCLOUD_PROJECT || "playground-705e7162";
    const firestoreUrl =
      `https://console.firebase.google.com/project/${projectId}/firestore/data/review_reports/${event.params.reportId}`;

    const stars = "★".repeat(reviewInfo.rating) + "☆".repeat(5 - reviewInfo.rating);

    const html = wrapInTemplate("Zgłoszenie opinii", `
      <table>
        <tr><td>Miejsce:</td><td>${escapeHtml(placeInfo)}</td></tr>
        <tr><td>Autor opinii:</td><td>${escapeHtml(reviewInfo.authorName)}</td></tr>
        <tr><td>Ocena:</td><td>${stars} (${reviewInfo.rating}/5)</td></tr>
        <tr><td>Treść opinii:</td><td>${escapeHtml(reviewInfo.comment || "(brak)")}</td></tr>
      </table>
      <h3 style="color:#D32F2F; margin-top:16px;">Zgłoszenie:</h3>
      <table>
        <tr><td>Powód:</td><td>${escapeHtml(reason)}</td></tr>
        <tr><td>Komentarz:</td><td>${escapeHtml(comment || "(brak)")}</td></tr>
        <tr><td>Zgłaszający:</td><td>${escapeHtml(reporterInfo)}</td></tr>
      </table>
      ${adminButtons(firestoreUrl)}
    `);

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {user: gmailEmail.value(), pass: gmailPassword.value()},
    });

    await transporter.sendMail({
      from: `kidZone <${gmailEmail.value()}>`,
      to: adminEmail.value(),
      subject: `[kidZone] Zgłoszenie opinii: ${reviewInfo.authorName} @ ${placeInfo}`,
      html,
    });

    console.log(`Email sent for review report ${event.params.reportId}`);
  }
);

// --- Trigger: zgłoszenie zdjęcia ---
export const onPhotoReport = onDocumentCreated(
  {
    document: "photo_reports/{reportId}",
    secrets: [gmailEmail, gmailPassword, adminEmail],
  },
  async (event) => {
    const data = event.data?.data();
    if (!data) return;

    const photoUrl = escapeHtml(safePhotoUrl(data.photoUrl));
    const reporterId = data.reporterId || "";
    const reason = mapPhotoReason(data.reason || "");
    const comment = data.comment || "";
    const reportId = event.params.reportId;

    const reporterInfo = await getUserInfo(reporterId);

    const projectId = process.env.GCLOUD_PROJECT || "playground-705e7162";
    const firestoreUrl =
      `https://console.firebase.google.com/project/${projectId}/firestore/data/photo_reports/${reportId}`;

    // Endpointy admina wymagają nagłówka Authorization, więc link z maila zawsze zwracał 401.
    // Akcje wykonuje się w panelu, w zakładce ze zgłoszeniami zdjęć.
    const panelUrl = "https://kidzone-admin-panel.web.app/reports?tab=2";

    const html = wrapInTemplate("Zgłoszenie zdjęcia", `
      <div style="text-align:center; margin-bottom:16px;">
        <a href="${photoUrl}" target="_blank">
          <img src="${photoUrl}" alt="Zgłoszone zdjęcie"
               style="max-width:100%; max-height:300px; border-radius:8px; border:1px solid #e0e0e0; object-fit:contain;" />
        </a>
        <p style="font-size:12px; color:#999; margin-top:4px;">Kliknij miniaturkę, aby otworzyć w pełnym rozmiarze</p>
      </div>
      <table>
        <tr><td>Powód:</td><td>${escapeHtml(reason)}</td></tr>
        <tr><td>Komentarz:</td><td>${escapeHtml(comment || "(brak)")}</td></tr>
        <tr><td>Zgłaszający:</td><td>${escapeHtml(reporterInfo)}</td></tr>
      </table>
      ${adminButtons(firestoreUrl, panelUrl)}
    `);

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {user: gmailEmail.value(), pass: gmailPassword.value()},
    });

    await transporter.sendMail({
      from: `kidZone <${gmailEmail.value()}>`,
      to: adminEmail.value(),
      subject: "[kidZone] Zgłoszenie zdjęcia",
      html,
    });

    console.log(`Email sent for photo report ${reportId}`);
  }
);

// --- Trigger: zgłoszenie użytkownika ---
export const onUserReport = onDocumentCreated(
  {
    document: "user_reports/{reportId}",
    secrets: [gmailEmail, gmailPassword, adminEmail],
  },
  async (event) => {
    const data = event.data?.data();
    if (!data) return;

    const reportId = event.params.reportId;
    const [reportedInfo, reporterInfo] = await Promise.all([
      getUserInfo(data.reportedUserId || ""),
      getUserInfo(data.reporterId || ""),
    ]);

    const projectId = process.env.GCLOUD_PROJECT || "playground-705e7162";
    const firestoreUrl =
      `https://console.firebase.google.com/project/${projectId}/firestore/data/user_reports/${reportId}`;

    const html = wrapInTemplate("Zgłoszenie użytkownika", `
      <table>
        <tr><td>Zgłoszony:</td><td>${escapeHtml(reportedInfo)}</td></tr>
        <tr><td>Powód:</td><td>${escapeHtml(mapUserReason(data.reason || ""))}</td></tr>
        <tr><td>Komentarz:</td><td>${escapeHtml(data.comment || "(brak)")}</td></tr>
        <tr><td>Zgłaszający:</td><td>${escapeHtml(reporterInfo)}</td></tr>
      </table>
      ${adminButtons(firestoreUrl, "https://kidzone-admin-panel.web.app/reports?tab=3")}
    `);

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {user: gmailEmail.value(), pass: gmailPassword.value()},
    });

    await transporter.sendMail({
      from: `kidZone <${gmailEmail.value()}>`,
      to: adminEmail.value(),
      subject: "[kidZone] Zgłoszenie użytkownika",
      html,
    });

    console.log(`Email sent for user report ${reportId}`);
  }
);

// --- Trigger: użytkownik usunął konto → powiadomienie admina ---
export const onUserDeleted = onDocumentDeleted(
  {
    document: "users/{userId}",
    secrets: [gmailEmail, gmailPassword, adminEmail],
  },
  async (event) => {
    // Przed e-mailem, żeby błąd wysyłki nie zostawił roli po usuniętym koncie
    await db.collection(USER_ROLES).doc(event.params.userId).delete();

    const data = event.data?.data();
    if (!data) return;

    const userName = data.name || "Użytkownik";
    const userEmail = data.email;

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {user: gmailEmail.value(), pass: gmailPassword.value()},
    });

    // Powiadomienie do admina
    const adminHtml = wrapInTemplate("Użytkownik usunął konto", `
      <table>
        <tr><td>Nazwa:</td><td>${escapeHtml(userName)}</td></tr>
        <tr><td>Email:</td><td>${escapeHtml(userEmail || "(brak)")}</td></tr>
      </table>
    `);

    await transporter.sendMail({
      from: `kidZone <${gmailEmail.value()}>`,
      to: adminEmail.value(),
      subject: `[kidZone] Konto usunięte: ${userName}`,
      html: adminHtml,
    });

    console.log(`Account deletion email sent for ${event.params.userId}`);
  }
);

// --- Trigger: użytkownik usunął konto → pożegnalny email ---
// Adres jest tylko w `private/profile`, a aplikacja kasuje ten dokument przed `users/{uid}`,
// dlatego bierzemy go z usuniętego dokumentu, a nie z bazy.
export const onPrivateProfileDeleted = onDocumentDeleted(
  {
    document: "users/{userId}/private/profile",
    secrets: [gmailEmail, gmailPassword],
  },
  async (event) => {
    const recipient = farewellRecipient(event.data?.data());
    if (!recipient) return;

    // Konto Auth znika jako ostatnie. Bez tego sprawdzenia właściciel mógłby wielokrotnie
    // zakładać i kasować profil z cudzym adresem, a przerwane usuwanie dałoby fałszywe potwierdzenie.
    const userId = event.params.userId;
    const deleted = await waitUntil(() => isAuthUserDeleted(userId), 10, 3000);
    if (!deleted) {
      console.warn(`Farewell email skipped for ${userId} - auth account still exists`);
      return;
    }

    const html = wrapInTemplate("Żegnaj!", `
      <p>Twoje konto w kidZone zosta\u0142o pomy\u015Blnie usuni\u0119te.</p>
      <p>Co si\u0119 sta\u0142o z Twoimi danymi:</p>
      <ul>
        <li>Twoje dane osobowe (profil, email, avatar) \u2014 <strong>usuni\u0119te</strong></li>
        <li>Twoje opinie \u2014 zanonimizowane (autor: \u201ENieaktywny u\u017Cytkownik\u201D)</li>
        <li>Twoje miejsca \u2014 pozostaj\u0105 widoczne dla spo\u0142eczno\u015Bci, bez powi\u0105zania z Tob\u0105</li>
      </ul>
      <p>Je\u015Bli zmienisz zdanie, zawsze mo\u017Cesz za\u0142o\u017Cy\u0107 nowe konto.</p>
    `);

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: {user: gmailEmail.value(), pass: gmailPassword.value()},
    });

    await transporter.sendMail({
      from: `kidZone <${gmailEmail.value()}>`,
      to: recipient,
      subject: "Twoje konto kidZone zostało usunięte",
      html,
    });

    console.log(`Farewell email sent for ${userId}`);
  }
);

async function isAuthUserDeleted(userId: string): Promise<boolean> {
  try {
    await admin.auth().getUser(userId);
    return false;
  } catch (err) {
    if ((err as {code?: string}).code === "auth/user-not-found") return true;
    throw err;
  }
}

// --- Trigger: zmiana roli administratora → Custom Claims ---
export const onAdminRoleChanged = onDocumentWritten(
  {document: `${USER_ROLES}/{userId}`},
  async (event) => {
    const isAdmin = await syncAdminClaim(db, admin.auth(), event.params.userId);
    console.log(`Custom claim 'admin' set to ${isAdmin} for user ${event.params.userId}`);
  }
);

// --- Trigger: nowa opinia / usunięcie opinii → przelicz średnią ocen miejsca ---
export const updatePlaceStatsOnReviewCreate = onDocumentCreated(
  {document: "reviews/{reviewId}"},
  async (event) => {
    const data = event.data?.data();
    if (!data) return;
    const placeId = data.placeId;
    const rating = data.rating;
    const userId = data.userId;
    if (!placeId) return;

    // 1. Aktualizacja statystyk miejsca
    const placeRef = db.collection("places").doc(placeId);
    await db.runTransaction(async (tx) => {
      const placeSnap = await tx.get(placeRef);
      if (!placeSnap.exists) return;
      const placeData = placeSnap.data();
      const count = (placeData?.reviewsCount || 0) + 1;
      const oldAvg = placeData?.averageRating || 0;
      const newAvg = (oldAvg * (count - 1) + rating) / count;
      tx.update(placeRef, {
        reviewsCount: count,
        averageRating: Math.round(newAvg * 100) / 100,
      });
    });

    // 2. Aktualizacja licznika opinii użytkownika
    if (userId) {
      await db.collection("users").doc(userId).update({
        reviewsCount: admin.firestore.FieldValue.increment(1),
      });
    }

    console.log(`Place ${placeId} and User ${userId} stats updated after new review.`);
  }
);

export const updatePlaceStatsOnReviewUpdate = onDocumentUpdated(
  {document: "reviews/{reviewId}"},
  async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!before || !after || before.rating === after.rating || !after.placeId) return;

    // Liczymy od nowa ze wszystkich opinii, więc ponowne dostarczenie zdarzenia nic nie psuje.
    const placeRef = db.collection("places").doc(after.placeId);
    const reviewsQuery = db.collection("reviews").where("placeId", "==", after.placeId).select("rating");
    await db.runTransaction(async (tx) => {
      const [placeSnap, reviewsSnap] = await Promise.all([tx.get(placeRef), tx.get(reviewsQuery)]);
      if (!placeSnap.exists) return;
      tx.update(placeRef, {averageRating: averageRating(reviewsSnap.docs.map((d) => d.data().rating))});
    });

    console.log(`Place ${after.placeId} rating recalculated after review edit.`);
  }
);

export const updatePlaceStatsOnReviewDelete = onDocumentDeleted(
  {document: "reviews/{reviewId}"},
  async (event) => {
    const data = event.data?.data();
    if (!data) return;
    const placeId = data.placeId;
    const rating = data.rating;
    const userId = data.userId;
    if (!placeId) return;

    // 1. Aktualizacja statystyk miejsca
    const placeRef = db.collection("places").doc(placeId);
    await db.runTransaction(async (tx) => {
      const placeSnap = await tx.get(placeRef);
      if (!placeSnap.exists) return;
      const placeData = placeSnap.data();
      const count = Math.max(0, (placeData?.reviewsCount || 0) - 1);
      const oldAvg = placeData?.averageRating || 0;
      let newAvg = 0;
      if (count > 0) {
        newAvg = (oldAvg * (count + 1) - rating) / count;
      }
      tx.update(placeRef, {
        reviewsCount: count,
        averageRating: Math.round(newAvg * 100) / 100,
      });
    });

    // 2. Aktualizacja licznika opinii użytkownika
    if (userId) {
      await db.collection("users").doc(userId).update({
        reviewsCount: admin.firestore.FieldValue.increment(-1),
      });
    }

    console.log(`Place ${placeId} and User ${userId} stats updated after review deletion.`);
  }
);

// --- Trigger: nowe miejsce / usunięcie miejsca → licznik użytkownika ---
export const updateUserStatsOnPlaceCreate = onDocumentCreated(
  {document: "places/{placeId}"},
  async (event) => {
    const data = event.data?.data();
    if (!data) return;
    const ownerUserId = data.ownerUserId;
    if (!ownerUserId) return;
    await db.collection("users").doc(ownerUserId).update({
      placesAddedCount: admin.firestore.FieldValue.increment(1),
    });
  }
);

export const updateUserStatsOnPlaceDelete = onDocumentDeleted(
  {document: "places/{placeId}"},
  async (event) => {
    const data = event.data?.data();
    if (!data) return;
    const ownerUserId = data.ownerUserId;
    if (!ownerUserId) return;
    await db.collection("users").doc(ownerUserId).update({
      placesAddedCount: admin.firestore.FieldValue.increment(-1),
    });
  }
);


/**
 * 🎯 Cel: Administracyjne usunięcie opinii z powiadomieniem autora.
 * ⚡ Wyzwalacz: Request HTTP (onRequest).
 * 📥 Parametry URL: ?reviewId=...&reason=...
 * ✅ Efekty uboczne:
 * - Usunięcie dokumentu z Firestore.
 * - Log audytowy w `audit_logs`.
 * - E-mail do autora opinii z powodem usunięcia.
 * 🛡️ Bezpieczeństwo: Wymaga tokena Admina (verifyAdminRequest).
 */
export const adminDeleteReview = onRequest(
  {secrets: [gmailEmail, gmailPassword], cors: true},
  async (req, res) => {
    const adminUid = await verifyAdminRequest(req, res);
    if (!adminUid) return;

    const reviewId = req.query.reviewId as string;
    const reason = req.query.reason as string || "Naruszenie regulaminu";

    if (!reviewId) {
      res.status(400).send(renderAdminResponse("Błąd", "Brak reviewId w żądaniu."));
      return;
    }

    try {
      // 1. Fetch the review document
      const reviewDoc = await db.collection("reviews").doc(reviewId).get();
      if (!reviewDoc.exists) {
        res.status(404).send(renderAdminResponse("Nie znaleziono", "Opinia nie istnieje lub została już usunięta."));
        return;
      }

      const reviewData = reviewDoc.data();
      const userId = reviewData?.userId || "";
      const placeId = reviewData?.placeId || "";
      const reviewRating = reviewData?.rating || 0;
      const reviewComment = reviewData?.comment || "(brak)";
      const authorName = reviewData?.authorName || "Użytkowniku";

      // 2. Fetch user document to get email
      const contact = userId ? await getUserContact(userId) : null;
      const userEmail = contact?.email || "";

      // 3. Delete the review
      await db.collection("reviews").doc(reviewId).delete();

      // Log audit
      await logAudit(adminUid, "DELETE_REVIEW", {
        reviewId,
        placeId,
        authorName,
        comment: reviewComment,
        reason,
      });

      // 5. Send email to the review author
      if (userEmail) {
        // Check email opt-in
        if (!contact?.emailEnabled) {
          console.log(`Review deletion email skipped for ${userId} - opted out`);
        } else {
          const transporter = nodemailer.createTransport({
            service: "gmail",
            auth: {user: gmailEmail.value(), pass: gmailPassword.value()},
          });

          const html = wrapInTemplate("Twoja opinia została usunięta", `
            <p>Cześć, ${escapeHtml(authorName)}.</p>
            <p>Twoja opinia w aplikacji kidZone została usunięta przez administratora.</p>
            <table>
              <tr><td>Treść opinii:</td><td>${escapeHtml(reviewComment)}</td></tr>
              <tr><td>Ocena:</td><td>${"★".repeat(reviewRating)}${"☆".repeat(5 - reviewRating)} (${reviewRating}/5)</td></tr>
              <tr><td>Powód usunięcia:</td><td>${escapeHtml(reason)}</td></tr>
            </table>
            <p>Jeśli uważasz, że to pomyłka, skontaktuj się z nami odpowiadając na ten email.</p>
          `);

          await transporter.sendMail({
            from: `kidZone <${gmailEmail.value()}>`,
            to: userEmail,
            subject: "[kidZone] Twoja opinia została usunięta",
            html,
          });
        }
      }

      res.status(200).send(renderAdminResponse(
        "Opinia usunięta",
        `Opinia została usunięta. ${userEmail ? "Email z powiadomieniem wysłany do autora." : "Nie znaleziono adresu email autora."}`
      ));
    } catch (err) {
      console.error("adminDeleteReview error:", err);
      res.status(500).send(renderAdminResponse("Błąd serwera", `Wystąpił błąd: ${err}`));
    }
  }
);

// --- HTTP Endpoint: Admin usuwa miejsce i wysyła email do właściciela ---
export const adminDeletePlace = onRequest(
  {secrets: [gmailEmail, gmailPassword], cors: true},
  async (req, res) => {
    const adminUid = await verifyAdminRequest(req, res);
    if (!adminUid) return;

    const placeId = req.query.placeId as string;
    const reason = req.query.reason as string || "Naruszenie regulaminu";

    if (!placeId) {
      res.status(400).send(renderAdminResponse("Błąd", "Brak placeId w żądaniu."));
      return;
    }

    try {
      // 1. Pobierz dokument miejsca
      const placeDoc = await db.collection("places").doc(placeId).get();
      if (!placeDoc.exists) {
        res.status(404).send(renderAdminResponse("Nie znaleziono", "Miejsce nie istnieje lub zostało już usunięte."));
        return;
      }

      const placeData = placeDoc.data();
      const ownerUserId = placeData?.ownerUserId || "";
      const placeName = placeData?.name || "Bez nazwy";

      // 2. Pobierz email właściciela
      const owner = ownerUserId ? await getUserContact(ownerUserId) : null;
      const ownerEmail = owner?.email || "";
      const ownerName = owner?.name || "Użytkowniku";

      // 3. Usuń dokument miejsca
      await db.collection("places").doc(placeId).delete();

      // Log audit
      await logAudit(adminUid, "DELETE_PLACE", {
        placeId,
        placeName,
        ownerUserId,
        reason,
      });

      // 4. Wyślij email do właściciela
      let emailSent = false;
      if (ownerEmail) {
        // Check email opt-in
        if (!owner?.emailEnabled) {
          console.log(`Place deletion email skipped for ${ownerUserId} - opted out`);
        } else {
          const transporter = nodemailer.createTransport({
            service: "gmail",
            auth: {user: gmailEmail.value(), pass: gmailPassword.value()},
          });

          const html = wrapInTemplate("Twoje miejsce zostało usunięte", `
            <p>Cześć, ${escapeHtml(ownerName)}.</p>
            <p>Twoje miejsce <strong>${escapeHtml(placeName)}</strong> w aplikacji kidZone zostało usunięte przez administratora.</p>
            <table>
              <tr><td>Nazwa miejsca:</td><td>${escapeHtml(placeName)}</td></tr>
              <tr><td>Powód usunięcia:</td><td>${escapeHtml(reason)}</td></tr>
            </table>
            <p>Jeśli uważasz, że to pomyłka, skontaktuj się z nami odpowiadając na ten email.</p>
          `);

          await transporter.sendMail({
            from: `kidZone <${gmailEmail.value()}>`,
            to: ownerEmail,
            subject: `[kidZone] Twoje miejsce "${placeName}" zostało usunięte`,
            html,
          });
          emailSent = true;
        }
      }

      res.status(200).send(renderAdminResponse(
        "Miejsce usunięte",
        `Miejsce "${placeName}" zostało usunięte. ${emailSent ? "Email z powiadomieniem wysłany do właściciela." : "Nie znaleziono adresu email właściciela."}`
      ));
    } catch (err) {
      console.error("adminDeletePlace error:", err);
      res.status(500).send(renderAdminResponse("Błąd serwera", `Wystąpił błąd: ${err}`));
    }
  }
);

// --- HTTP Endpoint: Admin usuwa zgłoszone zdjęcie ---
export const adminDeletePhoto = onRequest(
  {secrets: [gmailEmail, gmailPassword, adminEmail], cors: true},
  async (req, res) => {
    const adminUid = await verifyAdminRequest(req, res);
    if (!adminUid) return;

    const reportId = req.query.reportId as string;
    const reason = req.query.reason as string || "Naruszenie regulaminu";
    if (!reportId) {
      res.status(400).send(renderAdminResponse("Błąd", "Brak reportId w żądaniu."));
      return;
    }

    try {
      const reportDoc = await db.collection("photo_reports").doc(reportId).get();
      if (!reportDoc.exists) {
        res.status(404).send(renderAdminResponse("Nie znaleziono", "Zgłoszenie nie istnieje lub zostało już obsłużone."));
        return;
      }

      const reportData = reportDoc.data();
      const photoUrl = reportData?.photoUrl || "";
      const status = reportData?.status || "";

      if (status === "resolved" || status === "dismissed") {
        res.status(200).send(renderAdminResponse("Już obsłużone", `To zgłoszenie ma status: ${status}.`));
        return;
      }

      // 1. Usuń zdjęcie z Firebase Storage
      if (photoUrl) {
        try {
          const filePath = decodeStoragePath(photoUrl);
          if (filePath) {
            const bucket = admin.storage().bucket();
            await bucket.file(filePath).delete();
          }
        } catch (storageErr) {
          console.warn(`Could not delete photo from storage: ${storageErr}`);
        }
      }

      // 2. Usuń URL z dokumentów reviews/places które go zawierają + znajdź uploaderaa
      let uploaderUserId = "";
      if (photoUrl) {
        // Szukaj w reviews
        const reviewsSnap = await db.collection("reviews")
          .where("photoUrls", "array-contains", photoUrl)
          .get();
        const batch = db.batch();
        reviewsSnap.docs.forEach((d) => {
          batch.update(d.ref, removePhotoFields(d.data(), photoUrl));
        });

        // Szukaj w places
        const placesSnap = await db.collection("places")
          .where("photoUrls", "array-contains", photoUrl)
          .get();
        placesSnap.docs.forEach((d) => {
          batch.update(d.ref, removePhotoFields(d.data(), photoUrl));
          // Sprawdź kto uploadował to zdjęcie
          const uploadedBy: Record<string, string> = d.data().photoUploadedBy || {};
          if (uploadedBy[photoUrl]) {
            uploaderUserId = uploadedBy[photoUrl];
          }
        });

        await batch.commit();
      }

      // 3. Oznacz zgłoszenie jako resolved
      await db.collection("photo_reports").doc(reportId).update({
        status: "resolved",
        resolvedAtMillis: Date.now(),
        action: "deleted",
      });

      // Log audit
      await logAudit(adminUid, "DELETE_PHOTO", {
        reportId,
        photoUrl,
        reason,
      });

      // 4. Wyślij email do osoby, która uploadowała zdjęcie
      let emailSent = false;
      if (uploaderUserId) {
        const uploader = await getUserContact(uploaderUserId);
        if (uploader.exists) {
          const uploaderEmail = uploader.email;
          const uploaderName = uploader.name || "Użytkowniku";
          // Check email opt-in
          const emailEnabled = uploader.emailEnabled;
          if (uploaderEmail && emailEnabled) {
            const transporter = nodemailer.createTransport({
              service: "gmail",
              auth: {user: gmailEmail.value(), pass: gmailPassword.value()},
            });

            const html = wrapInTemplate("Twoje zdjęcie zostało usunięte", `
              <p>Cześć, ${escapeHtml(uploaderName)}.</p>
              <p>Twoje zdjęcie w aplikacji kidZone zostało usunięte przez administratora.</p>
              <table>
                <tr><td>Powód usunięcia:</td><td>${escapeHtml(reason)}</td></tr>
              </table>
              <p>Jeśli uważasz, że to pomyłka, skontaktuj się z nami odpowiadając na ten email.</p>
            `);

            await transporter.sendMail({
              from: `kidZone <${gmailEmail.value()}>`,
              to: uploaderEmail,
              subject: "[kidZone] Twoje zdjęcie zostało usunięte",
              html,
            });
            emailSent = true;
          } else if (uploaderEmail && !emailEnabled) {
            console.log(`Photo deletion email skipped for ${uploaderUserId} - opted out`);
          }
        }
      }

      res.status(200).send(renderAdminResponse(
        "Zdjęcie usunięte",
        `Zdjęcie zostało usunięte z Storage oraz ze wszystkich opinii i miejsc, które je zawierały. ${emailSent ? "Email z powiadomieniem wysłany do autora." : ""}`
      ));
    } catch (err) {
      console.error("adminDeletePhoto error:", err);
      res.status(500).send(renderAdminResponse("Błąd serwera", `Wystąpił błąd: ${err}`));
    }
  }
);

// --- HTTP Endpoint: Admin odrzuca zgłoszenie zdjęcia ---
export const adminDismissPhotoReport = onRequest(
  {secrets: [gmailEmail, gmailPassword, adminEmail], cors: true},
  async (req, res) => {
    const adminUid = await verifyAdminRequest(req, res);
    if (!adminUid) return;

    const reportId = req.query.reportId as string;
    if (!reportId) {
      res.status(400).send(renderAdminResponse("Błąd", "Brak reportId w żądaniu."));
      return;
    }

    try {
      const reportDoc = await db.collection("photo_reports").doc(reportId).get();
      if (!reportDoc.exists) {
        res.status(404).send(renderAdminResponse("Nie znaleziono", "Zgłoszenie nie istnieje."));
        return;
      }

      const status = reportDoc.data()?.status || "";
      if (status === "resolved" || status === "dismissed") {
        res.status(200).send(renderAdminResponse("Już obsłużone", `To zgłoszenie ma status: ${status}.`));
        return;
      }

      await db.collection("photo_reports").doc(reportId).update({
        status: "dismissed",
        resolvedAtMillis: Date.now(),
        action: "dismissed",
      });

      res.status(200).send(renderAdminResponse(
        "Zgłoszenie odrzucone",
        "Zgłoszenie zostało oznaczone jako odrzucone. Zdjęcie pozostaje bez zmian."
      ));
    } catch (err) {
      console.error("adminDismissPhotoReport error:", err);
      res.status(500).send(renderAdminResponse("Błąd serwera", `Wystąpił błąd: ${err}`));
    }
  }
);

/**
 * Dekoduje Firebase Storage download URL na ścieżkę pliku w bucket-cie.
 * Format URL: https://firebasestorage.googleapis.com/v0/b/{bucket}/o/{path}?...
 */
function decodeStoragePath(downloadUrl: string): string {
  try {
    const url = new URL(downloadUrl);
    const pathSegment = url.pathname.split("/o/")[1];
    if (!pathSegment) return "";
    return decodeURIComponent(pathSegment);
  } catch {
    return "";
  }
}

// --- Trigger: nowa opinia → push do właściciela miejsca ---
export const onReviewCreatedPush = onDocumentCreated(
  {
    document: "reviews/{reviewId}",
  },
  async (event) => {
    const data = event.data?.data();
    if (!data) return;

    const placeId = data.placeId || "";
    const reviewAuthorName = data.authorName || "Ktoś";
    const rating = data.rating || 0;
    const comment = (data.comment || "").substring(0, 100);

    if (!placeId) return;

    const placeDoc = await db.collection("places").doc(placeId).get();
    if (!placeDoc.exists) return;
    const placeData = placeDoc.data();
    const ownerUserId = placeData?.ownerUserId || "";
    const placeName = placeData?.name || "Twoje miejsce";

    if (!ownerUserId) return;
    if (data.userId === ownerUserId) return;

    const ownerDoc = await db.collection("users").doc(ownerUserId).get();
    if (!ownerDoc.exists) return;
    const ownerData = ownerDoc.data();
    const fcmTokens = await getFcmTokens(ownerUserId, ownerData);

    if (fcmTokens.length === 0) return;

    // Sprawdź preferencje powiadomień — domyślnie włączone
    const notifPrefs = ownerData?.notificationPreferences || {};
    if (notifPrefs.newReviewOnMyPlace === false) return;

    const stars = "★".repeat(rating) + "☆".repeat(5 - rating);
    const body = comment
      ? `${stars} — "${comment}"`
      : `${stars}`;

    const message: admin.messaging.MulticastMessage = {
      tokens: fcmTokens,
      data: {
        type: "new_review",
        placeId: placeId,
        reviewId: event.params.reviewId,
        title: `${reviewAuthorName} oceni\u0142/a \u201E${placeName}\u201D`,
        body: body,
      },
      android: {priority: "high"},
    };

    try {
      const response = await admin.messaging().sendEachForMulticast(message);
      console.log(
        `Push sent for review ${event.params.reviewId}: ` +
        `${response.successCount} success, ${response.failureCount} failure`
      );

      await cleanStaleTokens(response, fcmTokens, ownerUserId);
    } catch (err) {
      console.error("Push notification error:", err);
    }
  }
);


// --- onReviewCreatedTopRank USUNIETY ---
// Zastapiony przez dailyRankingCheck (scheduled, raz dziennie).
// Powod: real-time trigger przy kazdej opinii jest zbyt kosztowny
// i nie obsluguje rankingu uzytkownikow.


// --- Trigger: zmiana dokumentu usera → server-side badge computation ---
export const onBadgeEarned = onDocumentUpdated(
  {document: "users/{userId}"},
  async (event) => {
    const beforeData = event.data?.before?.data();
    const afterData = event.data?.after?.data();
    if (!beforeData || !afterData) return;

    const userId = event.params.userId;
    const beforePlaces = beforeData.placesAddedCount || 0;
    const afterPlaces = afterData.placesAddedCount || 0;
    const beforeReviews = beforeData.reviewsCount || 0;
    const afterReviews = afterData.reviewsCount || 0;
    const beforeBadges = beforeData.badgeEarnedAt || {};
    const afterBadges = afterData.badgeEarnedAt || {};

    const countersChanged = beforePlaces !== afterPlaces || beforeReviews !== afterReviews;
    const badgesChanged = JSON.stringify(beforeBadges) !== JSON.stringify(afterBadges);

    if (!countersChanged && !badgesChanged) return;
    if (badgesChanged && !countersChanged) return; // anti-loop

    const deservedBadges = new Set<string>();
    if (afterPlaces >= 1) deservedBadges.add("FIRST_PLACE");
    if (afterReviews >= 1) deservedBadges.add("FIRST_REVIEW");
    if (afterPlaces >= 5) deservedBadges.add("EXPLORER");
    if (afterPlaces >= 15) deservedBadges.add("CARTOGRAPHER");
    if (afterPlaces >= 30) deservedBadges.add("PATHFINDER");
    if (afterReviews >= 10) deservedBadges.add("REVIEWER");
    if (afterReviews >= 25) deservedBadges.add("CRITIC");
    if (afterReviews >= 50) deservedBadges.add("SENIOR_REVIEWER");
    if (afterPlaces >= 5 && afterReviews >= 5) deservedBadges.add("COMMUNITY_PILLAR");
    if (afterPlaces >= 10 && afterReviews >= 20) deservedBadges.add("FAMILY_EXPERT");

    const currentBadgeNames = new Set(Object.keys(afterBadges));
    const countBased = [
      "FIRST_PLACE", "FIRST_REVIEW", "EXPLORER", "CARTOGRAPHER", "PATHFINDER",
      "REVIEWER", "CRITIC", "SENIOR_REVIEWER", "COMMUNITY_PILLAR", "FAMILY_EXPERT",
    ];

    const toGrant: string[] = [];
    for (const badge of deservedBadges) {
      if (!currentBadgeNames.has(badge)) toGrant.push(badge);
    }
    const toRevoke: string[] = [];
    for (const badge of countBased) {
      if (currentBadgeNames.has(badge) && !deservedBadges.has(badge)) toRevoke.push(badge);
    }

    if (toGrant.length === 0 && toRevoke.length === 0) return;

    const updates: Record<string, number | admin.firestore.FieldValue> = {};
    const now = Date.now();
    for (const badge of toGrant) updates[`badgeEarnedAt.${badge}`] = now;
    for (const badge of toRevoke) updates[`badgeEarnedAt.${badge}`] = admin.firestore.FieldValue.delete();

    try {
      await db.collection("users").doc(userId).update(updates);
    } catch (err) {
      console.error(`Badge update failed for ${userId}:`, err);
      return;
    }

    const fcmTokens = await getFcmTokens(userId, afterData);
    if (fcmTokens.length === 0) return;
    const notifPrefs = afterData.notificationPreferences || {};
    if (notifPrefs.newBadgeEarned === false) return;

    const badgeLabels: Record<string, string> = {
      "FIRST_PLACE": "Pierwszy \u015Blad", "FIRST_REVIEW": "Pierwsza opinia",
      "EXPLORER": "Odkrywca", "CARTOGRAPHER": "Kartograf", "PATHFINDER": "Tropiciel",
      "REVIEWER": "Recenzent", "CRITIC": "Krytyk", "SENIOR_REVIEWER": "Wytrawny recenzent",
      "COMMUNITY_PILLAR": "Filar spo\u0142eczno\u015Bci", "FAMILY_EXPERT": "Ekspert rodzinny",
      "LEADER_BRONZE": "Br\u0105zowy lider", "LEADER_SILVER": "Srebrny lider",
      "LEADER_GOLD": "Z\u0142oty lider", "PLACE_TOP3": "Lokalny faworyt", "PLACE_TOP1": "Architekt zabawy",
    };

    let title = "";
    let body = "";
    if (toGrant.length > 0) {
      const names = toGrant.map((b) => badgeLabels[b] || b).join(", ");
      title = toGrant.length === 1 ? `\u{1F3C5} Nowa odznaka: ${names}!` : `\u{1F3C5} Nowe odznaki: ${names}!`;
      body = "Otw\u00F3rz profil w kidZone, by zobaczy\u0107 swoje osi\u0105gni\u0119cia.";
    } else {
      const names = toRevoke.map((b) => badgeLabels[b] || b).join(", ");
      title = toRevoke.length === 1 ? `Utracona odznaka: ${names}` : `Utracone odznaki: ${names}`;
      body = "Spe\u0142nij ponownie wymagania, by j\u0105 odzyska\u0107.";
    }

    const message: admin.messaging.MulticastMessage = {
      tokens: fcmTokens,
      data: {type: "new_badge", badges: (toGrant.length > 0 ? toGrant : toRevoke).join(","), title: title, body: body},
      android: {priority: "high"},
    };

    try {
      const response = await admin.messaging().sendEachForMulticast(message);
      console.log(`Badge push for ${userId}: ${response.successCount} ok`);
      await cleanStaleTokens(response, fcmTokens, userId);
    } catch (err) {
      console.error("Badge push error:", err);
    }
  }
);


// --- Trigger: ktos dodal/usunal zdjecie do/z Twojego miejsca ---
export const onPhotoAddedToPlace = onDocumentUpdated(
  {document: "places/{placeId}"},
  async (event) => {
    const beforeData = event.data?.before?.data();
    const afterData = event.data?.after?.data();
    if (!beforeData || !afterData) return;

    const beforePhotos: string[] = beforeData.photoUrls || [];
    const afterPhotos: string[] = afterData.photoUrls || [];

    const photosAdded = afterPhotos.length > beforePhotos.length;
    const photosRemoved = afterPhotos.length < beforePhotos.length;

    if (!photosAdded && !photosRemoved) return;

    const ownerUserId = afterData.ownerUserId || "";
    if (!ownerUserId) return;

    // Sprawdz kto dokonal zmiany (dodal/usunal)
    const afterUploaders: Record<string, string> = afterData.photoUploadedBy || {};

    if (photosAdded) {
      const newPhotos = afterPhotos.filter((url: string) => !beforePhotos.includes(url));
      if (newPhotos.length === 0) return;
      const uploaderIds = newPhotos.map((url: string) => afterUploaders[url] || "");
      // Nie wysylaj jesli wlasciciel sam dodal
      if (uploaderIds.every((uid: string) => uid === ownerUserId)) return;
    }

    // Przy usunieciu: nie mamy info kto usunal (admin?). Wysylamy zawsze do ownera.

    const placeName = afterData.name || "Twoje miejsce";
    const placeId = event.params.placeId;

    const ownerDoc = await db.collection("users").doc(ownerUserId).get();
    if (!ownerDoc.exists) return;
    const ownerData = ownerDoc.data();
    const fcmTokens = await getFcmTokens(ownerUserId, ownerData);
    if (fcmTokens.length === 0) return;

    const notifPrefs = ownerData?.notificationPreferences || {};
    if (notifPrefs.newPhotoOnMyPlace === false) return;

    const title = photosAdded
      ? `\u{1F4F7} Nowe zdj\u0119cie do \u201E${placeName}\u201D`
      : `\u{1F5D1} Usuni\u0119to zdj\u0119cie z \u201E${placeName}\u201D`;
    const body = photosAdded
      ? "Kto\u015B doda\u0142 zdj\u0119cie do Twojego miejsca. Sprawd\u017A!"
      : "Zdj\u0119cie zosta\u0142o usuni\u0119te z Twojego miejsca.";

    const message: admin.messaging.MulticastMessage = {
      tokens: fcmTokens,
      data: {type: "new_photo", placeId: placeId, title: title, body: body},
      android: {priority: "high"},
    };

    try {
      const response = await admin.messaging().sendEachForMulticast(message);
      console.log(`Photo push for place ${placeId}: ${response.successCount} ok`);
      await cleanStaleTokens(response, fcmTokens, ownerUserId);
    } catch (err) {
      console.error("Photo push error:", err);
    }
  }
);


// --- Helper: usuwanie stale tokenow ---
async function cleanStaleTokens(
  response: admin.messaging.BatchResponse,
  tokens: string[],
  userId: string
): Promise<void> {
  const tokensToRemove: string[] = [];
  response.responses.forEach((resp, idx) => {
    if (resp.error) {
      const code = resp.error.code;
      if (
        code === "messaging/invalid-registration-token" ||
        code === "messaging/registration-token-not-registered"
      ) {
        tokensToRemove.push(tokens[idx]);
      }
    }
  });
  if (tokensToRemove.length > 0) {
    await privateMessagingRef(userId).set({
      fcmTokens: admin.firestore.FieldValue.arrayRemove(...tokensToRemove),
      updatedAtMillis: Date.now(),
    }, {merge: true});

    await db.collection("users").doc(userId).set({
      fcmTokens: admin.firestore.FieldValue.delete(),
    }, {merge: true});
  }
}


// --- Scheduled: daily ranking check → push for TOP 10/3/2/1 ---
export const dailyRankingCheck = onSchedule(
  {
    schedule: "every day 09:00",
    timeZone: "Europe/Warsaw",
  },
  async () => {
    // --- TOP users ---
    const usersSnap = await db.collection("users")
      .orderBy("placesAddedCount", "desc")
      .limit(100)
      .get();

    const activeUsers = usersSnap.docs.filter((doc) => {
      const d = doc.data();
      return (d.placesAddedCount || 0) > 0 || (d.reviewsCount || 0) > 0;
    });

    for (let i = 0; i < Math.min(activeUsers.length, 10); i++) {
      const userDoc = activeUsers[i];
      const userData = userDoc.data();
      const userId = userDoc.id;
      const position = i + 1;
      const lastRank: number = userData.lastKnownUserRank || 0;

      // Sprawdz czy user awansowal na nowa pozycje warta powiadomienia
      const milestone = getMilestone(position);
      const lastMilestone = getMilestone(lastRank);

      if (milestone !== null && milestone !== lastMilestone) {
        // Awans na nowy milestone!
        const fcmTokens = await getFcmTokens(userId, userData);
        const notifPrefs = userData.notificationPreferences || {};

        if (fcmTokens.length > 0 && notifPrefs.rankings !== false) {
          const title = getUserRankTitle(position);
          const body = `Jeste\u015B na ${position}. pozycji w rankingu u\u017Cytkownik\u00F3w kidZone!`;

          const message: admin.messaging.MulticastMessage = {
            tokens: fcmTokens,
            data: {type: "user_top_rank", rank: String(position), title: title, body: body},
            android: {priority: "high"},
          };

          try {
            const response = await admin.messaging().sendEachForMulticast(message);
            console.log(`User rank push for ${userId} (#${position}): ${response.successCount} ok`);
            await cleanStaleTokens(response, fcmTokens, userId);
          } catch (err) {
            console.error(`User rank push error for ${userId}:`, err);
          }
        }
      }

      // Zapisz aktualny rank
      await db.collection("users").doc(userId).update({lastKnownUserRank: position});
    }

    // Wyzeruj rank dla userow ktory wypadli z TOP 10
    for (let i = 10; i < activeUsers.length && i < 20; i++) {
      const doc = activeUsers[i];
      if ((doc.data().lastKnownUserRank || 0) <= 10) {
        await db.collection("users").doc(doc.id).update({lastKnownUserRank: 0});
      }
    }

    // --- TOP places ---
    const placesSnap = await db.collection("places")
      .orderBy("averageRating", "desc")
      .where("reviewsCount", ">", 0)
      .limit(100)
      .get();

    for (let i = 0; i < Math.min(placesSnap.docs.length, 10); i++) {
      const placeDoc = placesSnap.docs[i];
      const placeData = placeDoc.data();
      const placeId = placeDoc.id;
      const position = i + 1;
      const lastRank: number = placeData.lastKnownPlaceRank || 0;
      const ownerUserId = placeData.ownerUserId || "";

      const milestone = getMilestone(position);
      const lastMilestone = getMilestone(lastRank);

      if (milestone !== null && milestone !== lastMilestone && ownerUserId) {
        const ownerDoc = await db.collection("users").doc(ownerUserId).get();
        if (ownerDoc.exists) {
          const ownerData = ownerDoc.data();
          const fcmTokens = await getFcmTokens(ownerUserId, ownerData);
          const notifPrefs = ownerData?.notificationPreferences || {};

          if (fcmTokens.length > 0 && notifPrefs.rankings !== false) {
            const placeName = placeData.name || "Twoje miejsce";
            const title = getPlaceRankTitle(position, placeName);
            const body = `Na ${position}. pozycji w rankingu najlepszych miejsc kidZone!`;

            const message: admin.messaging.MulticastMessage = {
              tokens: fcmTokens,
              data: {type: "place_top_rank", placeId: placeId, title: title, body: body},
              android: {priority: "high"},
            };

            try {
              const response = await admin.messaging().sendEachForMulticast(message);
              console.log(`Place rank push for ${placeId} (#${position}): ${response.successCount} ok`);
              await cleanStaleTokens(response, fcmTokens, ownerUserId);
            } catch (err) {
              console.error(`Place rank push error for ${placeId}:`, err);
            }
          }
        }
      }

      await db.collection("places").doc(placeId).update({lastKnownPlaceRank: position});
    }

    // Wyzeruj rank dla miejsc ktore wypadly z TOP 10
    for (let i = 10; i < placesSnap.docs.length && i < 20; i++) {
      const doc = placesSnap.docs[i];
      if ((doc.data().lastKnownPlaceRank || 0) <= 10) {
        await db.collection("places").doc(doc.id).update({lastKnownPlaceRank: 0});
      }
    }

    console.log("Daily ranking check completed.");
  }
);

/**
 * Milestone: TOP10, TOP3, #2, #1.
 * Zwraca unikalny identyfikator milestone lub null jesli poza TOP10.
 */
function getMilestone(position: number): string | null {
  if (position === 1) return "TOP1";
  if (position === 2) return "TOP2";
  if (position === 3) return "TOP3";
  if (position >= 4 && position <= 10) return "TOP10";
  return null;
}

function getUserRankTitle(position: number): string {
  switch (position) {
    case 1: return "\u{1F3C6} Z\u0142oto! Jeste\u015B #1 w rankingu kidZone!";
    case 2: return "\u{1F948} Srebrna pozycja! Jeste\u015B na 2. miejscu!";
    case 3: return "\u{1F949} Br\u0105z! Jeste\u015B na 3. miejscu w rankingu!";
    default: return "\u{1F3C5} Awans! Jeste\u015B w TOP 10 u\u017Cytkownik\u00F3w kidZone!";
  }
}

function getPlaceRankTitle(position: number, placeName: string): string {
  switch (position) {
    case 1: return `\u{1F3C6} \u201E${placeName}\u201D na 1. miejscu w rankingu!`;
    case 2: return `\u{1F948} \u201E${placeName}\u201D na 2. miejscu!`;
    case 3: return `\u{1F949} \u201E${placeName}\u201D na 3. miejscu!`;
    default: return `\u{1F3C5} \u201E${placeName}\u201D w TOP 10 miejsc kidZone!`;
  }
}


// --- Trigger: admin zablokował użytkownika → push + email ---
export const onUserBanned = onDocumentUpdated(
  {
    document: "users/{userId}",
    secrets: [gmailEmail, gmailPassword],
  },
  async (event) => {
    const beforeData = event.data?.before?.data();
    const afterData = event.data?.after?.data();
    if (!beforeData || !afterData) return;

    // Powitanie jest tutaj, a nie w osobnej funkcji, żeby nie uruchamiać kolejnej przy każdej zmianie profilu.
    if (isFirstTermsAcceptance(beforeData, afterData)) {
      await sendWelcomeEmail(event.params.userId, afterData.name || "Użytkowniku");
    }

    const beforeBanned = beforeData.bannedUntilMillis || 0;
    const afterBanned = afterData.bannedUntilMillis || 0;

    // Sprawdź czy blokada została właśnie nadana (wcześniej brak, teraz jest)
    if (afterBanned === 0 || afterBanned === beforeBanned) return;
    // Jeśli wcześniej był zablokowany tak samo → nic nie rób
    if (beforeBanned === afterBanned) return;

    const userId = event.params.userId;
    const userName = afterData.name || "Użytkowniku";
    const privateProfileDoc = await db.collection("users")
      .doc(userId)
      .collection("private")
      .doc("profile")
      .get();
    const privateProfile = privateProfileDoc.data() || {};
    const userEmail = privateProfile.email || afterData.email || "";
    const banReason = afterData.banReason || "Naruszenie regulaminu";
    const fcmTokens = await getFcmTokens(userId, afterData);

    let banInfo: string;
    if (afterBanned === -1) {
      banInfo = "Twoje konto zostało zablokowane bezpowrotnie.";
    } else {
      const date = new Date(afterBanned).toLocaleDateString("pl-PL", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
      banInfo = `Twoje konto zostało zablokowane do ${date}.`;
    }

    // --- Push notification ---
    if (fcmTokens.length > 0) {
      const message: admin.messaging.MulticastMessage = {
        tokens: fcmTokens,
        data: {
          type: "account_banned",
          title: "Konto zablokowane",
          body: banInfo,
          bannedUntilMillis: String(afterBanned),
          banReason: banReason,
        },
        android: {priority: "high"},
      };

      try {
        const response = await admin.messaging().sendEachForMulticast(message);
        console.log(`Ban push for ${userId}: ${response.successCount} ok`);
        await cleanStaleTokens(response, fcmTokens, userId);
      } catch (err) {
        console.error("Ban push error:", err);
      }
    }

    // --- Email ---
    if (userEmail) {
      // Check email opt-in (user can opt out of notification emails)
      const emailEnabled = privateProfile.emailNotificationsEnabled ??
        afterData.emailNotificationsEnabled ??
        true;
      if (!emailEnabled) {
        console.log(`Ban email skipped for ${userId} - opted out of email notifications`);
        return;
      }

      const transporter = nodemailer.createTransport({
        service: "gmail",
        auth: {user: gmailEmail.value(), pass: gmailPassword.value()},
      });

      const html = wrapInTemplate("Konto zablokowane", `
        <p>Cześć, ${escapeHtml(userName)}.</p>
        <p>${banInfo}</p>
        <table>
          <tr><td>Powód:</td><td>${escapeHtml(banReason)}</td></tr>
        </table>
        <p>Jeśli uważasz, że to pomyłka, skontaktuj się z nami odpowiadając na ten email.</p>
      `);

      await transporter.sendMail({
        from: `kidZone <${gmailEmail.value()}>`,
        to: userEmail,
        subject: "[kidZone] Twoje konto zostało zablokowane",
        html,
      });

      console.log(`Ban email sent for ${userId}`);
    }
  }
);


// --- HTTP Endpoint: Admin usuwa użytkownika z powodem ---
export const adminDeleteUser = onRequest(
  {secrets: [gmailEmail, gmailPassword], cors: true},
  async (req, res) => {
    const adminUid = await verifyAdminRequest(req, res);
    if (!adminUid) return;

    const userId = req.query.userId as string;
    const reason = req.query.reason as string || "Naruszenie regulaminu";

    if (!userId) {
      res.status(400).send(renderAdminResponse("Błąd", "Brak userId w żądaniu."));
      return;
    }

    try {
      const contact = await getUserContact(userId);
      if (!contact.exists) {
        res.status(404).send(renderAdminResponse("Nie znaleziono", "Użytkownik nie istnieje."));
        return;
      }

      const userName = contact.name || "Użytkowniku";
      const userEmail = contact.email;

      // Najpierw konto Auth: gdyby zostało, aplikacja odtworzyłaby profil przy logowaniu (bez blokady).
      try {
        await admin.auth().deleteUser(userId);
      } catch (authErr) {
        // Konto mogło zniknąć przy poprzedniej, przerwanej próbie.
        if ((authErr as {code?: string}).code !== "auth/user-not-found") throw authErr;
      }

      // Przed usunięciem dokumentu: po błędzie administrator nadal widzi konto i może ponowić próbę.
      const anonymized = await anonymizeUserContent(db, userId);

      try {
        await admin.storage().bucket().deleteFiles({prefix: `avatars/${userId}/`});
      } catch (storageErr) {
        console.warn(`Could not delete avatar of ${userId}: ${storageErr}`);
      }

      // Znacznik dla onPrivateProfileDeleted: użytkownik dostaje niżej email z powodem, bez pożegnalnego.
      await db.collection("users").doc(userId).collection("private").doc("profile")
        .set({deletedByAdmin: true}, {merge: true});

      // Usuń dokument użytkownika razem z podkolekcją private (email, tokeny FCM)
      await db.recursiveDelete(db.collection("users").doc(userId));

      // Log audit
      await logAudit(adminUid, "DELETE_USER", {
        userId,
        userName,
        userEmail,
        reason,
        anonymized,
      });

      // Wyślij email z powodem usunięcia
      let emailSent = false;
      if (userEmail) {
        // Check email opt-in
        if (!contact.emailEnabled) {
          console.log(`User deletion email skipped for ${userId} - opted out`);
        } else {
          const transporter = nodemailer.createTransport({
            service: "gmail",
            auth: {user: gmailEmail.value(), pass: gmailPassword.value()},
          });

          const html = wrapInTemplate("Konto usunięte", `
            <p>Cześć, ${escapeHtml(userName)}.</p>
            <p>Twoje konto w kidZone zostało usunięte przez administratora.</p>
            <table>
              <tr><td>Powód:</td><td>${escapeHtml(reason)}</td></tr>
            </table>
            <p>Jeśli uważasz, że to pomyłka, skontaktuj się z nami odpowiadając na ten email.</p>
          `);

          await transporter.sendMail({
            from: `kidZone <${gmailEmail.value()}>`,
            to: userEmail,
            subject: "[kidZone] Twoje konto zostało usunięte",
            html,
          });
          emailSent = true;
        }
      }

      res.status(200).send(renderAdminResponse("Użytkownik usunięty", `Konto ${userName} zostało usunięte. ${emailSent ? "Email z powodem wysłany." : "Email nie został wysłany."}`));
    } catch (err) {
      console.error("adminDeleteUser error:", err);
      res.status(500).send(renderAdminResponse("Błąd serwera", `${err}`));
    }
  }
);


// --- HTTP Endpoint: Admin usuwa zdjęcie z miejsca (z panelu szczegółów) ---
export const adminDeletePhotoFromPlace = onRequest(
  {secrets: [gmailEmail, gmailPassword], cors: true},
  async (req, res) => {
    const adminUid = await verifyAdminRequest(req, res);
    if (!adminUid) return;

    const placeId = req.query.placeId as string;
    const photoUrl = req.query.photoUrl as string;
    const reason = req.query.reason as string || "Naruszenie regulaminu";

    if (!placeId || !photoUrl) {
      res.status(400).send(renderAdminResponse("Błąd", "Brak placeId lub photoUrl."));
      return;
    }

    try {
      const placeDoc = await db.collection("places").doc(placeId).get();
      if (!placeDoc.exists) {
        res.status(404).send(renderAdminResponse("Nie znaleziono", "Miejsce nie istnieje."));
        return;
      }

      const placeData = placeDoc.data();
      const placeName = placeData?.name || "Nieznane miejsce";
      const photoUploadedBy: Record<string, string> = placeData?.photoUploadedBy || {};
      const uploaderId = photoUploadedBy[photoUrl] || "";

      // Usuń URL z photoUrls oraz powiązany hash i autora
      await db.collection("places").doc(placeId).update(removePhotoFields(placeData || {}, photoUrl));

      // Usuń plik z Storage
      try {
        const filePath = decodeStoragePath(photoUrl);
        if (filePath) {
          const bucket = admin.storage().bucket();
          await bucket.file(filePath).delete();
        }
      } catch (storageErr) {
        console.warn(`Could not delete photo from storage: ${storageErr}`);
      }

      // Log audit
      await logAudit(adminUid, "DELETE_PHOTO_FROM_PLACE", {
        placeId,
        placeName,
        photoUrl,
        reason,
      });

      // Wyślij email do uploadera
      if (uploaderId && uploaderId !== "admin") {
        const uploader = await getUserContact(uploaderId);
        if (uploader.exists) {
          const userEmail = uploader.email;
          const userName = uploader.name || "Użytkowniku";
          // Check email opt-in
          const emailEnabled = uploader.emailEnabled;
          if (userEmail && emailEnabled) {
            const transporter = nodemailer.createTransport({
              service: "gmail",
              auth: {user: gmailEmail.value(), pass: gmailPassword.value()},
            });
            const html = wrapInTemplate("Zdjęcie usunięte", `
              <p>Cześć, ${escapeHtml(userName)}.</p>
              <p>Twoje zdjęcie dodane do miejsca <strong>${escapeHtml(placeName)}</strong> zostało usunięte przez administratora.</p>
              <table>
                <tr><td>Powód:</td><td>${escapeHtml(reason)}</td></tr>
              </table>
              <p>Jeśli uważasz, że to pomyłka, skontaktuj się z nami odpowiadając na ten email.</p>
            `);
            await transporter.sendMail({
              from: `kidZone <${gmailEmail.value()}>`,
              to: userEmail,
              subject: `[kidZone] Twoje zdjęcie zostało usunięte z "${placeName}"`,
              html,
            });
          } else if (userEmail && !emailEnabled) {
            console.log(`Photo deletion email skipped for ${uploaderId} - opted out`);
          }
        }
      }

      res.status(200).send(renderAdminResponse("Zdjęcie usunięte", `Zdjęcie z "${placeName}" zostało usunięte. Email z powodem wysłany.`));
    } catch (err) {
      console.error("adminDeletePhotoFromPlace error:", err);
      res.status(500).send(renderAdminResponse("Błąd serwera", `${err}`));
    }
  }
);


// --- HTTP Endpoint: Admin aktualizuje email użytkownika (sync Firestore + Auth) ---
export const adminUpdateUserEmail = onRequest(
  {cors: true},
  async (req, res) => {
    const adminUid = await verifyAdminRequest(req, res);
    if (!adminUid) return;

    const userId = req.query.userId as string;
    const newEmail = req.query.email as string;

    if (!userId || !newEmail) {
      res.status(400).send(renderAdminResponse("Błąd", "Wymagane parametry: userId, email."));
      return;
    }

    if (!newEmail.includes("@") || !newEmail.includes(".")) {
      res.status(400).send(renderAdminResponse("Błąd", "Nieprawidłowy format adresu email."));
      return;
    }

    try {
      // 1. Aktualizuj email w Firebase Auth
      await admin.auth().updateUser(userId, {email: newEmail});

      // 2. Aktualizuj email w prywatnym profilu; publiczny dokument czyta każdy zalogowany
      const userRef = db.collection("users").doc(userId);
      await userRef.collection("private").doc("profile").set({
        userId,
        email: newEmail,
        updatedAtMillis: Date.now(),
      }, {merge: true});
      await userRef.update({email: admin.firestore.FieldValue.delete()});

      // Log audit
      await logAudit(adminUid, "UPDATE_USER_EMAIL", {userId, newEmail});

      res.status(200).send(renderAdminResponse(
        "Email zaktualizowany",
        `Email użytkownika ${userId} zmieniony na ${newEmail} (Auth + Firestore).`
      ));
    } catch (err: unknown) {
      console.error("adminUpdateUserEmail error:", err);
      const errorCode = typeof err === "object" && err !== null && "code" in err ?
        String(err.code) :
        "";
      if (errorCode === "auth/email-already-exists") {
        res.status(409).send(renderAdminResponse("Konflikt", "Ten adres email jest już używany przez inne konto."));
      } else if (errorCode === "auth/invalid-email") {
        res.status(400).send(renderAdminResponse("Błąd", "Nieprawidłowy format adresu email."));
      } else if (errorCode === "auth/user-not-found") {
        res.status(404).send(renderAdminResponse("Nie znaleziono", "Użytkownik nie istnieje w Firebase Auth."));
      } else {
        const errorMessage = err instanceof Error ? err.message : String(err);
        res.status(500).send(renderAdminResponse("Błąd serwera", errorMessage));
      }
    }
  }
);

/**
 * 🎯 Cel: Ostrzeżenie użytkownika przed blokadą konta (push i e-mail).
 * ⚡ Wyzwalacz (Trigger): HTTP Endpoint (onRequest).
 * 📥 Wejście: `userId`, `reason` (do 500 znaków).
 * ✅ Efekty uboczne: Wpis `WARN_USER` w audit_logs. Odpowiedź JSON mówi, co udało się wysłać;
 *    przy wyłączonych e-mailach i braku telefonu ostrzeżenie nie dociera.
 * 🛡️ Bezpieczeństwo: Tylko administrator.
 */
export const adminWarnUser = onRequest(
  {secrets: [gmailEmail, gmailPassword], cors: true},
  async (req, res) => {
    const adminUid = await verifyAdminRequest(req, res);
    if (!adminUid) return;

    const userId = typeof req.query.userId === "string" ? req.query.userId : "";
    const reason = warningReason(req.query.reason);
    if (!userId || userId.includes("/") || !reason) {
      res.status(400).json({error: "Wymagane parametry: userId i reason (do 500 znaków)."});
      return;
    }

    try {
      const contact = await getUserContact(userId);
      if (!contact.exists) {
        res.status(404).json({error: "Użytkownik nie istnieje."});
        return;
      }

      // Błąd jednego kanału nie może zatrzymać drugiego.
      let pushSent = false;
      try {
        const userDoc = await db.collection("users").doc(userId).get();
        const tokens = await getFcmTokens(userId, userDoc.data());
        if (tokens.length > 0) {
          const response = await admin.messaging().sendEachForMulticast({
            tokens,
            data: warningPush(reason),
            android: {priority: "high"},
          });
          pushSent = response.successCount > 0;
          await cleanStaleTokens(response, tokens, userId);
        }
      } catch (err) {
        console.error(`Warning push failed for ${userId}:`, err);
      }

      let emailSent = false;
      if (contact.email && contact.emailEnabled) {
        try {
          const transporter = nodemailer.createTransport({
            service: "gmail",
            auth: {user: gmailEmail.value(), pass: gmailPassword.value()},
          });
          await transporter.sendMail({
            from: `kidZone <${gmailEmail.value()}>`,
            to: contact.email,
            ...warningEmail(contact.name, reason),
          });
          emailSent = true;
        } catch (err) {
          console.error(`Warning email failed for ${userId}:`, err);
        }
      }

      await logAudit(adminUid, "WARN_USER", {userId, reason, pushSent, emailSent});
      res.status(200).json({pushSent, emailSent});
    } catch (err) {
      console.error("adminWarnUser error:", err);
      res.status(500).json({error: "Nie udało się wysłać ostrzeżenia."});
    }
  }
);

/**
 * 🎯 Cel: Odpowiedź e-mailem na wiadomość z formularza kontaktowego.
 * ⚡ Wyzwalacz (Trigger): HTTP Endpoint (onRequest), tylko POST, żeby treść nie trafiła do logów adresów.
 * 📥 Wejście (JSON): `messageId`, `reply` (do 2000 znaków), `language` (`pl` lub `en`),
 *    `attachments` (`[{name, data}]` w base64, do 5 plików i 10 MB).
 * ✅ Efekty uboczne: Odpowiedź i nazwy załączników (bez plików) w polu `replies`,
 *    status `done`, wpis `REPLY_MESSAGE` bez treści w audit_logs.
 *    `{saved: false}` oznacza, że e-mail wyszedł, ale zapis się nie udał; nie należy wysyłać ponownie.
 * 🛡️ Bezpieczeństwo: Tylko administrator. Adres pochodzi z konta, a nie z wiadomości, bo tam mógłby być cudzy.
 */
export const adminReplyMessage = onRequest(
  // Załączniki są w pamięci kilka razy: w żądaniu, po odkodowaniu i w gotowym e-mailu.
  {secrets: [gmailEmail, gmailPassword], cors: true, memory: "512MiB"},
  async (req, res) => {
    const adminUid = await verifyAdminRequest(req, res);
    if (!adminUid) return;
    if (req.method !== "POST") {
      res.status(405).json({error: "Wymagana metoda POST."});
      return;
    }

    const messageId = typeof req.body?.messageId === "string" ? req.body.messageId : "";
    const reply = replyText(req.body?.reply);
    if (!messageId || messageId.includes("/") || !reply) {
      res.status(400).json({error: "Wymagane pola: messageId i reply (do 2000 znaków)."});
      return;
    }
    const language = replyLanguage(req.body?.language);
    const attachments = replyAttachments(req.body?.attachments);
    if (!attachments) {
      res.status(400).json({error: "Nieprawidłowe załączniki (do 5 plików i 10 MB, zdjęcia i dokumenty)."});
      return;
    }

    try {
      const ref = db.collection("contact_messages").doc(messageId);
      const message = (await ref.get()).data();
      if (!message) {
        res.status(404).json({error: "Wiadomość nie istnieje."});
        return;
      }
      const account = await admin.auth().getUser(String(message.reporterId || "-")).catch((err) => {
        if (err?.code === "auth/user-not-found") return null;
        throw err;
      });
      if (!account?.email) {
        res.status(404).json({error: "Konto autora nie istnieje lub nie ma adresu e-mail."});
        return;
      }

      const transporter = nodemailer.createTransport({
        service: "gmail",
        auth: {user: gmailEmail.value(), pass: gmailPassword.value()},
      });
      await transporter.sendMail({
        from: `kidZone <${gmailEmail.value()}>`,
        to: account.email,
        ...replyEmail(
          account.displayName || String(message.reporterName || ""),
          {subject: String(message.subject || ""), message: String(message.message || "")},
          reply,
          language,
        ),
        attachments,
      });

      let saved = true;
      const now = Date.now();
      try {
        await ref.update({
          replies: FieldValue.arrayUnion({
            text: reply,
            sentAtMillis: now,
            language,
            ...(attachments.length > 0 && {attachments: attachments.map(({filename}) => filename)}),
          }),
          status: "done",
          resolvedAtMillis: now,
        });
      } catch (err) {
        saved = false;
        console.error(`Reply to ${messageId} was sent but not saved:`, err);
      }
      await logAudit(adminUid, "REPLY_MESSAGE", {messageId, userId: account.uid});
      res.status(200).json({saved, sentAtMillis: now});
    } catch (err) {
      console.error(`adminReplyMessage error for ${messageId}:`, err);
      res.status(500).json({error: "Nie udało się wysłać odpowiedzi."});
    }
  }
);

/**
 * 🎯 Cel: Ostatnia aktywność użytkowników dla tabeli w panelu.
 * ⚡ Wyzwalacz (Trigger): HTTP Endpoint (onRequest).
 * ✅ Efekty uboczne: Brak; tylko odczyt z Firebase Auth, bez odczytów Firestore.
 *    Odpowiedź JSON: `{activity: {uid: millis}}`.
 * 🛡️ Bezpieczeństwo: Tylko administrator.
 */
export const adminUserActivity = onRequest({cors: true}, async (req, res) => {
  if (!await verifyAdminRequest(req, res)) return;
  try {
    const activity: Record<string, number> = {};
    let pageToken: string | undefined;
    do {
      const page = await admin.auth().listUsers(1000, pageToken);
      Object.assign(activity, lastActivity(page.users));
      pageToken = page.pageToken;
    } while (pageToken);
    res.set("Cache-Control", "private, no-store");
    res.status(200).json({activity});
  } catch (err) {
    console.error("adminUserActivity error:", err);
    res.status(500).json({error: "Nie udało się wczytać aktywności."});
  }
});

// --- HTTP Endpoint: Rate limit check ---
export const checkRateLimit = onRequest(
  {cors: true},
  async (req, res) => {
    const authHeader = req.headers.authorization || "";
    if (!authHeader.startsWith("Bearer ")) {
      res.status(401).json({allowed: false, reason: "Unauthorized"});
      return;
    }
    const idToken = authHeader.split("Bearer ")[1];

    try {
      const decoded = await admin.auth().verifyIdToken(idToken);
      const uid = decoded.uid;
      const action = req.query.action as string;

      if (!action) {
        res.status(400).json({allowed: false, reason: "Missing action parameter"});
        return;
      }

      const limits: Record<string, {maxPerHour: number; collection: string; userField: string}> = {
        addPlace: {maxPerHour: 10, collection: "places", userField: "ownerUserId"},
        addReview: {maxPerHour: 20, collection: "reviews", userField: "userId"},
        reportPlace: {maxPerHour: 10, collection: "place_reports", userField: "reporterId"},
        reportReview: {maxPerHour: 10, collection: "review_reports", userField: "reporterId"},
        reportPhoto: {maxPerHour: 10, collection: "photo_reports", userField: "reporterId"},
        reportUser: {maxPerHour: 10, collection: "user_reports", userField: "reporterId"},
      };

      const config = limits[action];
      if (!config) {
        res.status(200).json({allowed: true});
        return;
      }

      const oneHourAgo = Date.now() - 60 * 60 * 1000;
      const recentDocs = await db.collection(config.collection)
        .where(config.userField, "==", uid)
        .where("createdAtMillis", ">", oneHourAgo)
        .limit(config.maxPerHour + 1)
        .get();

      if (recentDocs.size >= config.maxPerHour) {
        res.status(429).json({
          allowed: false,
          reason: `Przekroczono limit ${config.maxPerHour} akcji na godzinę.`,
          retryAfterMinutes: 60,
        });
      } else {
        res.status(200).json({allowed: true, remaining: config.maxPerHour - recentDocs.size});
      }
    } catch (err) {
      console.error("checkRateLimit error:", err);
      res.status(200).json({allowed: true}); // fail-open
    }
  }
);


// =============================================================================
// FB2 — Daily Cleanup Scheduler
// =============================================================================

/**
 * 🎯 Cel: Automatyczne sprzątanie bazy danych i plików Storage.
 *
 * ⚡ Wyzwalacz (Trigger): Harmonogram (onSchedule) - codziennie o 03:00.
 *
 * ✅ Efekty uboczne:
 * - Usuwanie wygasłych blokad użytkowników (bans).
 * - Usuwanie osieroconych zdjęć z Firebase Storage.
 * - Czyszczenie starych, odrzuconych raportów (>90 dni).
 * - Czyszczenie liczników e-maili logowania (>24 h).
 *
 * ✅ Gwarancje: Idempotentność (bezpieczne do wielokrotnego uruchomienia).
 */
export const dailyCleanup = onSchedule(
  {
    schedule: "every day 03:00",
    timeZone: "Europe/Warsaw",
  },
  async () => {
    console.log("dailyCleanup: starting...");

    const results = {
      expiredBansCleared: 0,
      orphanedPhotosDeleted: 0,
      staleReportsCleaned: 0,
    };

    // ─── 1. Expired bans ─────────────────────────────────────────────────
    try {
      const now = Date.now();
      // Find users with temporary bans that have expired
      // (bannedUntilMillis > 0 means temporary; -1 = permanent)
      const expiredBansSnap = await db.collection("users")
        .where("bannedUntilMillis", ">", 0)
        .where("bannedUntilMillis", "<", now)
        .get();

      const batch = db.batch();
      for (const doc of expiredBansSnap.docs) {
        batch.update(doc.ref, {
          bannedUntilMillis: admin.firestore.FieldValue.delete(),
          banReason: admin.firestore.FieldValue.delete(),
        });
        results.expiredBansCleared++;
      }

      if (results.expiredBansCleared > 0) {
        await batch.commit();
        console.log(`dailyCleanup: cleared ${results.expiredBansCleared} expired bans`);
      }
    } catch (err) {
      console.error("dailyCleanup: expired bans error:", err);
    }

    // ─── 2. Orphaned photos (Storage cleanup) ────────────────────────────
    try {
      // Zgłoszenia, przy których administrator usunął zdjęcie, a plik mógł zostać w Storage.
      // Przedział zamiast samej górnej granicy: inaczej limit(50) co noc brałby te same, najstarsze.
      const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
      const fourteenDaysAgo = Date.now() - 14 * 24 * 60 * 60 * 1000;
      const resolvedPhotoReports = await db.collection("photo_reports")
        .where("status", "==", "resolved")
        .where("resolvedAtMillis", ">", fourteenDaysAgo)
        .where("resolvedAtMillis", "<", sevenDaysAgo)
        .limit(50)
        .get();

      for (const doc of resolvedPhotoReports.docs) {
        const data = doc.data();
        const photoUrl = data.photoUrl;
        if (photoUrl && wasPhotoDeletedByAdmin(data)) {
          try {
            const bucket = admin.storage().bucket();
            // Extract path from download URL
            const urlPath = decodeURIComponent(
              photoUrl.split("/o/")[1]?.split("?")[0] || ""
            );
            if (urlPath) {
              const file = bucket.file(urlPath);
              const [exists] = await file.exists();
              if (exists) {
                await file.delete();
                results.orphanedPhotosDeleted++;
              }
            }
          } catch (photoErr) {
            // Best-effort — don't fail the whole job for one photo
            console.warn(`dailyCleanup: failed to delete photo from report ${doc.id}:`, photoErr);
          }
        }
      }

      if (results.orphanedPhotosDeleted > 0) {
        console.log(`dailyCleanup: deleted ${results.orphanedPhotosDeleted} orphaned photos`);
      }
    } catch (err) {
      console.error("dailyCleanup: orphaned photos error:", err);
    }

    // ─── 3. Stale dismissed reports (>90 days) ───────────────────────────
    try {
      const ninetyDaysAgo = Date.now() - 90 * 24 * 60 * 60 * 1000;
      const collections = ["place_reports", "review_reports", "photo_reports", "user_reports"];

      for (const collName of collections) {
        const staleSnap = await db.collection(collName)
          .where("status", "==", "dismissed")
          .where("resolvedAtMillis", "<", ninetyDaysAgo)
          .limit(100)
          .get();

        if (staleSnap.empty) continue;

        const batch = db.batch();
        for (const doc of staleSnap.docs) {
          batch.delete(doc.ref);
          results.staleReportsCleaned++;
        }
        await batch.commit();
      }

      if (results.staleReportsCleaned > 0) {
        console.log(`dailyCleanup: deleted ${results.staleReportsCleaned} stale dismissed reports`);
      }
    } catch (err) {
      console.error("dailyCleanup: stale reports error:", err);
    }

    // ─── 4. Liczniki e-maili logowania (>24 h) ───────────────────────────
    try {
      const staleLimits = await db.collection("email_limits")
        .where("updatedAtMillis", "<", Date.now() - 24 * 60 * 60 * 1000)
        .limit(500)
        .get();
      const batch = db.batch();
      staleLimits.docs.forEach((doc) => batch.delete(doc.ref));
      await batch.commit();
    } catch (err) {
      console.error("dailyCleanup: email limits error:", err);
    }

    console.log("dailyCleanup: completed", results);
  }
);
