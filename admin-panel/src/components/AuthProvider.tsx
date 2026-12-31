import { ReactNode, useEffect, useMemo, useState } from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { AuthContext, AuthContextValue } from '../hooks/useAuth';
import { auth, db } from '../services/firebase';
import { authErrorMessage } from '../utils/authErrors';
import { clearCaches } from '../utils/cached';

/** Najpierw Custom Claims z tokena, a gdy ich jeszcze nie ma, pole `role` w Firestore. */
async function checkAdmin(user: User): Promise<boolean> {
  try {
    const token = await user.getIdTokenResult();
    if (token.claims.admin === true) return true;
    return (await getDoc(doc(db, 'users', user.uid))).data()?.role === 'admin';
  } catch (err) {
    console.error('Failed to verify admin status:', err);
    return false;
  }
}

/** Jedna sesja dla całego panelu, żeby strony nie sprawdzały jej osobno. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<{ user: User | null; isAdmin: boolean } | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(
    () =>
      onAuthStateChanged(auth, async (user) => {
        clearCaches();
        const isAdmin = user ? await checkAdmin(user) : false;
        // W trakcie sprawdzania konto mogło się zmienić.
        if (auth.currentUser?.uid === user?.uid) setSession({ user, isAdmin });
      }),
    [],
  );

  const value = useMemo<AuthContextValue>(() => {
    async function run(signIn: () => Promise<unknown>) {
      setSigningIn(true);
      setError(null);
      try {
        await signIn();
      } catch (err) {
        console.warn('Sign-in failed:', err);
        setError(authErrorMessage(err));
      } finally {
        setSigningIn(false);
      }
    }
    return {
      user: session?.user ?? null,
      isAdmin: session?.isAdmin ?? false,
      loading: session === null,
      signingIn,
      error,
      signIn: (email, password) => run(() => signInWithEmailAndPassword(auth, email, password)),
      signInWithGoogle: () => run(() => signInWithPopup(auth, new GoogleAuthProvider())),
      signOut: () => signOut(auth),
    };
  }, [session, signingIn, error]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
