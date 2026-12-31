import { doc, getDoc } from 'firebase/firestore';
import { db } from './firebase';

/** Email jest w `users/{uid}/private/profile`; `legacyEmail` to pole ze starych kont. */
export async function getUserEmail(userId: string, legacyEmail?: string): Promise<string> {
  try {
    const profile = await getDoc(doc(db, 'users', userId, 'private', 'profile'));
    return profile.data()?.email || legacyEmail || '';
  } catch (err) {
    console.warn('Failed to fetch user email:', userId, err);
    return legacyEmail || '';
  }
}
