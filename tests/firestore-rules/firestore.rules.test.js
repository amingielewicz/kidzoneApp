import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import { setLogLevel } from 'firebase/firestore';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createCounted, nextCounter } from './dailyCounter.js';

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

describe('admin roles', () => {
  const ROLE = { role: 'admin', updatedAtMillis: TEST_TS };

  it('hides who is an admin from regular users', async () => {
    await seed(`user_roles/${ADMIN_UID}`, ROLE);
    const db = authedDb(OWNER_UID);
    await assertFails(db.doc(`user_roles/${ADMIN_UID}`).get());
    await assertFails(db.collection('user_roles').get());
    await assertFails(publicDb().doc(`user_roles/${ADMIN_UID}`).get());
    await assertSucceeds(authedDb(ADMIN_UID, { admin: true }).collection('user_roles').get());
  });

  it('lets only an admin change roles, and never their own', async () => {
    await assertFails(authedDb(OWNER_UID).doc(`user_roles/${OWNER_UID}`).set(ROLE));
    await assertFails(authedDb(OWNER_UID).doc(`user_roles/${OTHER_UID}`).set(ROLE));

    const db = authedDb(ADMIN_UID, { admin: true });
    await assertSucceeds(db.doc(`user_roles/${OTHER_UID}`).set(ROLE));
    await assertFails(db.doc(`user_roles/${OTHER_UID}`).set({ ...ROLE, email: 'a@example.com' }));
    await assertFails(db.doc(`user_roles/${OTHER_UID}`).set({ role: 'owner' }));
    await assertSucceeds(db.doc(`user_roles/${OTHER_UID}`).delete());
    await seed(`user_roles/${ADMIN_UID}`, ROLE);
    await assertFails(db.doc(`user_roles/${ADMIN_UID}`).delete());
  });

  it('gives no access for a role in the public profile', async () => {
    await seed(`users/${OTHER_UID}`, { role: 'admin' });
    await seed(`users/${OWNER_UID}`, { role: 'user' });
    await assertFails(authedDb(OTHER_UID).doc(`users/${OWNER_UID}`).update({ name: 'X' }));
    await assertFails(authedDb(OTHER_UID).collection('user_roles').get());
  });

  it('keeps the admin role out of public profiles, but allows clearing and other edits', async () => {
    await seed(`users/${OTHER_UID}`, { name: 'Old', role: 'user' });
    const user = authedDb(ADMIN_UID, { admin: true }).doc(`users/${OTHER_UID}`);
    await assertFails(user.update({ role: 'admin' }));
    await seed(`users/${OTHER_UID}`, { name: 'Old', role: 'admin' });
    await assertSucceeds(user.update({ name: 'New' }));
    await assertSucceeds(user.update({ role: 'user' }));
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
      createCounted(db, OWNER_UID, 'places', 'places/place-1', {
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

describe('place reports and change requests rules', () => {
  beforeEach(async () => {
    await seed(`users/${OWNER_UID}`, { role: 'user', tosAcceptedAtMillis: TEST_TS });
    await seed('places/place-1', { ownerUserId: OTHER_UID });
  });

  function report(reason) {
    return {
      placeId: 'place-1',
      reporterId: OWNER_UID,
      reason,
      comment: '',
      status: 'pending',
      createdAtMillis: TEST_TS,
    };
  }

  function changeRequest(type, changes) {
    return {
      placeId: 'place-1',
      requesterId: OWNER_UID,
      reporterId: OWNER_UID,
      changes,
      comment: '',
      type,
      createdAtMillis: TEST_TS,
      status: 'pending',
    };
  }

  // Reasons offered by PlaceDetailsScreen in the Android app.
  it.each(['NOT_EXISTS', 'INAPPROPRIATE', 'DUPLICATE', 'FALSE_DATA', 'OTHER'])(
    'accepts place report reason %s sent by the app',
    async (reason) => {
      const db = authedDb(OWNER_UID);
      await assertSucceeds(createCounted(db, OWNER_UID, 'reports', 'place_reports/r1', report(reason)));
    }
  );

  it('rejects unknown place report reason', async () => {
    const db = authedDb(OWNER_UID);
    await assertFails(db.doc('place_reports/r1').set(report('HACK')));
  });

  it('accepts EDIT and LOCATION change requests', async () => {
    const db = authedDb(OWNER_UID);
    await assertSucceeds(
      createCounted(db, OWNER_UID, 'changes', 'place_change_requests/c1', changeRequest('EDIT', { name: 'New' }))
    );
    await assertSucceeds(
      createCounted(db, OWNER_UID, 'changes', 'place_change_requests/c2', changeRequest('LOCATION', { latitude: 52.2, longitude: 21, address: 'Warszawa' }))
    );
    await assertSucceeds(
      createCounted(db, OWNER_UID, 'changes', 'place_change_requests/c3', changeRequest('LOCATION', { latitude: 52.2, longitude: 21 }))
    );
  });

  it.each([
    ['missing longitude', { latitude: 52.2 }],
    ['latitude out of range', { latitude: 91, longitude: 21 }],
    ['non-numeric latitude', { latitude: '52', longitude: 21 }],
    ['extra field', { latitude: 52.2, longitude: 21, ownerUserId: OWNER_UID }],
  ])('rejects LOCATION change request with %s', async (_name, changes) => {
    const db = authedDb(OWNER_UID);
    await assertFails(
      db.doc('place_change_requests/c1').set(changeRequest('LOCATION', changes))
    );
  });

  it('rejects unknown change request type', async () => {
    const db = authedDb(OWNER_UID);
    await assertFails(
      db.doc('place_change_requests/c1').set(changeRequest('DELETE', { name: 'x' }))
    );
  });
});

describe('user reports rules', () => {
  const report = (overrides = {}) => ({
    reportedUserId: OTHER_UID,
    reporterId: OWNER_UID,
    reason: 'SPAM',
    comment: '',
    status: 'pending',
    createdAtMillis: TEST_TS,
    ...overrides,
  });

  beforeEach(async () => {
    await seed(`users/${OWNER_UID}`, { name: 'Owner', tosAcceptedAtMillis: TEST_TS });
    await seed(`users/${OTHER_UID}`, { name: 'Other', tosAcceptedAtMillis: TEST_TS });
  });

  it('allows a signed-in user to report another user', async () => {
    const db = authedDb(OWNER_UID);
    for (const reason of ['HARASSMENT', 'SPAM', 'IMPERSONATION', 'INAPPROPRIATE_PROFILE', 'OTHER']) {
      await assertSucceeds(createCounted(db, OWNER_UID, 'reports', `user_reports/${reason}`, report({ reason })));
    }
  });

  it('rejects invalid reports', async () => {
    const db = authedDb(OWNER_UID);
    await assertFails(db.doc('user_reports/r1').set(report({ reportedUserId: OWNER_UID })));
    await assertFails(db.doc('user_reports/r1').set(report({ reportedUserId: 'missing-user' })));
    await assertFails(db.doc('user_reports/r1').set(report({ reporterId: OTHER_UID })));
    await assertFails(db.doc('user_reports/r1').set(report({ reason: 'HACK' })));
    await assertFails(db.doc('user_reports/r1').set(report({ status: 'resolved' })));
    await assertFails(db.doc('user_reports/r1').set(report({ comment: 'x'.repeat(501) })));
    await assertFails(publicDb().doc('user_reports/r1').set(report()));
  });

  it('rejects reports from a banned user', async () => {
    await seed(`users/${OWNER_UID}`, { tosAcceptedAtMillis: TEST_TS, bannedUntilMillis: -1 });
    await assertFails(authedDb(OWNER_UID).doc('user_reports/r1').set(report()));
  });

  it('shows a report only to its author and the admin', async () => {
    await seed('user_reports/r1', report());
    await assertSucceeds(authedDb(OWNER_UID).doc('user_reports/r1').get());
    await assertSucceeds(authedDb(ADMIN_UID, { admin: true }).doc('user_reports/r1').get());
    await assertFails(authedDb(OTHER_UID).doc('user_reports/r1').get());
    await assertFails(authedDb(OWNER_UID).doc('user_reports/r1').update({ status: 'dismissed' }));
    await assertSucceeds(
      authedDb(ADMIN_UID, { admin: true }).doc('user_reports/r1').update({ status: 'resolved' })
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
      createCounted(db, OWNER_UID, 'reviews', 'reviews/review-1', {
        userId: OWNER_UID,
        placeId: 'place-1',
        rating: 5,
        photoUrls: [],
        photoHashes: {},
      })
    );
  });
});

describe('private profile email', () => {
  const path = `users/${OWNER_UID}/private/profile`;
  const ownerDb = () => authedDb(OWNER_UID, { email: 'owner@example.com' });

  it('accepts the account address, also typed with capital letters', async () => {
    await assertSucceeds(ownerDb().doc(path).set({ userId: OWNER_UID, email: 'Owner@Example.com' }));
    await assertSucceeds(ownerDb().doc(path).set({ email: 'owner@example.com' }, { merge: true }));
  });

  it('rejects an address of someone else', async () => {
    await assertFails(ownerDb().doc(path).set({ userId: OWNER_UID, email: 'victim@example.com' }));
    await seed(path, { userId: OWNER_UID, email: 'owner@example.com' });
    await assertFails(ownerDb().doc(path).update({ email: 'victim@example.com' }));
    await assertFails(ownerDb().doc(path).update({ email: 5 }));
    await assertFails(authedDb(OWNER_UID).doc(path).update({ email: 'victim@example.com' }));
  });

  it('takes the new address after the account address changed', async () => {
    await seed(path, { userId: OWNER_UID, email: 'old@example.com' });
    await assertSucceeds(ownerDb().doc(path).set({ email: 'owner@example.com' }, { merge: true }));
  });

  it('lets the owner save other fields without an address or before it is synchronized', async () => {
    const prefs = { userId: OWNER_UID, emailNotificationsEnabled: false };
    await assertSucceeds(ownerDb().doc(path).set(prefs, { merge: true }));
    await seed(path, { userId: OWNER_UID, email: 'old@example.com' });
    await assertSucceeds(ownerDb().doc(path).set(prefs, { merge: true }));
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

describe('photos on legacy places', () => {
  const A = 'https://example.com/a';
  const B = 'https://example.com/b';
  // Zdjęcie sprzed wprowadzenia hashy: `photoHashes` jest puste.
  const legacy = {
    ownerUserId: OWNER_UID,
    name: 'Park',
    averageRating: 4,
    reviewsCount: 1,
    photoUrls: [A],
    photoHashes: {},
  };

  beforeEach(async () => {
    await seed(`users/${OWNER_UID}`, { role: 'user' });
    await seed(`users/${OTHER_UID}`, { role: 'user' });
    await seed('places/p1', legacy);
  });

  it('lets the owner and other users add a photo with a hash', async () => {
    const added = { photoUrls: [A, B], photoHashes: { [B]: 'hash' }, photoUploadedBy: { [B]: OTHER_UID } };
    await assertSucceeds(authedDb(OTHER_UID).doc('places/p1').update(added));
    await seed('places/p1', legacy);
    await assertSucceeds(authedDb(OWNER_UID).doc('places/p1').update(added));
  });

  it('requires a hash also when an admin adds a photo', async () => {
    const place = authedDb('panel-admin', { admin: true }).doc('places/p1');
    const photo = { photoUrls: [A, B], photoUploadedBy: { [B]: 'admin' } };
    await assertFails(place.update(photo));
    await assertSucceeds(place.update({ ...photo, photoHashes: { [B]: 'hash' } }));
  });

  it('lets the owner edit the name and remove the old photo', async () => {
    const db = authedDb(OWNER_UID);
    await assertSucceeds(db.doc('places/p1').update({ name: 'Nowy park' }));
    await assertSucceeds(db.doc('places/p1').update({ photoUrls: [] }));
  });

  it('still rejects new photos without a hash and more than five photos', async () => {
    const db = authedDb(OWNER_UID);
    await assertFails(db.doc('places/p1').update({ photoUrls: [A, B] }));
    await assertFails(db.doc('places/p1').update({ photoHashes: { 'https://example.com/x': 'h' } }));
    const more = [1, 2, 3, 4, 5].map((n) => `https://example.com/${n}`);
    await assertFails(
      db.doc('places/p1').update({
        photoUrls: [A, ...more],
        photoHashes: Object.fromEntries(more.map((url) => [url, 'h'])),
      })
    );
  });

  it('lets another user add the first and the next photo', async () => {
    const db = authedDb(OTHER_UID);
    const { photoUrls, photoHashes, ...withoutPhotos } = legacy;
    await seed('places/p1', withoutPhotos);
    await assertSucceeds(
      db.doc('places/p1').update({
        photoUrls: [A], photoHashes: { [A]: 'a' }, photoUploadedBy: { [A]: OTHER_UID },
      })
    );
    await assertSucceeds(
      db.doc('places/p1').update({
        photoUrls: [A, B],
        photoHashes: { [A]: 'a', [B]: 'b' },
        photoUploadedBy: { [A]: OTHER_UID, [B]: OTHER_UID },
      })
    );
    await assertFails(db.doc('places/p1').update({ name: 'Cudza zmiana' }));
  });

  it('lets another user remove only their own photo', async () => {
    const mine = {
      ...legacy,
      photoUrls: [A, B],
      photoHashes: { [B]: 'b' },
      photoUploadedBy: { [A]: OWNER_UID, [B]: OTHER_UID },
    };
    await seed('places/p1', mine);
    const db = authedDb(OTHER_UID);
    const ownRemoved = { photoUrls: [A], photoHashes: {}, photoUploadedBy: { [A]: OWNER_UID } };

    await assertFails(
      db.doc('places/p1').update({
        photoUrls: [B], photoHashes: { [B]: 'b' }, photoUploadedBy: { [B]: OTHER_UID },
      })
    );
    await assertFails(
      db.doc('places/p1').update({ photoUrls: [], photoHashes: {}, photoUploadedBy: {} })
    );
    await assertFails(db.doc('places/p1').update({ ...ownRemoved, name: 'Cudza zmiana' }));
    await assertFails(db.doc('places/p1').update({ ...ownRemoved, photoUploadedBy: { [A]: OTHER_UID } }));
    await assertSucceeds(db.doc('places/p1').update(ownRemoved));
  });

  it('does not let another user take over authorship', async () => {
    await seed('places/p1', { ...legacy, photoUploadedBy: { [A]: OWNER_UID } });
    const db = authedDb(OTHER_UID);
    await assertFails(db.doc('places/p1').update({ photoUploadedBy: { [A]: OTHER_UID } }));
    await assertFails(
      db.doc('places/p1').update({
        photoUrls: [A, B],
        photoHashes: { [B]: 'b' },
        photoUploadedBy: { [A]: OTHER_UID, [B]: OTHER_UID },
      })
    );
    await assertFails(
      db.doc('places/p1').update({
        photoUrls: [A, B],
        photoHashes: { [B]: 'b' },
        photoUploadedBy: { [A]: OWNER_UID, [B]: 'ktos-inny' },
      })
    );
  });

  it('does not let another user remove a photo', async () => {
    await assertFails(authedDb(OTHER_UID).doc('places/p1').update({ photoUrls: [] }));
  });
});

describe('daily limits', () => {
  const place = {
    name: 'Park',
    ownerUserId: OWNER_UID,
    averageRating: 0,
    reviewsCount: 0,
    photoUrls: [],
    photoHashes: {},
  };
  const counterPath = `daily_limits/${OWNER_UID}_places`;
  const hoursAgo = (hours) => new Date(Date.now() - hours * 60 * 60 * 1000);
  const usedUp = (windowStartAt) => ({ kind: 'places', count: 10, windowStartAt, lastAt: windowStartAt, lastPath: 'places/old' });

  beforeEach(async () => {
    await seed(`users/${OWNER_UID}`, { role: 'user', tosAcceptedAtMillis: TEST_TS });
  });

  it('stops the eleventh place of the day', async () => {
    const db = authedDb(OWNER_UID);
    for (let i = 1; i <= 10; i++) await assertSucceeds(createCounted(db, OWNER_UID, 'places', `places/p${i}`, place));
    await assertFails(createCounted(db, OWNER_UID, 'places', 'places/p11', place));
    await assertSucceeds(createCounted(db, OWNER_UID, 'reports', 'place_reports/r1', {
      placeId: 'p1', reporterId: OWNER_UID, reason: 'OTHER', comment: '', status: 'pending', createdAtMillis: TEST_TS,
    }));
  });

  it('starts again after 24 hours, not earlier', async () => {
    const db = authedDb(OWNER_UID);
    const fresh = async () => {
      const { ref, data } = await nextCounter(authedDb(OTHER_UID), OTHER_UID, 'places', 'places/new');
      const batch = db.batch();
      batch.set(db.doc(counterPath), data);
      batch.set(db.doc('places/new'), place);
      expect(ref.id).toBe(`${OTHER_UID}_places`);
      return batch.commit();
    };
    await seed(counterPath, usedUp(hoursAgo(23)));
    await assertFails(fresh());
    await seed(counterPath, usedUp(hoursAgo(25)));
    await assertSucceeds(fresh());
  });

  it('does not accept a new document without its own count', async () => {
    const db = authedDb(OWNER_UID);
    await assertFails(db.doc('places/p1').set(place));

    await assertSucceeds(createCounted(db, OWNER_UID, 'places', 'places/p1', place));
    await assertSucceeds(db.doc('places/p1').delete());
    await assertFails(db.doc('places/p1').set(place));

    const { ref, data } = await nextCounter(db, OWNER_UID, 'places', 'places/p2');
    const batch = db.batch();
    batch.set(ref, data);
    batch.set(db.doc('places/p2'), place);
    batch.set(db.doc('places/p3'), place);
    await assertFails(batch.commit());
  });

  it('does not let anyone reset or read a foreign counter', async () => {
    await seed(counterPath, usedUp(hoursAgo(1)));
    const own = authedDb(OWNER_UID).doc(counterPath);
    await assertSucceeds(own.get());
    await assertFails(own.delete());
    await assertFails(own.update({ count: 0 }));
    await assertFails(own.set((await nextCounter(authedDb(OTHER_UID), OTHER_UID, 'places', 'places/x')).data));
    await assertFails(authedDb(OTHER_UID).doc(counterPath).get());
    await assertFails(publicDb().doc(counterPath).get());
    await assertFails(createCounted(authedDb(OWNER_UID), OWNER_UID, 'unknown', 'places/x', place));
  });

  it('does not apply to administrators', async () => {
    await seed(`users/${ADMIN_UID}`, { tosAcceptedAtMillis: TEST_TS });
    const db = authedDb(ADMIN_UID, { admin: true });
    for (let i = 1; i <= 11; i++) await assertSucceeds(db.doc(`places/a${i}`).set({ ...place, ownerUserId: ADMIN_UID }));
  });

  it('accepts contact messages only from the function', async () => {
    await assertFails(authedDb(OWNER_UID).doc('contact_messages/m1').set({
      reporterId: OWNER_UID, subject: 'Temat', message: 'Wiadomość testowa', status: 'new',
      emailStatus: 'pending', emailRequested: true, createdAtMillis: TEST_TS,
    }));
  });
});
