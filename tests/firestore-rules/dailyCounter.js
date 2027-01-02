import firebase from 'firebase/compat/app';

const now = () => firebase.firestore.FieldValue.serverTimestamp();

/** Licznik taki, jaki zapisuje aplikacja (`DailyLimits.kt`). */
export async function nextCounter(db, uid, kind, path) {
  const ref = db.doc(`daily_limits/${uid}_${kind}`);
  const previous = (await ref.get()).data();
  return {
    ref,
    data: {
      kind,
      count: (previous?.count ?? 0) + 1,
      windowStartAt: previous?.windowStartAt ?? now(),
      lastAt: now(),
      lastPath: path,
    },
  };
}

/** Dodaje dokument razem z licznikiem, jak aplikacja. */
export async function createCounted(db, uid, kind, path, data) {
  const counter = await nextCounter(db, uid, kind, path);
  const batch = db.batch();
  batch.set(counter.ref, counter.data);
  batch.set(db.doc(path), data);
  return batch.commit();
}
