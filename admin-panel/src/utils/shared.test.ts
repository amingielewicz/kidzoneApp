import { describe, expect, it, vi } from 'vitest';
import { authErrorMessage } from './authErrors';
import { isBanned } from './bans';
import { cached, clearCaches } from './cached';
import { formatFieldValue } from './changeLabels';
import { compareValues } from './format';

describe('cached', () => {
  it('fetches each ID once until it is forgotten or caches are cleared', async () => {
    const fetcher = vi.fn(async (id: string) => id.toUpperCase());
    const lookup = cached(fetcher);
    expect(await Promise.all([lookup.get('a'), lookup.get('a')])).toEqual(['A', 'A']);
    expect(fetcher).toHaveBeenCalledTimes(1);
    lookup.forget('a');
    await lookup.get('a');
    expect(fetcher).toHaveBeenCalledTimes(2);
    clearCaches();
    await lookup.get('a');
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('retries after a failure', async () => {
    const fetcher = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('ok');
    const lookup = cached<string>(fetcher);
    await expect(lookup.get('a')).rejects.toThrow('offline');
    await expect(lookup.get('a')).resolves.toBe('ok');
  });
});

describe('compareValues', () => {
  it('sorts Polish names regardless of case', () => {
    const names = ['Zoo', 'łąka', 'Las', 'mini'];
    expect(names.sort((a, b) => compareValues(a, b, 'asc'))).toEqual([
      'Las',
      'łąka',
      'mini',
      'Zoo',
    ]);
  });

  it('treats missing numbers as zero', () => {
    expect(compareValues(undefined, 2, 'asc')).toBeLessThan(0);
    expect(compareValues(undefined, 2, 'desc')).toBeGreaterThan(0);
  });
});

describe('isBanned', () => {
  it('handles permanent, active, expired and missing bans', () => {
    expect(isBanned(-1, 100)).toBe(true);
    expect(isBanned(101, 100)).toBe(true);
    expect(isBanned(99, 100)).toBe(false);
    expect(isBanned(0, 100)).toBe(false);
    expect(isBanned(undefined, 100)).toBe(false);
  });
});

describe('authErrorMessage', () => {
  it('explains known errors and ignores a closed window', () => {
    expect(authErrorMessage({ code: 'auth/invalid-credential' })).toBe(
      'Nieprawidłowy e-mail lub hasło.',
    );
    expect(authErrorMessage({ code: 'auth/popup-closed-by-user' })).toBeNull();
    expect(authErrorMessage(new Error('x'))).toBe('Nie udało się zalogować. Spróbuj ponownie.');
  });
});

describe('formatFieldValue', () => {
  it('uses the names from the app', () => {
    expect(formatFieldValue('category', 'CAFE')).toBe('Kawiarnia rodzinna');
    expect(formatFieldValue('amenities', [])).toBe('—');
    expect(formatFieldValue('amenities', ['FENCING', 'WIFI'])).toBe('Ogrodzenie, WiFi');
    expect(formatFieldValue('latitude', 0)).toBe('0');
  });
});
