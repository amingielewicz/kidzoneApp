import { doc, getDoc } from 'firebase/firestore';
import { Review } from '../types';
import { cached } from '../utils/cached';
import { db } from './firebase';

export const placeNames = cached(async (id) => {
  const place = await getDoc(doc(db, 'places', id));
  return place.exists() ? String(place.data().name || 'Bez nazwy') : 'Miejsce usunięte';
});

export const DELETED_USER = 'Konto usunięte';

export const userNames = cached(async (id) => {
  const user = await getDoc(doc(db, 'users', id));
  return user.exists() ? String(user.data().name || 'Bez nazwy') : DELETED_USER;
});

/** E-mail jest tylko w `private/profile`. Stare konta mogą mieć go jeszcze w publicznym dokumencie. */
export const userEmails = cached(async (id) => {
  const profile = await getDoc(doc(db, 'users', id, 'private', 'profile'));
  return String(profile.data()?.email || '');
});

/** `null`, gdy opinię usunięto. */
export const reviews = cached(async (id): Promise<Review | null> => {
  const review = await getDoc(doc(db, 'reviews', id));
  return review.exists() ? ({ id, ...review.data() } as Review) : null;
});
