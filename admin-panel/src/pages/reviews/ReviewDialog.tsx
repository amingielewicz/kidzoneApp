import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Rating,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import { doc, updateDoc } from 'firebase/firestore';
import { CopyId } from '../../components/CopyId';
import { db } from '../../services/firebase';
import { firestoreUrl } from '../../services/firebaseConsole';
import { reviews } from '../../services/lookups';
import { Review } from '../../types';
import { formatDateTime } from '../../utils/format';

/** Jak `REVIEW_COMMENT_MAX_LENGTH` w aplikacji. Dłuższej opinii autor nie mógłby potem zapisać. */
const COMMENT_MAX_LENGTH = 500;

interface ReviewDialogProps {
  review: Review;
  placeName?: string;
  onClose: () => void;
  onSaved: (changes: Partial<Review>) => void;
  onDelete: () => void;
}

export function ReviewDialog(props: ReviewDialogProps) {
  const { review, placeName, onClose, onSaved, onDelete } = props;
  const [editing, setEditing] = useState(false);
  const [comment, setComment] = useState(review.comment || '');
  const [rating, setRating] = useState(review.rating);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const photos = review.photoUrls || [];
  const tooLong = comment.trim().length > COMMENT_MAX_LENGTH;

  function cancel() {
    setComment(review.comment || '');
    setRating(review.rating);
    setFailed(false);
    setEditing(false);
  }

  async function save() {
    setSaving(true);
    setFailed(false);
    try {
      const changes = { comment: comment.trim(), rating, updatedAtMillis: Date.now() };
      await updateDoc(doc(db, 'reviews', review.id), changes);
      reviews.forget(review.id);
      setComment(changes.comment);
      setEditing(false);
      onSaved(changes);
    } catch (err) {
      console.error('Failed to save review:', err);
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onClose={saving ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle display="flex" justifyContent="space-between" alignItems="center">
        Opinia
        {!editing && (
          <Tooltip title="Edytuj opinię">
            <IconButton aria-label="Edytuj opinię" onClick={() => setEditing(true)}>
              <EditIcon />
            </IconButton>
          </Tooltip>
        )}
      </DialogTitle>
      <DialogContent dividers>
        <Box display="flex" flexDirection="column" gap={2}>
          <Typography variant="body2" color="text.secondary" component="div">
            {review.userId ? (
              <Link to={`/users?q=${review.userId}`}>{review.authorName || 'Anonim'}</Link>
            ) : (
              review.authorName || 'Anonim'
            )}{' '}
            · {formatDateTime(review.createdAtMillis)}
            <br />
            Miejsce: <Link to={`/places?q=${review.placeId}`}>{placeName ?? '…'}</Link>
            <br />
            <CopyId id={review.id} of="opinii" href={firestoreUrl('reviews', review.id)} />
          </Typography>

          <Rating
            value={rating}
            readOnly={!editing}
            onChange={(_, value) => value && setRating(value)}
            getLabelText={(value) => `Ocena: ${value} z 5`}
            sx={{ alignSelf: 'flex-start' }}
          />
          {editing ? (
            <TextField
              label="Treść opinii"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              error={tooLong}
              helperText={`${comment.trim().length}/${COMMENT_MAX_LENGTH}`}
              multiline
              minRows={4}
              autoFocus
            />
          ) : (
            <Typography sx={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
              {review.comment || 'Bez komentarza'}
            </Typography>
          )}
          {failed && (
            <Alert severity="error">Nie udało się zapisać opinii. Spróbuj ponownie.</Alert>
          )}

          {photos.length > 0 ? (
            <Box display="flex" flexWrap="wrap" gap={1.5}>
              {photos.map((url, i) => (
                <a key={url} href={url} target="_blank" rel="noopener noreferrer">
                  <img
                    src={url}
                    alt={`Zdjęcie ${i + 1} z opinii`}
                    loading="lazy"
                    style={{ width: 150, height: 150, objectFit: 'cover', borderRadius: 10 }}
                  />
                </a>
              ))}
            </Box>
          ) : (
            <Typography variant="body2" color="text.secondary">
              Bez zdjęć.
            </Typography>
          )}
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2, justifyContent: 'space-between' }}>
        {editing ? (
          <>
            <Button onClick={cancel} disabled={saving}>
              Anuluj
            </Button>
            <Button variant="contained" onClick={save} loading={saving} disabled={tooLong}>
              Zapisz
            </Button>
          </>
        ) : (
          <>
            <Button color="error" onClick={onDelete}>
              Usuń opinię
            </Button>
            <Button variant="outlined" onClick={onClose}>
              Zamknij
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}
