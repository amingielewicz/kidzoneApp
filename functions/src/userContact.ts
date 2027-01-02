import type {Auth} from "firebase-admin/auth";
import type {Firestore} from "firebase-admin/firestore";

export interface UserContact {
  exists: boolean;
  name: string;
  email: string;
  emailEnabled: boolean;
}

/**
 * Dane kontaktowe użytkownika. Adres pochodzi z Firebase Auth, bo kopia w `users/{uid}/private/profile`
 * odświeża się dopiero przy logowaniu i po zmianie lub przywróceniu adresu wskazuje złą skrzynkę.
 * Kopia i pola z `users/{uid}` (stare konta) są używane tylko, gdy Auth nie poda adresu.
 */
export async function loadUserContact(db: Firestore, auth: Auth, userId: string): Promise<UserContact> {
  const userRef = db.collection("users").doc(userId);
  const [userDoc, privateDoc, account] = await Promise.all([
    userRef.get(),
    userRef.collection("private").doc("profile").get(),
    auth.getUser(userId).catch((err) => {
      const code = (err as {code?: string}).code;
      if (code !== "auth/user-not-found") console.warn(`Auth contact lookup failed for ${userId}`, code);
      return null;
    }),
  ]);
  const userData = userDoc.data();
  const privateData = privateDoc.data();
  return {
    exists: userDoc.exists,
    name: userData?.name || "",
    email: account?.email || privateData?.email || userData?.email || "",
    emailEnabled: (privateData?.emailNotificationsEnabled ?? userData?.emailNotificationsEnabled) !== false,
  };
}
