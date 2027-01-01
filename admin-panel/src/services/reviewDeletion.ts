import { doc, getDoc } from 'firebase/firestore';
import { ActionOptions } from '../components/ActionDialog';
import { deleteAndVerify } from '../utils/deletion';
import { callFunction } from './cloudFunctions';
import { db } from './firebase';
import { reviews } from './lookups';

/** Okno usuwania opinii, wspólne dla listy opinii i strony miejsca. */
export function reviewDeletion(reviewId: string, onDeleted: () => void): ActionOptions {
  return {
    title: 'Usunąć opinię?',
    text: 'Tego nie można cofnąć. Powód wyślemy autorowi e-mailem.',
    confirmLabel: 'Usuń',
    color: 'error',
    needsReason: true,
    errorText: 'Nie udało się usunąć opinii. Spróbuj ponownie.',
    action: async (reason) => {
      await deleteAndVerify(
        () => callFunction('adminDeleteReview', { reviewId, reason }),
        async () => !(await getDoc(doc(db, 'reviews', reviewId))).exists(),
      );
      reviews.forget(reviewId);
      onDeleted();
    },
  };
}
