import { describe, expect, it, vi } from 'vitest';
import amenitySource from '../../../app/src/main/java/com/kidzone/domain/model/Amenity.kt?raw';
import { AMENITY_LABELS, normalizeAmenities } from './amenities';
import { parseLatitude, parseLongitude } from './coordinates';
import { deleteAndVerify } from './deletion';
import { ATTACHMENTS_MAX_BYTES, attachmentsError, replyUrl } from './messages';
import { buildPlaceUpdates, isAllowedChange } from './placeChanges';
import { isRecentlyActive } from './format';
import { addPhotoFields, md5Base64ToHex } from './placePhotos';

describe('amenities', () => {
  it('has exactly the keys of the Android enum', () => {
    const enumBody = amenitySource.split('enum class Amenity(')[1]?.split('companion object')[0];
    const keys = [...(enumBody ?? '').matchAll(/^ {4}([A-Z][A-Z_]+)\(/gm)].map((match) => match[1]);
    expect(keys.length).toBeGreaterThan(30);
    expect(Object.keys(AMENITY_LABELS).sort()).toEqual(keys.sort());
  });

  it('replaces keys saved by older panel versions', () => {
    expect(normalizeAmenities(['FENCING', 'FENCED', 'WIFI'])).toEqual(['FENCED', 'WIFI']);
  });
});

describe('coordinates', () => {
  it('accepts a dot and a comma', () => {
    expect(parseLatitude('52,2297')).toBe(52.2297);
    expect(parseLongitude(' -21.0122 ')).toBe(-21.0122);
    expect(parseLatitude('0')).toBe(0);
  });

  it('rejects text, partial numbers and values out of range', () => {
    for (const text of ['', 'abc', '52.2N', '52,22,97', '91']) {
      expect(parseLatitude(text)).toBeNull();
    }
    expect(parseLongitude('181')).toBeNull();
  });
});

describe('buildPlaceUpdates', () => {
  it('skips fields that a proposal must not change', () => {
    expect(
      buildPlaceUpdates({ name: 'Park', ownerUserId: 'x', averageRating: 5, constructor: 1 }),
    ).toEqual({ name: 'Park' });
    expect(isAllowedChange('ownerUserId')).toBe(false);
  });

  it('recalculates the geohash for a new location', () => {
    expect(buildPlaceUpdates({ latitude: 52.2297, longitude: 21.0122 })).toEqual({
      latitude: 52.2297,
      longitude: 21.0122,
      geohash: 'u3qcnhh',
    });
  });

  it('rejects invalid values and empty proposals', () => {
    for (const changes of [
      {},
      { ownerUserId: 'x' },
      { name: ' ' },
      { category: 'CASTLE' },
      { amenities: 'WIFI' },
      { latitude: 52 },
      { latitude: 95, longitude: 21 },
    ]) {
      expect(() => buildPlaceUpdates(changes)).toThrow();
    }
  });
});

describe('place photos', () => {
  it('converts the Storage hash to the format used by the app', () => {
    expect(md5Base64ToHex('1B2M2Y8AsgTpgAmY7PhCfg==')).toBe('d41d8cd98f00b204e9800998ecf8427e');
  });

  it('adds the hash and keeps earlier entries', () => {
    const place = { photoUrls: ['a'], photoHashes: { a: '1' }, photoUploadedBy: { a: 'user' } };
    expect(addPhotoFields(place, 'b', '2')).toEqual({
      photoUrls: ['a', 'b'],
      photoHashes: { a: '1', b: '2' },
      photoUploadedBy: { a: 'user', b: 'admin' },
    });
  });

  it('handles old places and rejects a sixth photo', () => {
    expect(addPhotoFields({ photoHashes: ['old'] }, 'a', '1').photoHashes).toEqual({ a: '1' });
    expect(() => addPhotoFields({ photoUrls: ['1', '2', '3', '4', '5'] }, 'a', '1')).toThrow();
  });
});

describe('deleteAndVerify', () => {
  const failing = () => Promise.reject(new Error('500'));

  it('throws when the content is still there', async () => {
    await expect(deleteAndVerify(failing, async () => false)).rejects.toThrow('500');
  });

  it('succeeds when the content is gone despite the error', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(deleteAndVerify(failing, async () => true)).resolves.toBeUndefined();
    warn.mockRestore();
  });
});

describe('replyUrl', () => {
  const message = {
    id: 'm',
    reporterId: 'u',
    reporterEmail: 'ola@example.com',
    subject: 'Błąd & pytanie',
    message: 'Treść',
    status: 'new',
    createdAtMillis: 1,
  } as const;

  it('encodes the subject and the address', () => {
    expect(replyUrl(message)).toBe(
      'mailto:ola@example.com?subject=Re%3A%20B%C5%82%C4%85d%20%26%20pytanie',
    );
    expect(replyUrl({ ...message, reporterEmail: 'a@b.pl?bcc=c@d.pl' })).not.toContain('?bcc=');
  });

  it('is empty without an address', () => {
    expect(replyUrl({ ...message, reporterEmail: '' })).toBe('');
  });
});

describe('attachmentsError', () => {
  const file = (name: string, size = 1) => ({ name, size });

  it('accepts photos and documents', () => {
    expect(attachmentsError([])).toBe('');
    expect(attachmentsError([file('Zrzut.PNG'), file('umowa.pdf')])).toBe('');
  });

  it('explains what is wrong', () => {
    expect(attachmentsError([file('a.exe')])).toContain('a.exe');
    expect(attachmentsError([file('a.png', 0)])).toContain('pusty');
    expect(attachmentsError(Array(6).fill(file('a.png')))).toContain('5 plików');
    const half = ATTACHMENTS_MAX_BYTES / 2;
    expect(attachmentsError([file('a.png', half), file('b.png', half)])).toBe('');
    expect(attachmentsError([file('a.png', half), file('b.png', half + 1)])).toContain('10 MB');
  });
});

describe('isRecentlyActive', () => {
  it('marks only activity from the last hour', () => {
    const now = 10_000_000;
    expect(isRecentlyActive(now - 59 * 60_000, now)).toBe(true);
    expect(isRecentlyActive(now - 60 * 60_000, now)).toBe(false);
    expect(isRecentlyActive(undefined, now)).toBe(false);
  });
});
