/**
 * Nazwy udogodnień w e-mailach, takie same jak w aplikacji.
 * Klucze muszą być takie jak w `Amenity.kt`, bo inaczej w e-mailu widać kod. Pilnuje tego test.
 */
export const AMENITY_LABELS: Record<string, string> = {
  CHANGING_TABLE: "Przewijak",
  TOILET: "Czysta toaleta",
  WHEELCHAIR_ACCESSIBLE: "Dostęp / miejsce dla wózka",
  PARKING: "Parking",
  FENCED: "Ogrodzenie",
  SOFT_SURFACE: "Miękka nawierzchnia",
  SHADE: "Ławki w cieniu",
  TODDLER_ZONE: "Strefa dla małych dzieci (0–3)",
  LOW_TRAFFIC: "Brak ruchu samochodowego",
  KIDS_MENU: "Menu dziecięce",
  HIGH_CHAIR: "Krzesełka do karmienia",
  KIDS_TABLEWARE: "Bezpieczne naczynia dziecięce",
  FAST_SERVICE: "Szybka obsługa",
  KIDS_ENTERTAINMENT: "Kredki, kolorowanki, zabawki",
  KIDS_CORNER_VISIBLE: "Kącik zabaw widoczny od stolika",
  AGE_ZONES: "Podział na strefy wiekowe",
  ANIMATOR: "Opieka animatora",
  MONITORING: "Monitoring",
  TOY_SANITIZATION: "Dezynfekcja zabawek",
  PARENT_ZONE: "Strefa dla rodziców",
  LOCKERS: "Szafki na rzeczy",
  SOFT_SAFETY: "Miękkie zabezpieczenia",
  QUIET_FEEDING: "Ciche miejsce do karmienia",
  MICROWAVE: "Mikrofalówka",
  NO_LOUD_MUSIC: "Bez głośnej muzyki",
  SENSORY_TOYS: "Książeczki / zabawki sensoryczne",
  PICNIC_AREA: "Strefa piknikowa",
  SAFE_PATHS: "Bezpieczne alejki (wózek + rowerek)",
  DRINKING_WATER: "Woda pitna / fontanna",
  BREASTFEEDING_AREA: "Miejsce do karmienia piersią",
  EVENING_LIGHTING: "Dobre oświetlenie wieczorem",
  STROLLER_RENTAL: "Wypożyczalnia wózków",
  REST_AREAS: "Strefy odpoczynku",
  FAMILY_FAST_TRACK: "Priorytetowe wejście dla rodzin",
  PARENT_CHILD_ROOM: "Pokój rodzic + dziecko",
  LOST_CHILD_POINT: "Punkt zgubionych dzieci",
  WIDE_DOORS: "Szerokie drzwi i przejścia",
  FAMILY_PARKING: "Miejsca parkingowe „family”",
  KID_FRIENDLY_SIGNS: "Oznaczenia przyjazne dzieciom",
  WIFI: "WiFi",
  QUIET_AREAS: "Strefy ciszy",
};

/** Błędne klucze, które panel zapisywał wcześniej; mogą być w starych danych. */
const LEGACY_KEYS: Record<string, string> = {
  STROLLER_ACCESS: "WHEELCHAIR_ACCESSIBLE",
  FENCING: "FENCED",
  SHADED_BENCHES: "SHADE",
  CAR_FREE_AREA: "LOW_TRAFFIC",
};

export function amenityNames(keys: string[]): string {
  return keys.map((key) => AMENITY_LABELS[LEGACY_KEYS[key] ?? key] ?? key).join(", ");
}
