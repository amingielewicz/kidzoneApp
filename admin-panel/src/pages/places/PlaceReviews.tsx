import { useEffect, useState } from 'react';
import { Box, IconButton, Rating, Skeleton, Tooltip, Typography } from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { ActionOptions } from '../../components/ActionDialog';
import { db } from '../../services/firebase';
import { reviewDeletion } from '../../services/reviewDeletion';
import { Review } from '../../types';
import { formatDate } from '../../utils/format';

interface PlaceReviewsProps {
  placeId: string;
  editing: boolean;
  onDeleted: () => void;
  onError: (text: string, err: unknown) => void;
  ask: (options: ActionOptions) => void;
}

export function PlaceReviews({ placeId, editing, onDeleted, onError, ask }: PlaceReviewsProps) {
  const [reviews, setReviews] = useState<Review[] | null>(null);

  useEffect(() => {
    let active = true;
    getDocs(query(collection(db, 'reviews'), where('placeId', '==', placeId))).then(
      (snapshot) => {
        if (!active) return;
        setReviews(
          snapshot.docs
            .map((d) => ({ ...d.data(), id: d.id }) as Review)
            .sort((a, b) => (b.createdAtMillis || 0) - (a.createdAtMillis || 0)),
        );
      },
      (err) => active && onError('Nie udało się wczytać opinii.', err),
    );
    return () => {
      active = false;
    };
  }, [placeId, onError]);

  function askDelete(review: Review) {
    ask(
      reviewDeletion(review.id, () => {
        setReviews((prev) => prev && prev.filter((r) => r.id !== review.id));
        onDeleted();
      }),
    );
  }

  if (!reviews) return <Skeleton variant="rounded" height={120} />;
  if (reviews.length === 0) return <Typography color="text.secondary">Brak opinii.</Typography>;

  return reviews.map((review) => (
    <Box
      key={review.id}
      display="flex"
      gap={2}
      py={1.5}
      sx={{ borderBottom: 1, borderColor: 'divider', '&:last-child': { borderBottom: 0 } }}
    >
      <Box flexGrow={1} minWidth={0}>
        <Box display="flex" flexWrap="wrap" alignItems="center" gap={1}>
          <Typography variant="body2" fontWeight={600}>
            {review.authorName || 'Anonim'}
          </Typography>
          <Rating value={review.rating} size="small" readOnly />
          <Typography variant="caption" color="text.secondary">
            {formatDate(review.createdAtMillis)}
          </Typography>
        </Box>
        <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
          {review.comment || 'Bez komentarza'}
        </Typography>
      </Box>
      {editing && (
        <Tooltip title="Usuń opinię">
          <IconButton
            aria-label={`Usuń opinię ${review.id}`}
            size="small"
            color="error"
            onClick={() => askDelete(review)}
            sx={{ alignSelf: 'flex-start' }}
          >
            <DeleteIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      )}
    </Box>
  ));
}
