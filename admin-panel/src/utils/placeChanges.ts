import { encodeGeohash } from '../services/geohash';
import { PLACE_CATEGORY_LABELS } from '../types';
import { normalizeAmenities } from './amenities';
import { UserFacingError } from './userFacingError';

const isText = (value: unknown) => typeof value === 'string';
const isWithin = (value: unknown, limit: number) =>
  typeof value === 'number' && Math.abs(value) <= limit;

/** Jedyne pola miejsca, które może zmienić propozycja użytkownika. */
const VALIDATORS = new Map<string, (value: unknown) => boolean>([
  ['name', (value) => typeof value === 'string' && value.trim().length > 0],
  ['description', isText],
  ['address', isText],
  ['category', (value) => Object.keys(PLACE_CATEGORY_LABELS).includes(value as string)],
  ['amenities', (value) => Array.isArray(value) && value.every(isText)],
  ['latitude', (value) => isWithin(value, 90)],
  ['longitude', (value) => isWithin(value, 180)],
]);

export function isAllowedChange(field: string): boolean {
  return VALIDATORS.has(field);
}

/**
 * Buduje zapis do `places` z propozycji użytkownika. Reguły nie sprawdzają pól propozycji `EDIT`,
 * a panel zapisuje jako administrator, więc obce pola (np. `ownerUserId`) trzeba tu pominąć.
 * Rzuca błąd, gdy dozwolone pole ma złą wartość albo nie ma czego zapisać.
 */
export function buildPlaceUpdates(changes: Record<string, unknown>): Record<string, unknown> {
  const updates: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(changes)) {
    const isValid = VALIDATORS.get(field);
    if (!isValid) continue;
    if (!isValid(value)) throw new UserFacingError(`Nieprawidłowa wartość pola „${field}”.`);
    updates[field] = field === 'amenities' ? normalizeAmenities(value as string[]) : value;
  }

  if (Object.keys(updates).length === 0)
    throw new UserFacingError('Propozycja nie zawiera zmian, które można zapisać.');
  if ('latitude' in updates !== 'longitude' in updates) {
    throw new UserFacingError('Propozycja zawiera tylko jedną współrzędną.');
  }
  if ('latitude' in updates) {
    updates.geohash = encodeGeohash(updates.latitude as number, updates.longitude as number);
  }
  return updates;
}
