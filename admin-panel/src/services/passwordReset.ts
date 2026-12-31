import { sendPasswordResetEmail } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { auth, functions } from './firebase';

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
