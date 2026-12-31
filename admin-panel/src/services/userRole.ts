import { collection, deleteDoc, doc, getDocs, setDoc } from 'firebase/firestore';
import { db } from './firebase';

/** Role są w `user_roles`, bo `users/{uid}` może czytać każdy zalogowany. */
const USER_ROLES = 'user_roles';

export async function getAdminIds(): Promise<Set<string>> {
  const snap = await getDocs(collection(db, USER_ROLES));
  return new Set(snap.docs.filter((d) => d.data().role === 'admin').map((d) => d.id));
}

/** Zapisuje rolę; uprawnienia (custom claim) nadaje potem funkcja `onAdminRoleChanged`. */
export async function setAdminRole(userId: string, isAdmin: boolean): Promise<void> {
  const ref = doc(db, USER_ROLES, userId);
  if (isAdmin) await setDoc(ref, { role: 'admin', updatedAtMillis: Date.now() });
  else await deleteDoc(ref);
}
