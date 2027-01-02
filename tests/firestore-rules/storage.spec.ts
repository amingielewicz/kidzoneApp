/**
 * Firebase Storage Security Rules — unit tests.
 *
 * Requirements:
 *   - Firebase Emulator Suite running locally:
 *     `firebase emulators:start --only storage`
 *   - Or run through `firebase emulators:exec --only storage "npx vitest --run"`.
 */
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, it, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import {
  deleteObject,
  getBytes,
  ref,
  uploadBytes,
} from 'firebase/storage';
import { nextCounter } from './dailyCounter.js';

// Reguły Storage czytają Firestore z projektu emulatora, więc nazwa musi być ta sama.
const PROJECT_ID = process.env.GCLOUD_PROJECT ?? 'kidzone-rules-test';
const BUCKET = `${PROJECT_ID}.appspot.com`;
const OWNER_UID = 'owner-user';
const OTHER_UID = 'other-user';
const ADMIN_UID = 'admin-user';
const IMAGE_BYTES = new Uint8Array([1, 2, 3, 4]);
const LARGE_IMAGE_BYTES = new Uint8Array(10 * 1024 * 1024);

let testEnv: RulesTestEnvironment;

vi.setConfig({
  testTimeout: 30_000,
  hookTimeout: 30_000,
});

beforeAll(async () => {
  const rulesPath = resolve(__dirname, '../../storage.rules');
  const rules = readFileSync(rulesPath, 'utf-8');

  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(resolve(__dirname, '../../firestore.rules'), 'utf-8') },
    storage: {
      rules,
      host: '127.0.0.1',
      port: 9199,
    },
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearStorage();
  await testEnv.clearFirestore();
  for (const uid of [OWNER_UID, OTHER_UID]) await seedUser(uid);
});

function authedStorage(uid: string, claims?: Record<string, unknown>) {
  return testEnv.authenticatedContext(uid, { email_verified: true, ...claims }).storage(BUCKET);
}

async function seedUser(uid: string, data: Record<string, unknown> = { bannedUntilMillis: 0 }) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(`users/${uid}`).set(data);
  });
}

function unauthStorage() {
  return testEnv.unauthenticatedContext().storage(BUCKET);
}

async function seedImage(path: string, contentType = 'image/webp') {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const storage = ctx.storage(BUCKET);
    await uploadBytes(ref(storage, path), IMAGE_BYTES, { contentType });
  });
}

/** Wpisuje plik do dziennego licznika, jak aplikacja tuż przed wysłaniem. */
async function reserve(uid: string, path: string) {
  const db = testEnv.authenticatedContext(uid).firestore();
  const counter = await nextCounter(db, uid, path.startsWith('avatars/') ? 'avatars' : 'photos', path);
  await counter.ref.set(counter.data);
}

async function uploadImage(
  uid: string,
  path: string,
  bytes: Uint8Array = IMAGE_BYTES,
  contentType = 'image/webp',
) {
  await reserve(uid, path);
  const storage = authedStorage(uid);
  return uploadBytes(ref(storage, path), bytes, { contentType });
}

describe('Place photos storage rules', () => {
  const path = `places/${OWNER_UID}/place-1/photos/photo.webp`;

  it('allows public reads for place photos', async () => {
    await seedImage(path);

    await assertSucceeds(getBytes(ref(unauthStorage(), path)));
  });

  it('allows owner to create and overwrite own place photo', async () => {
    await assertSucceeds(uploadImage(OWNER_UID, path));
    await assertSucceeds(uploadImage(OWNER_UID, path, new Uint8Array([5, 6, 7])));
  });

  it('denies another user creating, overwriting, or deleting owner place photo', async () => {
    await assertFails(uploadImage(OTHER_UID, path));
    await seedImage(path);

    await assertFails(uploadImage(OTHER_UID, path));
    await assertFails(deleteObject(ref(authedStorage(OTHER_UID), path)));
  });

  it('allows owner and admin to delete place photo', async () => {
    await seedImage(path);
    await assertSucceeds(deleteObject(ref(authedStorage(OWNER_UID), path)));

    await seedImage(path);
    await assertSucceeds(deleteObject(ref(authedStorage(ADMIN_UID, { admin: true }), path)));
  });

  it('denies non-images, unapproved image types, and files at or above the 10 MB place photo limit', async () => {
    await assertFails(uploadImage(OWNER_UID, path, IMAGE_BYTES, 'text/plain'));
    await assertFails(uploadImage(OWNER_UID, path, IMAGE_BYTES, 'image/svg+xml'));
    await assertFails(uploadImage(OWNER_UID, path, IMAGE_BYTES, 'image/heic'));
    await assertFails(uploadImage(OWNER_UID, path, IMAGE_BYTES, 'image/tiff'));
    await assertFails(uploadImage(OWNER_UID, path, LARGE_IMAGE_BYTES, 'image/webp'));
  });

  it('keeps legacy place paths read-only for non-admin users', async () => {
    const legacyPath = 'places/place-legacy/photos/photo.webp';
    await seedImage(legacyPath);

    await assertSucceeds(getBytes(ref(unauthStorage(), legacyPath)));
    await assertFails(uploadImage(OWNER_UID, legacyPath));
    await assertFails(deleteObject(ref(authedStorage(OWNER_UID), legacyPath)));
    await assertSucceeds(deleteObject(ref(authedStorage(ADMIN_UID, { admin: true }), legacyPath)));
  });
});

describe('Review photos storage rules', () => {
  const path = `reviews/${OWNER_UID}/review-1/photos/photo.webp`;

  it('allows public reads for review photos', async () => {
    await seedImage(path);

    await assertSucceeds(getBytes(ref(unauthStorage(), path)));
  });

  it('allows owner to create and overwrite own review photo', async () => {
    await assertSucceeds(uploadImage(OWNER_UID, path));
    await assertSucceeds(uploadImage(OWNER_UID, path, new Uint8Array([5, 6, 7])));
  });

  it('allows only approved image formats for review photos', async () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp']) {
      await assertSucceeds(uploadImage(OWNER_UID, path, IMAGE_BYTES, type));
      await deleteObject(ref(authedStorage(OWNER_UID), path));
    }

    await assertFails(uploadImage(OWNER_UID, path, IMAGE_BYTES, 'image/svg+xml'));
  });

  it('denies another user creating, overwriting, or deleting owner review photo', async () => {
    await assertFails(uploadImage(OTHER_UID, path));
    await seedImage(path);

    await assertFails(uploadImage(OTHER_UID, path));
    await assertFails(deleteObject(ref(authedStorage(OTHER_UID), path)));
  });

  it('allows owner and admin to delete review photo', async () => {
    await seedImage(path);
    await assertSucceeds(deleteObject(ref(authedStorage(OWNER_UID), path)));

    await seedImage(path);
    await assertSucceeds(deleteObject(ref(authedStorage(ADMIN_UID, { admin: true }), path)));
  });

  it('keeps legacy review paths read-only for non-admin users', async () => {
    const legacyPath = 'reviews/review-legacy/photos/photo.webp';
    await seedImage(legacyPath);

    await assertSucceeds(getBytes(ref(unauthStorage(), legacyPath)));
    await assertFails(uploadImage(OWNER_UID, legacyPath));
    await assertFails(deleteObject(ref(authedStorage(OWNER_UID), legacyPath)));
    await assertSucceeds(deleteObject(ref(authedStorage(ADMIN_UID, { admin: true }), legacyPath)));
  });
});

describe('Avatar storage rules', () => {
  const path = `avatars/${OWNER_UID}/avatar.jpg`;

  it('allows signed-in users to read avatars', async () => {
    await seedImage(path, 'image/jpeg');

    await assertSucceeds(getBytes(ref(authedStorage(OTHER_UID), path)));
  });

  it('denies anonymous avatar reads', async () => {
    await seedImage(path, 'image/jpeg');

    await assertFails(getBytes(ref(unauthStorage(), path)));
  });

  it('allows owner to create and overwrite own avatar', async () => {
    await assertSucceeds(uploadImage(OWNER_UID, path, IMAGE_BYTES, 'image/jpeg'));
    await assertSucceeds(uploadImage(OWNER_UID, path, new Uint8Array([8, 9]), 'image/jpeg'));
  });

  it('denies another user creating, overwriting, or deleting owner avatar', async () => {
    await assertFails(uploadImage(OTHER_UID, path, IMAGE_BYTES, 'image/jpeg'));
    await seedImage(path, 'image/jpeg');

    await assertFails(uploadImage(OTHER_UID, path, IMAGE_BYTES, 'image/jpeg'));
    await assertFails(deleteObject(ref(authedStorage(OTHER_UID), path)));
  });

  it('allows owner and admin to delete avatar', async () => {
    await seedImage(path, 'image/jpeg');
    await assertSucceeds(deleteObject(ref(authedStorage(OWNER_UID), path)));

    await seedImage(path, 'image/jpeg');
    await assertSucceeds(deleteObject(ref(authedStorage(ADMIN_UID, { admin: true }), path)));
  });

  it('denies non-images, unapproved image types, and files at or above the 5 MB avatar limit', async () => {
    const oversizedAvatar = new Uint8Array(5 * 1024 * 1024);

    await assertFails(uploadImage(OWNER_UID, path, IMAGE_BYTES, 'text/plain'));
    await assertFails(uploadImage(OWNER_UID, path, IMAGE_BYTES, 'image/svg+xml'));
    await assertFails(uploadImage(OWNER_UID, path, IMAGE_BYTES, 'image/heic'));
    await assertFails(uploadImage(OWNER_UID, path, oversizedAvatar, 'image/jpeg'));
  });
});

describe('Who can upload', () => {
  const files = [
    `places/${OWNER_UID}/place-1/photos/photo.webp`,
    `reviews/${OWNER_UID}/review-1/photos/photo.webp`,
    `avatars/${OWNER_UID}/avatar.webp`,
  ];

  it.each(files)('rejects %s from a banned account until the ban ends', async (path) => {
    await seedUser(OWNER_UID, { bannedUntilMillis: -1 });
    await assertFails(uploadImage(OWNER_UID, path));
    await seedUser(OWNER_UID, { bannedUntilMillis: Date.now() + 60_000 });
    await assertFails(uploadImage(OWNER_UID, path));
    await seedUser(OWNER_UID, { bannedUntilMillis: Date.now() - 60_000 });
    await assertSucceeds(uploadImage(OWNER_UID, path));
    await seedUser(OWNER_UID, {});
    await assertSucceeds(uploadImage(OWNER_UID, path));
  });

  it.each(files)('rejects %s without a confirmed e-mail', async (path) => {
    await reserve(OWNER_UID, path);
    const upload = (claims: Record<string, unknown>) =>
      uploadBytes(ref(authedStorage(OWNER_UID, claims), path), IMAGE_BYTES, { contentType: 'image/webp' });
    await assertFails(upload({ email_verified: false }));
    await assertSucceeds(upload({ email_verified: true }));
  });
});

describe('Daily upload limits', () => {
  const path = (name: string) => `places/${OWNER_UID}/place-1/photos/${name}.webp`;
  const upload = (file: string, claims?: Record<string, unknown>) =>
    uploadBytes(ref(authedStorage(OWNER_UID, claims), file), IMAGE_BYTES, { contentType: 'image/webp' });

  async function seedCounter(kind: string, count: number, lastPath: string, lastAt = new Date()) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc(`daily_limits/${OWNER_UID}_${kind}`).set({ kind, count, windowStartAt: lastAt, lastAt, lastPath });
    });
  }

  it('accepts only the file counted a moment ago', async () => {
    await assertFails(upload(path('photo-1')));
    await reserve(OWNER_UID, path('photo-1'));
    await assertFails(upload(path('photo-2')));
    await assertSucceeds(upload(path('photo-1')));

    await seedCounter('photos', 1, path('photo-3'), new Date(Date.now() - 6 * 60 * 1000));
    await assertFails(upload(path('photo-3')));
  });

  it('stops at 60 photos and 10 avatars a day', async () => {
    await seedCounter('photos', 59, path('photo-59'));
    await assertSucceeds(uploadImage(OWNER_UID, path('photo-60')));
    await assertFails(uploadImage(OWNER_UID, path('photo-61')));

    await seedCounter('avatars', 10, `avatars/${OWNER_UID}/old-avatar.jpg`);
    await assertFails(uploadImage(OWNER_UID, `avatars/${OWNER_UID}/avatar.jpg`));
  });

  it('does not apply to administrators', async () => {
    await assertSucceeds(upload(path('photo-1'), { admin: true }));
  });
});
