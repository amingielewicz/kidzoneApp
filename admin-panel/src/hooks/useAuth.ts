import { createContext, useContext } from 'react';
import { User } from 'firebase/auth';

export interface AuthContextValue {
  user: User | null;
  isAdmin: boolean;
  /** Pierwsze sprawdzenie sesji po otwarciu panelu. */
  loading: boolean;
  signingIn: boolean;
  error: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth requires AuthProvider');
  return value;
}
