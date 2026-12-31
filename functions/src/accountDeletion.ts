import type {Firestore} from "firebase-admin/firestore";

/** Limit zapisów w jednej paczce Firestore. */
const BATCH_SIZE = 500;

/**
 * Zrywa powiązanie opinii i miejsc z usuwanym kontem; sama treść zostaje.
 * Musi dawać ten sam wynik co `performAccountDeletion` w `FirebaseAuthRepository.kt`.
 * Można bezpiecznie powtórzyć po błędzie, bo wybiera tylko treści nadal powiązane z kontem.
 */
export async function anonymizeUserContent(
  db: Firestore,
  userId: string,
): Promise<{reviews: number; places: number}> {
  const reviews = await updateOwned(db, "reviews", "userId", userId, {userId: "", authorName: "Inactive user"});
  const places = await updateOwned(db, "places", "ownerUserId", userId, {ownerUserId: ""});
  return {reviews, places};
}

async function updateOwned(
  db: Firestore,
  collection: string,
  ownerField: string,
  userId: string,
  changes: Record<string, string>,
): Promise<number> {
  const {docs} = await db.collection(collection).where(ownerField, "==", userId).select().get();
  for (let i = 0; i < docs.length; i += BATCH_SIZE) {
    const batch = db.batch();
    docs.slice(i, i + BATCH_SIZE).forEach((doc) => batch.update(doc.ref, changes));
    await batch.commit();
  }
  return docs.length;
}
