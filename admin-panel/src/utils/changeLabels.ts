import { PLACE_CATEGORY_LABELS, PlaceCategory } from '../types';
import { AMENITY_LABELS, normalizeAmenities } from './amenities';

const FIELD_LABELS: Record<string, string> = {
  name: 'Nazwa',
  description: 'Opis',
  category: 'Kategoria',
  amenities: 'Udogodnienia',
  latitude: 'Szerokość geogr.',
  longitude: 'Długość geogr.',
  address: 'Adres',
};

export function fieldLabel(field: string): string {
  return FIELD_LABELS[field] ?? field;
}

export function formatFieldValue(field: string, value: unknown): string {
  if (value === undefined || value === null || value === '') return '—';
  if (field === 'category') return PLACE_CATEGORY_LABELS[value as PlaceCategory] ?? String(value);
  if (Array.isArray(value)) {
    const items = field === 'amenities' ? normalizeAmenities(value.map(String)) : value;
    return items.map((item) => AMENITY_LABELS[String(item)] ?? String(item)).join(', ') || '—';
  }
  return String(value);
}
