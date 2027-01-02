import type {Auth} from "firebase-admin/auth";
import type {Firestore} from "firebase-admin/firestore";

/** Role administratorów. Kolekcja nie jest publiczna, w odróżnieniu od `users/{uid}`. */
export const USER_ROLES = "user_roles";

/**
 * Ustawia custom claim `admin` według `user_roles/{uid}`.
 *
 * Czyta bieżący dokument zamiast danych zdarzenia, bo Firestore nie gwarantuje kolejności
 * zdarzeń: spóźnione nadanie roli nie może cofnąć jej odebrania.
 *
 * Odebranie roli unieważnia też sesje: wydany token ma claim jeszcze do godziny, a dzięki temu
 * funkcje `admin*` odrzucają go od razu. Były administrator musi zalogować się ponownie.
 */
export async function syncAdminClaim(db: Firestore, auth: Auth, uid: string): Promise<boolean> {
  const isAdmin = (await db.collection(USER_ROLES).doc(uid).get()).data()?.role === "admin";
  try {
    await auth.setCustomUserClaims(uid, {admin: isAdmin});
    if (!isAdmin) await auth.revokeRefreshTokens(uid);
  } catch (err) {
    // Rola znika też razem z kontem, a wtedy nie ma już komu zmieniać uprawnień.
    if ((err as {code?: string}).code !== "auth/user-not-found") throw err;
  }
  return isAdmin;
}
