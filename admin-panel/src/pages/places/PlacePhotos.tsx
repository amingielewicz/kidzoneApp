import { useRef, useState } from 'react';
import { Box, Button, IconButton, Tooltip, Typography } from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import { doc, getDoc, runTransaction } from 'firebase/firestore';
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { ActionOptions } from '../../components/ActionDialog';
import { callFunction } from '../../services/cloudFunctions';
import { db } from '../../services/firebase';
import { storage } from '../../services/storage';
import { Place } from '../../types';
import { deleteAndVerify } from '../../utils/deletion';
import { addPhotoFields, MAX_PLACE_PHOTOS, md5Base64ToHex } from '../../utils/placePhotos';
import { UserFacingError } from '../../utils/userFacingError';

interface PlacePhotosProps {
  place: Place;
  editing: boolean;
  onChanged: (changes: Partial<Place>) => void;
  onError: (text: string, err: unknown) => void;
  ask: (options: ActionOptions) => void;
}

async function uploadPhoto(placeId: string, file: File): Promise<string[]> {
  const storageRef = ref(storage, `places/${placeId}/${Date.now()}_${file.name}`);
  const { metadata } = await uploadBytes(storageRef, file);
  try {
    if (!metadata.md5Hash) throw new Error('Storage did not return a hash');
    const hash = md5Base64ToHex(metadata.md5Hash);
    const url = await getDownloadURL(storageRef);
    const placeRef = doc(db, 'places', placeId);
    // Transakcja, żeby nie nadpisać zdjęcia dodanego w tej samej chwili w aplikacji.
    return await runTransaction(db, async (transaction) => {
      const place = await transaction.get(placeRef);
      if (!place.exists()) throw new UserFacingError('To miejsce zostało usunięte.');
      const updates = addPhotoFields(place.data(), url, hash);
      transaction.update(placeRef, updates);
      return updates.photoUrls;
    });
  } catch (err) {
    // Bez wpisu w miejscu plik zostałby w Storage na zawsze.
    await deleteObject(storageRef).catch((e) => console.warn('Cleanup failed:', e));
    throw err;
  }
}

export function PlacePhotos({ place, editing, onChanged, onError, ask }: PlacePhotosProps) {
  const [uploading, setUploading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const photos = place.photoUrls || [];

  async function add(file: File) {
    setUploading(true);
    try {
      onChanged({ photoUrls: await uploadPhoto(place.id, file) });
    } catch (err) {
      onError(
        err instanceof UserFacingError
          ? err.message
          : 'Nie udało się dodać zdjęcia. Spróbuj ponownie.',
        err,
      );
    } finally {
      setUploading(false);
    }
  }

  function askDelete(photoUrl: string) {
    ask({
      title: 'Usunąć zdjęcie?',
      text: 'Tego nie można cofnąć. Powód wyślemy osobie, która dodała zdjęcie.',
      confirmLabel: 'Usuń',
      color: 'error',
      needsReason: true,
      errorText: 'Nie udało się usunąć zdjęcia. Spróbuj ponownie.',
      action: async (reason) => {
        await deleteAndVerify(
          () => callFunction('adminDeletePhotoFromPlace', { placeId: place.id, photoUrl, reason }),
          async () => {
            const current = (await getDoc(doc(db, 'places', place.id))).data();
            return !(current?.photoUrls || []).includes(photoUrl);
          },
        );
        onChanged({ photoUrls: photos.filter((url) => url !== photoUrl) });
      },
    });
  }

  return (
    <>
      <Box display="flex" alignItems="center" gap={2} mb={2}>
        {editing && (
          <>
            <Button
              variant="outlined"
              loading={uploading}
              disabled={photos.length >= MAX_PLACE_PHOTOS}
              onClick={() => input.current?.click()}
            >
              Dodaj zdjęcie
            </Button>
            <input
              ref={input}
              type="file"
              hidden
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void add(file);
                e.target.value = '';
              }}
            />
          </>
        )}
        <Typography variant="body2" color="text.secondary">
          {photos.length} z {MAX_PLACE_PHOTOS}
        </Typography>
      </Box>
      <Box display="flex" flexWrap="wrap" gap={2}>
        {photos.map((url, i) => (
          <Box key={url} position="relative">
            <a href={url} target="_blank" rel="noopener noreferrer">
              <img
                src={url}
                alt={`Zdjęcie ${i + 1}`}
                loading="lazy"
                style={{ width: 150, height: 150, objectFit: 'cover', borderRadius: 10 }}
              />
            </a>
            {editing && (
              <Tooltip title="Usuń zdjęcie">
                <IconButton
                  aria-label={`Usuń zdjęcie ${i + 1}`}
                  size="small"
                  color="error"
                  onClick={() => askDelete(url)}
                  sx={{
                    position: 'absolute',
                    top: 6,
                    right: 6,
                    bgcolor: '#fff',
                    '&:hover': { bgcolor: '#ffebee' },
                  }}
                >
                  <DeleteIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            )}
          </Box>
        ))}
      </Box>
    </>
  );
}
