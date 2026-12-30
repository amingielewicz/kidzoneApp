const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';

/**
 * Musi dawać ten sam wynik co `GeoHash.encode` w aplikacji Android (precyzja 7):
 * mapa szuka miejsc po prefiksie `geohash`, więc po zmianie współrzędnych trzeba go przeliczyć.
 */
export function encodeGeohash(latitude: number, longitude: number, precision = 7): string {
  let latMin = -90;
  let latMax = 90;
  let lngMin = -180;
  let lngMax = 180;
  let isLng = true;
  let bit = 0;
  let charIndex = 0;
  let hash = '';

  while (hash.length < precision) {
    if (isLng) {
      const mid = (lngMin + lngMax) / 2;
      if (longitude >= mid) {
        charIndex |= 1 << (4 - bit);
        lngMin = mid;
      } else {
        lngMax = mid;
      }
    } else {
      const mid = (latMin + latMax) / 2;
      if (latitude >= mid) {
        charIndex |= 1 << (4 - bit);
        latMin = mid;
      } else {
        latMax = mid;
      }
    }
    isLng = !isLng;
    bit++;
    if (bit === 5) {
      hash += BASE32[charIndex];
      bit = 0;
      charIndex = 0;
    }
  }
  return hash;
}
