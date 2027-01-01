import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Box,
  Button,
  Checkbox,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Select,
  TextField,
  Typography,
} from '@mui/material';
import { doc, updateDoc } from 'firebase/firestore';
import { useLookup } from '../../hooks/useLookup';
import { db } from '../../services/firebase';
import { encodeGeohash } from '../../services/geohash';
import { placeNames, userEmails, userNames } from '../../services/lookups';
import { Place, PLACE_CATEGORY_LABELS, PlaceCategory } from '../../types';
import { AMENITY_LABELS, normalizeAmenities } from '../../utils/amenities';
import { parseLatitude, parseLongitude } from '../../utils/coordinates';

interface PlaceFormProps {
  place: Place;
  editing: boolean;
  onCancel: () => void;
  onSaved: (changes: Partial<Place>) => void;
  onError: (text: string, err: unknown) => void;
}

export function PlaceForm({ place, editing, onCancel, onSaved, onError }: PlaceFormProps) {
  const saved = {
    name: place.name || '',
    address: place.address || '',
    description: place.description || '',
    category: place.category,
    latitude: String(place.latitude ?? ''),
    longitude: String(place.longitude ?? ''),
    amenities: normalizeAmenities(place.amenities || []),
  };
  const [form, setForm] = useState(saved);
  const [saving, setSaving] = useState(false);
  const owner = place.ownerUserId || '';
  const ownerName = useLookup(userNames, [owner])[owner];
  const ownerEmail = useLookup(userEmails, [owner])[owner];

  const set = (changes: Partial<typeof form>) => setForm((prev) => ({ ...prev, ...changes }));
  const latitude = parseLatitude(form.latitude);
  const longitude = parseLongitude(form.longitude);

  async function save() {
    if (latitude === null || longitude === null) return;
    setSaving(true);
    try {
      const changes = { ...form, latitude, longitude, geohash: encodeGeohash(latitude, longitude) };
      await updateDoc(doc(db, 'places', place.id), changes);
      placeNames.forget(place.id);
      onSaved(changes);
    } catch (err) {
      onError('Nie udało się zapisać miejsca. Spróbuj ponownie.', err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Box display="flex" flexDirection="column" gap={2}>
      <TextField
        label="Nazwa"
        slotProps={{ input: { readOnly: !editing } }}
        value={form.name}
        onChange={(e) => set({ name: e.target.value })}
        size="small"
      />
      <TextField
        label="Adres"
        slotProps={{ input: { readOnly: !editing } }}
        value={form.address}
        onChange={(e) => set({ address: e.target.value })}
        size="small"
      />
      <TextField
        label="Opis"
        slotProps={{ input: { readOnly: !editing } }}
        value={form.description}
        onChange={(e) => set({ description: e.target.value })}
        size="small"
        multiline
        minRows={3}
      />
      <Box display="grid" gap={2} gridTemplateColumns={{ sm: 'repeat(3, minmax(0, 1fr))' }}>
        <FormControl size="small">
          <InputLabel id="place-category">Kategoria</InputLabel>
          <Select
            labelId="place-category"
            label="Kategoria"
            readOnly={!editing}
            value={form.category ?? ''}
            onChange={(e) => set({ category: e.target.value as PlaceCategory })}
          >
            {Object.entries(PLACE_CATEGORY_LABELS).map(([key, label]) => (
              <MenuItem key={key} value={key}>
                {label}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <TextField
          label="Szerokość geogr."
          slotProps={{ input: { readOnly: !editing } }}
          value={form.latitude}
          onChange={(e) => set({ latitude: e.target.value })}
          error={latitude === null}
          helperText={latitude === null ? 'Podaj liczbę od -90 do 90' : undefined}
          size="small"
        />
        <TextField
          label="Długość geogr."
          slotProps={{ input: { readOnly: !editing } }}
          value={form.longitude}
          onChange={(e) => set({ longitude: e.target.value })}
          error={longitude === null}
          helperText={longitude === null ? 'Podaj liczbę od -180 do 180' : undefined}
          size="small"
        />
      </Box>

      <Box component="fieldset" sx={{ border: 0, p: 0, m: 0 }}>
        <Typography component="legend" variant="subtitle2" mb={0.5}>
          Udogodnienia ({form.amenities.length})
        </Typography>
        <Box display="grid" gridTemplateColumns="repeat(auto-fill, minmax(min(100%, 250px), 1fr))">
          {Object.entries(AMENITY_LABELS).map(([key, label]) => (
            <FormControlLabel
              key={key}
              label={label}
              disabled={!editing}
              // Bez edycji dane mają być tak samo czytelne.
              sx={{ '& .MuiFormControlLabel-label.Mui-disabled': { color: 'text.primary' } }}
              slotProps={{ typography: { variant: 'body2' } }}
              control={
                <Checkbox
                  size="small"
                  sx={{ '&.Mui-checked.Mui-disabled': { color: 'primary.main' } }}
                  checked={form.amenities.includes(key)}
                  onChange={(e) =>
                    set({
                      amenities: e.target.checked
                        ? [...form.amenities, key]
                        : form.amenities.filter((a) => a !== key),
                    })
                  }
                />
              }
            />
          ))}
        </Box>
      </Box>

      <Typography variant="body2" color="text.secondary" component="div">
        Dodane przez:{' '}
        {owner ? (
          <Link to={`/users?q=${owner}`}>
            {ownerName ?? '…'}
            {ownerEmail && ` (${ownerEmail})`}
          </Link>
        ) : (
          'konto usunięte'
        )}
      </Typography>
      {/* Zawsze widoczne, także gdy lista udogodnień wymaga przewijania. */}
      {editing && (
        <Box
          position="sticky"
          bottom={-16}
          zIndex={1}
          bgcolor="background.paper"
          display="flex"
          gap={1}
          py={1.5}
          mb={-2}
        >
          <Button
            variant="contained"
            onClick={save}
            loading={saving}
            disabled={latitude === null || longitude === null}
          >
            Zapisz zmiany
          </Button>
          <Button
            disabled={saving}
            onClick={() => {
              setForm(saved);
              onCancel();
            }}
          >
            Anuluj
          </Button>
        </Box>
      )}
    </Box>
  );
}
