import { connectStorageEmulator, getStorage } from 'firebase/storage';
import { app, USE_EMULATORS } from './firebase';

/** Osobno od `firebase.ts`, żeby SDK Storage wczytywało się dopiero ze stroną Miejsca. */
export const storage = getStorage(app);

if (USE_EMULATORS) connectStorageEmulator(storage, '127.0.0.1', 9199);
