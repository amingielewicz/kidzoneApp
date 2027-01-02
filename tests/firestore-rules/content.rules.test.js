import { afterAll, beforeAll, beforeEach, describe, it, vi } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { setLogLevel } from 'firebase/firestore';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createCounted } from './dailyCounter.js';
import { newPlace, newReview, photoUrl, TEST_TS } from './fixtures.js';

const OWNER = 'owner-user';
const OTHER = 'other-user';
const PHOTO = photoUrl('places', OWNER);
const FOREIGN_PHOTOS = [
  'https://example.com/tracker.png',
  PHOTO.replace('playground-705e7162', 'somebody-else'),
  PHOTO.replace('https://', 'http://'),
  PHOTO.replace('firebasestorage.googleapis.com', 'firebasestorage-googleapis.com'),
  `https://example.com/?${PHOTO}`,
  photoUrl('places', OTHER),
  photoUrl('avatars', OWNER),
  `${PHOTO} https://example.com/tracker.png`,
];

let testEnv;
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const db = (uid, claims = {}) =>
  testEnv.authenticatedContext(uid, { email_verified: true, ...claims }).firestore();
const seed = (path, data) =>
  testEnv.withSecurityRulesDisabled((context) => context.firestore().doc(path).set(data));

beforeAll(async () => {
  setLogLevel('silent');
  testEnv = await initializeTestEnvironment({
    projectId: 'kidzone-rules-test-content',
    firestore: { rules: readFileSync(resolve(__dirname, '../../firestore.rules'), 'utf8') },
  });
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await seed(`users/${OWNER}`, { name: 'Owner', tosAcceptedAtMillis: TEST_TS });
  await seed(`users/${OTHER}`, { name: 'Other', tosAcceptedAtMillis: TEST_TS });
});

afterAll(() => testEnv?.cleanup());

describe('new places', () => {
  const add = (overrides, claims, id = 'p1') =>
    createCounted(db(OWNER, claims), OWNER, 'places', `places/${id}`, newPlace(id, OWNER, overrides));
  const withPhotos = (urls, author = OWNER) => ({
    photoUrls: urls,
    photoHashes: Object.fromEntries(urls.map((url) => [url, 'a'.repeat(32)])),
    photoUploadedBy: Object.fromEntries(urls.map((url) => [url, author])),
  });

  it('accepts the largest place the app can send', () => assertSucceeds(add({
    name: 'Ż'.repeat(50),
    description: 'x'.repeat(500),
    address: 'x'.repeat(500),
    amenities: Array.from({ length: 50 }, (_, i) => `SOME_LONG_AMENITY_NAME_${i}`),
    ...withPhotos([1, 2, 3, 4, 5].map((n) => photoUrl('places', OWNER, `photo-${n}`))),
  })));

  it.each(['PLAYGROUND', 'PLAY_ROOM', 'CAFE', 'RESTAURANT', 'PARK', 'ATTRACTION', 'OTHER'])(
    'accepts category %s', (category) => assertSucceeds(add({ category })),
  );

  it.each([
    ['too long name', { name: 'x'.repeat(51) }],
    ['blank name', { name: '  ' }],
    ['name as a number', { name: 5 }],
    ['too long description', { description: 'x'.repeat(501) }],
    ['too long address', { address: 'x'.repeat(501) }],
    ['unknown category', { category: 'CASINO' }],
    ['latitude as text', { latitude: '52.2' }],
    ['latitude out of range', { latitude: 91 }],
    ['longitude out of range', { longitude: -181 }],
    ['too long geohash', { geohash: 'u'.repeat(13) }],
    ['amenities as text', { amenities: 'TOILET' }],
    ['too many amenities', { amenities: Array(61).fill('A') }],
    ['too long amenities', { amenities: ['x'.repeat(3001)] }],
    ['unknown field', { promoted: true }],
    ['foreign id', { id: 'p2' }],
    ['creation time as text', { createdAtMillis: 'today' }],
    ['author without a photo', { photoUploadedBy: { [PHOTO]: OWNER } }],
    ['photo of another author', withPhotos([PHOTO], OTHER)],
    ['long text instead of a hash', { ...withPhotos([PHOTO]), photoHashes: { [PHOTO]: 'x'.repeat(1001) } }],
  ])('rejects %s', (_name, overrides) => assertFails(add(overrides)));

  it.each(FOREIGN_PHOTOS)('rejects photo %s', (url) => assertFails(add(withPhotos([PHOTO, url]))));

  it('requires a confirmed e-mail and no ban', async () => {
    await assertFails(add({}, { email_verified: false }));
    await seed(`users/${OWNER}`, { tosAcceptedAtMillis: TEST_TS, bannedUntilMillis: -1 });
    await assertFails(add({}));
  });
});

describe('editing places', () => {
  // Miejsce sprzed obecnych wymagań.
  const OLD_PHOTO = 'https://example.com/old.jpg';
  const old = newPlace('p1', OWNER, {
    name: 'x'.repeat(100),
    description: 'x'.repeat(900),
    category: 'INDOOR_PLAYGROUND',
    averageRating: 4.5,
    reviewsCount: 2,
    photoUrls: [OLD_PHOTO],
    photoHashes: { [OLD_PHOTO]: 'h' },
    photoUploadedBy: { [OLD_PHOTO]: OTHER },
  });
  const save = (changes, claims) => db(OWNER, claims).doc('places/p1').set({ ...old, ...changes });
  const adding = (url, author = OWNER) => ({
    photoUrls: [OLD_PHOTO, url],
    photoHashes: { [OLD_PHOTO]: 'h', [url]: 'n' },
    photoUploadedBy: { [OLD_PHOTO]: OTHER, [url]: author },
  });

  beforeEach(() => seed('places/p1', old));

  it.each([
    ['address', { address: 'Kraków' }],
    ['photos', adding(PHOTO)],
    ['removed photos', { photoUrls: [], photoHashes: {}, photoUploadedBy: {} }],
    ['name, category and description', { name: 'Nowa nazwa', category: 'PLAY_ROOM', description: 'Opis' }],
  ])('lets the owner change only %s of an old place', (_name, changes) => assertSucceeds(save(changes)));

  it.each([
    ['too long name', { name: 'y'.repeat(51) }],
    ['too long description', { description: 'y'.repeat(501) }],
    ['category', { category: 'CASINO' }],
    ['latitude', { latitude: '1' }],
    ['longitude', { longitude: 200 }],
    ['address', { address: 7 }],
    ['geohash', { geohash: null }],
    ['amenities', { amenities: {} }],
    ['unknown field', { promoted: true }],
    ['rating', { averageRating: 5 }],
    ['creation time', { createdAtMillis: 1 }],
    ['author of an old photo', { photoUploadedBy: { [OLD_PHOTO]: OWNER } }],
  ])('rejects a wrong %s', (_name, changes) => assertFails(save(changes)));

  it.each(FOREIGN_PHOTOS)('rejects added photo %s', (url) => assertFails(save(adding(url))));

  it('rejects changes without a confirmed e-mail, but still allows account deletion', async () => {
    await assertFails(save({ address: 'Kraków' }, { email_verified: false }));
    await assertSucceeds(db(OWNER, { email_verified: false }).doc('places/p1').update({ ownerUserId: '' }));
  });

  it('accepts only own files from other users', async () => {
    const add = (url) => db(OTHER).doc('places/p1').update(adding(url, OTHER));
    await assertFails(add('https://example.com/tracker.png'));
    await assertFails(add(PHOTO));
    await assertSucceeds(add(photoUrl('places', OTHER)));
  });
});

describe('new reviews', () => {
  const REVIEW_PHOTO = photoUrl('reviews', OWNER);
  const ID = `p1_${OWNER}`;
  const add = (overrides = {}, id = ID, claims = {}) =>
    createCounted(db(OWNER, claims), OWNER, 'reviews', `reviews/${id}`, newReview('p1', OWNER, { id, ...overrides }));
  const withPhotos = (urls) => ({ photoUrls: urls, photoHashes: Object.fromEntries(urls.map((url) => [url, 'h'])) });
  const photos = (count) => Array.from({ length: count }, (_, i) => photoUrl('reviews', OWNER, `photo-${i}`));

  beforeEach(() => seed('places/p1', { ownerUserId: OTHER }));

  it('accepts one review per person and place', async () => {
    await assertSucceeds(add({ comment: 'x'.repeat(500), ...withPhotos(photos(3)) }));
    await assertFails(add({}, 'second-review'));
    await assertFails(add({}, `p2_${OWNER}`));
    await assertFails(add({}, `p1_${OTHER}`));
  });

  it('can be written again after deletion', async () => {
    await assertSucceeds(add());
    await assertSucceeds(db(OWNER).doc(`reviews/${ID}`).delete());
    await assertSucceeds(add());
  });

  it.each([
    ['someone else as the author', { authorName: 'Administrator' }],
    ['too long comment', { comment: 'x'.repeat(501) }],
    ['comment as a number', { comment: 5 }],
    ['rating out of range', { rating: 6 }],
    ['fractional rating', { rating: 4.5 }],
    ['rating as text', { rating: '5' }],
    ['unknown field', { pinned: true }],
    ['foreign id', { id: 'other' }],
    ['spam flag', { reportedAsSpam: true }],
    ['four photos', withPhotos(photos(4))],
    ['foreign photo', withPhotos(['https://example.com/tracker.png'])],
    ['file of another user', withPhotos([photoUrl('reviews', OTHER)])],
    ['photo without a hash', { photoUrls: [REVIEW_PHOTO] }],
  ])('rejects %s', (_name, overrides) => assertFails(add(overrides)));

  it('rejects own place, missing place, ban and unconfirmed e-mail', async () => {
    await assertFails(add({}, ID, { email_verified: false }));
    await seed('places/p1', { ownerUserId: OWNER });
    await assertFails(add());
    await testEnv.withSecurityRulesDisabled((context) => context.firestore().doc('places/p1').delete());
    await assertFails(add());
    await seed('places/p1', { ownerUserId: OTHER });
    await seed(`users/${OWNER}`, { name: 'Owner', tosAcceptedAtMillis: TEST_TS, bannedUntilMillis: -1 });
    await assertFails(add());
  });
});

describe('editing reviews', () => {
  // Opinia sprzed obecnych wymagań: losowy identyfikator, długi tekst, cztery obce zdjęcia.
  const urls = [1, 2, 3, 4].map((n) => `https://example.com/${n}`);
  const old = newReview('p1', OWNER, {
    id: 'legacy',
    authorName: 'Dawna nazwa',
    comment: 'x'.repeat(900),
    photoUrls: urls,
    photoHashes: Object.fromEntries(urls.map((url) => [url, 'h'])),
  });
  const save = (changes, uid = OWNER) =>
    db(uid).doc('reviews/legacy').set({ ...old, updatedAtMillis: TEST_TS, ...changes });

  beforeEach(() => seed('reviews/legacy', old));

  it('lets the author change an old review', async () => {
    await assertSucceeds(save({ rating: 1 }));
    await assertSucceeds(save({ photoUrls: urls.slice(1), photoHashes: { [urls[1]]: 'h' } }));
    const own = photoUrl('reviews', OWNER);
    await assertSucceeds(save({ comment: 'Nowa treść', photoUrls: [urls[1], own], photoHashes: { [own]: 'h' } }));
  });

  it.each([
    ['too long comment', { comment: 'y'.repeat(501) }],
    ['rating', { rating: 0 }],
    ['author name', { authorName: 'Owner' }],
    ['place', { placeId: 'p2' }],
    ['spam flag', { reportedAsSpam: true }],
    ['foreign photo', { photoUrls: ['https://example.com/new'], photoHashes: {} }],
    ['too many photos', { photoUrls: [...urls, photoUrl('reviews', OWNER)], photoHashes: {} }],
    ['name during anonymization', { userId: '', authorName: 'Dowolny tekst', updatedAtMillis: 0 }],
  ])('rejects a wrong %s', (_name, changes) => assertFails(save(changes)));

  it('rejects changes by someone else', () => assertFails(save({ rating: 1 }, OTHER)));
});

describe('change requests', () => {
  const send = (changes) => createCounted(db(OWNER), OWNER, 'changes', 'place_change_requests/c1', {
    placeId: 'p1', requesterId: OWNER, reporterId: OWNER, changes, comment: '', type: 'EDIT',
    createdAtMillis: TEST_TS, status: 'pending',
  });

  beforeEach(() => seed('places/p1', { ownerUserId: OTHER }));

  it('accepts the fields the app sends', () => assertSucceeds(
    send({ name: 'Nazwa', description: 'Opis', category: 'CAFE', amenities: ['TOILET'] }),
  ));

  it.each([
    ['another field', { ownerUserId: OWNER }],
    ['rating', { name: 'Nazwa', averageRating: 5 }],
    ['long name', { name: 'x'.repeat(51) }],
    ['long description', { description: 'x'.repeat(501) }],
    ['category', { category: 'CASINO' }],
    ['amenities', { amenities: 'TOILET' }],
  ])('rejects %s', (_name, changes) => assertFails(send(changes)));
});

describe('profiles', () => {
  const user = () => db(OWNER).doc(`users/${OWNER}`);
  const fresh = (overrides = {}) => ({
    id: OWNER, name: 'Owner', role: 'user', avatarUrl: null, placesAddedCount: 0, reviewsCount: 0,
    createdAtMillis: TEST_TS, nameLowercase: 'owner', badgeEarnedAt: {}, bannedUntilMillis: 0, banReason: '',
    tosAcceptedAtMillis: 0, ...overrides,
  });

  it('accepts the profile created by the app, also before the e-mail is confirmed', async () => {
    await testEnv.clearFirestore();
    await assertSucceeds(db(OWNER, { email_verified: false }).doc(`users/${OWNER}`).set(fresh()));
    await testEnv.clearFirestore();
    await assertSucceeds(user().set(fresh({ avatarUrl: 'https://lh3.googleusercontent.com/a/abc=s96-c' })));
  });

  it.each([
    ['name', { name: 'x'.repeat(51) }],
    ['id', { id: OTHER }],
    ['role', { role: 'admin' }],
    ['number of places', { placesAddedCount: 1 }],
    ['number of reviews', { reviewsCount: 1 }],
    ['badges', { badgeEarnedAt: { EXPLORER: 1 } }],
    ['ban reason', { banReason: 'x' }],
    ['e-mail', { email: 'a@example.com' }],
    ['unknown field', { vip: true }],
    ['avatar', { avatarUrl: 'https://example.com/a.png' }],
  ])('rejects a new profile with a wrong %s', async (_name, overrides) => {
    await testEnv.clearFirestore();
    await assertFails(user().set(fresh(overrides)));
  });

  it('accepts every change the app makes', async () => {
    const avatarUrl = photoUrl('avatars', OWNER);
    await assertSucceeds(user().set({ name: 'Nowa', nameLowercase: 'nowa', avatarUrl }, { merge: true }));
    await assertSucceeds(user().set({ name: 'Nowa', nameLowercase: 'nowa', avatarUrl: null }, { merge: true }));
    await assertSucceeds(user().update({ 'badgeEarnedAt.LEADER_GOLD': TEST_TS, 'badgeEarnedAt.PLACE_TOP1': TEST_TS }));
    await assertSucceeds(user().set({
      notificationPreferences: { newReviewOnMyPlace: true, newBadgeEarned: false, newPhotoOnMyPlace: true, rankings: false },
    }, { merge: true }));
    await assertSucceeds(user().update({ tosAcceptedAtMillis: TEST_TS + 1 }));
  });

  it('keeps old private fields and a foreign avatar until they are changed', async () => {
    const avatarUrl = 'https://example.com/old.png';
    await seed(`users/${OWNER}`, { name: 'Owner', avatarUrl, email: 'a@example.com', fcmTokens: ['t'] });
    await assertSucceeds(user().set({ name: 'Nowa', avatarUrl }, { merge: true }));
    await assertFails(user().update({ avatarUrl: 'https://example.com/new.png' }));
    await assertFails(user().update({ avatarUrl: photoUrl('avatars', OTHER) }));
    await assertFails(user().update({ email: 'b@example.com' }));
    await assertFails(user().update({ fcmTokens: ['t', 'u'] }));
    const { fcmTokens, ...withoutTokens } = (await user().get()).data();
    await assertSucceeds(user().set(withoutTokens));
  });

  it.each([
    ['name', { name: 'x'.repeat(51) }],
    ['badge for counters', { 'badgeEarnedAt.EXPLORER': TEST_TS }],
    ['preference', { 'notificationPreferences.other': true }],
    ['preference value', { notificationPreferences: { rankings: 'text' } }],
    ['unknown field', { vip: true }],
    ['ban', { bannedUntilMillis: 5 }],
  ])('rejects a wrong %s', (_name, changes) => assertFails(user().update(changes)));

  it('does not let a banned user change the name or avatar', async () => {
    await seed(`users/${OWNER}`, { name: 'Owner', tosAcceptedAtMillis: 0, bannedUntilMillis: -1 });
    await assertFails(user().update({ name: 'Nowa' }));
    await assertFails(user().update({ avatarUrl: photoUrl('avatars', OWNER) }));
    await assertSucceeds(user().update({ tosAcceptedAtMillis: TEST_TS }));
    await assertSucceeds(user().update({ 'notificationPreferences.rankings': false }));
  });
});

describe('private documents', () => {
  const profile = () => db(OWNER, { email: 'owner@example.com' }).doc(`users/${OWNER}/private/profile`);
  const messaging = () => db(OWNER).doc(`users/${OWNER}/private/messaging`);

  it('accepts the profile the app saves, next to fields written by functions', async () => {
    const data = {
      userId: OWNER, email: 'owner@example.com', firstName: 'Jan', lastName: 'Nowak',
      emailNotificationsEnabled: true, createdAtMillis: TEST_TS, updatedAtMillis: TEST_TS,
    };
    await assertSucceeds(profile().set(data));
    await seed(`users/${OWNER}/private/profile`, { ...data, welcomeEmailSentAtMillis: TEST_TS });
    await assertSucceeds(profile().set({ firstName: 'Anna', updatedAtMillis: TEST_TS + 1 }, { merge: true }));
  });

  it.each([
    ['first name', { firstName: 'x'.repeat(51) }],
    ['last name', { lastName: 5 }],
    ['function field', { welcomeEmailSentAtMillis: 0 }],
    ['deletion mark', { deletedByAdmin: true }],
    ['user', { userId: OTHER }],
    ['notification switch', { emailNotificationsEnabled: 'no' }],
  ])('rejects a wrong %s', (_name, data) => assertFails(profile().set({ userId: OWNER, ...data })));

  it('keeps only device tokens in the messaging document', async () => {
    const data = { userId: OWNER, fcmTokens: ['t'.repeat(160)], updatedAtMillis: TEST_TS };
    await assertSucceeds(messaging().set(data, { merge: true }));
    await assertSucceeds(messaging().update({ fcmTokens: [] }));
    await assertFails(messaging().update({ fcmTokens: Array(101).fill('t') }));
    await assertFails(messaging().update({ fcmTokens: ['t'.repeat(50001)] }));
    await assertFails(messaging().update({ note: 'x' }));
  });
});

describe('mail collection', () => {
  it('is closed for users', () => assertFails(db(OWNER).doc('mail/m1').set({
    to: ['a@example.com'], message: { subject: 'Temat', text: 'Treść' },
  })));
});
