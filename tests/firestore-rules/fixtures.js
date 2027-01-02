export const TEST_TS = 1700000000000;

const BUCKET_URL = 'https://firebasestorage.googleapis.com/v0/b/playground-705e7162.firebasestorage.app/o/';

/** Adres zdjęcia taki, jaki zwraca Firebase Storage po wysłaniu pliku do folderu użytkownika. */
export function photoUrl(folder, uid, name = 'photo-1') {
  return `${BUCKET_URL}${encodeURIComponent(`${folder}/${uid}/target/photos/${name}.webp`)}?alt=media&token=${name}`;
}

/** Komplet pól nowego miejsca, jaki zapisuje aplikacja (`PlaceDto`). */
export function newPlace(id, uid, overrides = {}) {
  return {
    id,
    ownerUserId: uid,
    name: 'Plac zabaw',
    description: 'Opis',
    category: 'PLAYGROUND',
    latitude: 52.2,
    longitude: 21,
    address: 'Warszawa',
    geohash: 'u3qcn',
    averageRating: 0,
    reviewsCount: 0,
    amenities: ['TOILET', 'PARKING'],
    photoUrls: [],
    photoUploadedBy: {},
    photoHashes: {},
    createdAtMillis: TEST_TS,
    ...overrides,
  };
}

/** Komplet pól nowej opinii, jaki zapisuje aplikacja (`ReviewDto`). */
export function newReview(placeId, uid, overrides = {}) {
  return {
    id: `${placeId}_${uid}`,
    placeId,
    userId: uid,
    authorName: 'Owner',
    rating: 5,
    comment: 'Polecam',
    photoUrls: [],
    photoHashes: {},
    createdAtMillis: TEST_TS,
    updatedAtMillis: 0,
    reportedAsSpam: false,
    ...overrides,
  };
}
