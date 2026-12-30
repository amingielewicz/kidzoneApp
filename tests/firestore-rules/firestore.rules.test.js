import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import { setLogLevel } from 'firebase/firestore';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

let testEnv;

const PROJECT_ID = 'kidzone-rules-test-js';
const OWNER_UID = 'owner-user';
const OTHER_UID = 'other-user';
const ADMIN_UID = 'admin-user';

// Constant timestamp for stable tests
const TEST_TS = 1700000000000;

vi.setConfig({
  testTimeout: 30_000,
  hookTimeout: 30_000,
});

function authedDb(uid, claims = {}) {
  return testEnv.authenticatedContext(uid, claims).firestore();
}

function publicDb() {
  return testEnv.unauthenticatedContext().firestore();
}

async function seed(path, data) {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await context.firestore().doc(path).set(data);
  });
}

beforeAll(async () => {
  const rulesPath = resolve(__dirname, '../../firestore.rules');
  setLogLevel('silent');

  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(rulesPath, 'utf8'),
    },
  });
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

afterAll(async () => {
  await testEnv?.cleanup();
});

describe('users rules', () => {
  it('allows owner to create own user document without TOS initially', async () => {
    const db = authedDb(OWNER_UID);

    await assertSucceeds(
      db.doc(`users/${OWNER_UID}`).set({
        name: 'Owner',
        role: 'user',
        placesAddedCount: 0,
        reviewsCount: 0,
      })
    );
  });

  it('allows owner to update ONLY tosAcceptedAtMillis to accept TOS', async () => {
    await seed(`users/${OWNER_UID}`, {
      name: 'Owner',
      role: 'user',
      placesAddedCount: 0,
      reviewsCount: 0,
    });

    const db = authedDb(OWNER_UID);
    await assertSucceeds(
      db.doc(`users/${OWNER_UID}`).update({ tosAcceptedAtMillis: TEST_TS })
    );
  });

  it('rejects owner updating other protected fields during TOS acceptance', async () => {
    await seed(`users/${OWNER_UID}`, {
      name: 'Owner',
      role: 'user',
      placesAddedCount: 0,
      reviewsCount: 0,
    });

    const db = authedDb(OWNER_UID);
    await assertFails(
      db.doc(`users/${OWNER_UID}`).update({
        tosAcceptedAtMillis: TEST_TS,
        role: 'admin'
      })
    );
  });
});

describe('places rules', () => {
  it('allows creating owned place ONLY IF TOS is accepted', async () => {
    // 1. Without TOS -> Fail
    const db = authedDb(OWNER_UID);
    await assertFails(
      db.doc('places/place-1').set({
        name: 'Playground',
        ownerUserId: OWNER_UID,
        averageRating: 0,
        reviewsCount: 0,
        photoUrls: [],
        photoHashes: {},
      })
    );

    // 2. With TOS -> Succeed
    await seed(`users/${OWNER_UID}`, {
      tosAcceptedAtMillis: TEST_TS,
      role: 'user'
    });

    await assertSucceeds(
      db.doc('places/place-1').set({
        name: 'Playground',
        ownerUserId: OWNER_UID,
        averageRating: 0,
        reviewsCount: 0,
        photoUrls: [],
        photoHashes: {},
      })
    );
  });
});

describe('reviews rules', () => {
  it('allows creating review ONLY IF TOS is accepted', async () => {
    await seed('places/place-1', { ownerUserId: OTHER_UID });
    const db = authedDb(OWNER_UID);

    // 1. Without TOS -> Fail
    await assertFails(
      db.doc('reviews/review-1').set({
        userId: OWNER_UID,
        placeId: 'place-1',
        rating: 5,
        photoUrls: [],
        photoHashes: {},
      })
    );

    // 2. With TOS -> Succeed
    await seed(`users/${OWNER_UID}`, {
      tosAcceptedAtMillis: TEST_TS
    });

    await assertSucceeds(
      db.doc('reviews/review-1').set({
        userId: OWNER_UID,
        placeId: 'place-1',
        rating: 5,
        photoUrls: [],
        photoHashes: {},
      })
    );
  });
});

describe('account deletion rules', () => {
  const place = {
    ownerUserId: OWNER_UID,
    averageRating: 4,
    reviewsCount: 1,
    photoUrls: ['https://example.com/a'],
  };

  it('lets the owner anonymize content and delete the account', async () => {
    await seed(`users/${OWNER_UID}`, { role: 'user' });
    await seed(`users/${OWNER_UID}/private/profile`, { userId: OWNER_UID });
    await seed(`users/${OWNER_UID}/private/messaging`, { userId: OWNER_UID });
    // Legacy place: a photo without a hash.
    await seed('places/p1', place);
    await seed('reviews/r1', { userId: OWNER_UID, placeId: 'p2', rating: 5, authorName: 'A' });
    const db = authedDb(OWNER_UID);

    await assertSucceeds(
      db.doc('reviews/r1').update({ authorName: 'Inactive user', userId: '' })
    );
    await assertSucceeds(db.doc('places/p1').update({ ownerUserId: '' }));
    await assertSucceeds(db.doc(`users/${OWNER_UID}/private/profile`).delete());
    await assertSucceeds(db.doc(`users/${OWNER_UID}/private/messaging`).delete());
    await assertSucceeds(db.doc(`users/${OWNER_UID}`).delete());
  });

  it('does not let a banned user reset the ban by deleting the account document', async () => {
    await seed(`users/${OWNER_UID}`, { role: 'user', bannedUntilMillis: -1 });
    await assertFails(authedDb(OWNER_UID).doc(`users/${OWNER_UID}`).delete());
  });

  it('rejects anonymizing with other changes or by someone else', async () => {
    await seed(`users/${OWNER_UID}`, { role: 'user' });
    await seed(`users/${OTHER_UID}`, { role: 'user' });
    await seed('places/p1', place);

    await assertFails(
      authedDb(OWNER_UID).doc('places/p1').update({ ownerUserId: '', averageRating: 5 })
    );
    await assertFails(
      authedDb(OWNER_UID).doc('places/p1').update({ ownerUserId: OTHER_UID })
    );
    await assertFails(authedDb(OTHER_UID).doc('places/p1').update({ ownerUserId: '' }));
    await assertFails(authedDb(OTHER_UID).doc(`users/${OWNER_UID}`).delete());
  });
});
