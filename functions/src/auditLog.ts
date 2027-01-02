import {FieldValue, Firestore, Timestamp} from "firebase-admin/firestore";

/** Pola `details` z adresem e-mail: usunięcie konta i zmiana adresu przez administratora. */
const EMAIL_FIELDS = ["userEmail", "newEmail"];
const RETENTION_MILLIS = 90 * 24 * 60 * 60 * 1000;
const BATCH_SIZE = 500;

/** Usuwa adresy e-mail z wpisów `audit_logs` starszych niż 90 dni. Sam wpis zostaje. */
export async function forgetAuditEmails(db: Firestore, nowMillis: number): Promise<number> {
  let forgotten = 0;
  for (const field of EMAIL_FIELDS) {
    // Wiek sprawdza kod, bo warunek na dwóch polach wymagałby osobnego indeksu, a takich wpisów jest mało.
    const {docs} = await db.collection("audit_logs").where(`details.${field}`, ">", "").get();
    const old = docs.filter((doc) => {
      const timestamp = doc.get("timestamp");
      return timestamp instanceof Timestamp && timestamp.toMillis() < nowMillis - RETENTION_MILLIS;
    });
    for (let i = 0; i < old.length; i += BATCH_SIZE) {
      const batch = db.batch();
      old.slice(i, i + BATCH_SIZE).forEach((doc) => batch.update(doc.ref, {[`details.${field}`]: FieldValue.delete()}));
      await batch.commit();
    }
    forgotten += old.length;
  }
  return forgotten;
}
