import { sendPasswordResetEmail } from 'firebase/auth';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import { app, auth, USE_EMULATORS } from './firebase';

const functions = getFunctions(app, import.meta.env.VITE_CF_REGION || 'us-central1');

if (USE_EMULATORS) connectFunctionsEmulator(functions, '127.0.0.1', 5001);

/** Wysyła reset hasła w szacie kidZone, a gdy funkcja zawiedzie, standardowy e-mail Firebase. */
export async function sendPasswordReset(email: string): Promise<void> {
  try {
    await httpsCallable(functions, 'sendAuthEmail')({ type: 'reset', language: 'pl', email });
  } catch (err) {
    // Standardowy e-mail Firebase omijałby limit.
    if ((err as { code?: string }).code === 'functions/resource-exhausted') throw err;
    console.warn('Branded password reset failed, using the standard email:', err);
    await sendPasswordResetEmail(auth, email);
  }
}
