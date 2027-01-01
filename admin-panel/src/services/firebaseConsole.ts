import { db } from './firebase';

/** Adres dokumentu w konsoli Firebase, w projekcie, z którym połączony jest panel. */
export function firestoreUrl(collection: string, id: string): string {
  return (
    `https://console.firebase.google.com/project/${db.app.options.projectId}` +
    `/firestore/data/${collection}/${encodeURIComponent(id)}`
  );
}
