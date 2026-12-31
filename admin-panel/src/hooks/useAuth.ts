import { useState, useEffect } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  signOut as firebaseSignOut,
  User,
} from 'firebase/auth';
import { auth } from '../services/firebase';

const googleProvider = new GoogleAuthProvider();

interface AuthState {
  user: User | null;
  isAdmin: boolean;
  loading: boolean;
  error: string | null;
}

export function useAuth() {
  const [state, setState] = useState<AuthState>({
    user: null,
    isAdmin: false,
    loading: true,
    error: null,
  });

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        try {
          // Rola admina jest w Custom Claims. Świeżo nadanej może nie być w zapisanym tokenie,
          // więc przed odmową pobieramy nowy.
          let tokenResult = await user.getIdTokenResult();
          if (tokenResult.claims.admin !== true) tokenResult = await user.getIdTokenResult(true);
          const isAdmin = tokenResult.claims.admin === true;

          setState({ user, isAdmin, loading: false, error: null });
        } catch (err) {
          // Sieć niedostępna — wpuść usera ale odmów admina
          console.error('Failed to verify admin status:', err);
          setState({ user, isAdmin: false, loading: false, error: null });
        }
      } else {
        setState({ user: null, isAdmin: false, loading: false, error: null });
      }
    });

    return () => unsubscribe();
  }, []);

  const signIn = async (email: string, password: string) => {
    try {
      setState((prev) => ({ ...prev, loading: true, error: null }));
      await signInWithEmailAndPassword(auth, email, password);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Nie udało się zalogować';
      setState((prev) => ({ ...prev, loading: false, error: message }));
    }
  };

  const signInWithGoogle = async () => {
    try {
      setState((prev) => ({ ...prev, loading: true, error: null }));
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Nie udało się zalogować przez Google';
      setState((prev) => ({ ...prev, loading: false, error: message }));
    }
  };

  const signOut = async () => {
    await firebaseSignOut(auth);
  };

  return { ...state, signIn, signInWithGoogle, signOut };
}
