/** Czyta całą liczbę, z kropką lub przecinkiem. `null`, gdy tekst nie jest liczbą z zakresu ±limit. */
function parseCoordinate(text: string, limit: number): number | null {
  const normalized = text.trim().replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) return null;
  const value = Number(normalized);
  return Math.abs(value) <= limit ? value : null;
}

export const parseLatitude = (text: string) => parseCoordinate(text, 90);
export const parseLongitude = (text: string) => parseCoordinate(text, 180);
