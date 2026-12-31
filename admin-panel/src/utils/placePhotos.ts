import { UserFacingError } from './userFacingError';

export const MAX_PLACE_PHOTOS = 5;

/** Storage podaje MD5 w base64, a aplikacja zapisuje go szesnastkowo. */
export function md5Base64ToHex(base64: string): string {
  return Array.from(atob(base64), (char) => char.charCodeAt(0).toString(16).padStart(2, '0')).join(
    '',
  );
}

function asMap(value: unknown): Record<string, string> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, string>)
    : {};
}

/** Reguły odrzucają nowe zdjęcie bez wpisu w `photoHashes` oraz więcej niż 5 zdjęć. */
export function addPhotoFields(place: Record<string, unknown>, url: string, hash: string) {
  const urls = Array.isArray(place.photoUrls) ? (place.photoUrls as string[]) : [];
  if (urls.length >= MAX_PLACE_PHOTOS) {
    throw new UserFacingError(`Miejsce może mieć najwyżej ${MAX_PLACE_PHOTOS} zdjęć.`);
  }
  return {
    photoUrls: [...urls, url],
    photoHashes: { ...asMap(place.photoHashes), [url]: hash },
    photoUploadedBy: { ...asMap(place.photoUploadedBy), [url]: 'admin' },
  };
}
