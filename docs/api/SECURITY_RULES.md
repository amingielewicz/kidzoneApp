# Firestore Security Rules

Ostatnia aktualizacja: 2027-01-02

## Cel

Zasady projektowania, testowania i wdrażania Firestore Security Rules w kidZone.

## Zasady główne

- `deny by default`,
- dostęp tylko dla jawnie opisanych przypadków,
- brak zaufania do walidacji klienta,
- ownership sprawdzany przez `request.auth.uid`,
- role administracyjne pochodzą z zaufanego źródła,
- typy, zakresy i dozwolone pola są walidowane,
- klient nie może zmieniać pól administracyjnych ani agregatów,
- dane publiczne i prywatne są rozdzielone.

## Użytkownicy

Publiczny profil może być czytelny zgodnie z produktem, ale nie zawiera e-maila, tokenów FCM ani danych prywatnych.

Pole `email` w `users/{uid}/private/profile` może zawierać tylko adres konta z Firebase Auth (wielkość liter bez znaczenia). Inne pola właściciel zapisuje bez zmiany adresu.

Dane prywatne w `users/{uid}/private/*` są dostępne tylko właścicielowi lub upoważnionemu administratorowi.

Użytkownik nie może samodzielnie ustawić między innymi:

- roli admina,
- `isBanned`,
- pól rankingowych,
- liczników moderacyjnych,
- danych innego użytkownika,
- odznak za liczbę miejsc i opinii; aplikacja dopisuje tylko odznaki z rankingu.

Dokumenty `users/{uid}`, `private/profile` i `private/messaging` przyjmują tylko znane pola. Nazwa, imię i nazwisko mają do 50 znaków (`AppConfig.USER_NAME_MAX_LENGTH`), a avatar to własny plik z magazynu aplikacji lub zdjęcie z konta Google.

## Kto może dodawać treści

Miejsca, opinie, zgłoszenia, propozycje zmian i pliki przyjmujemy od kont, które mają potwierdzony e-mail (`email_verified` w tokenie), nie są zablokowane i (poza plikami) zaakceptowały regulamin. Zablokowana osoba nie zmieni też nazwy ani avatara. Może zaakceptować regulamin, zmienić ustawienia powiadomień i napisać przez formularz kontaktowy.

## Zdjęcia

Adres nowego zdjęcia musi wskazywać plik z folderu jego autora w naszym buckecie. Nazwa bucketu jest wpisana w `areOwnPhotos` (`firestore.rules`), więc inny projekt Firebase wymaga zmiany tej funkcji. Reguły nie mają pętli, dlatego adresy są sprawdzane jako jeden połączony tekst.

## Starsze treści

Przy edycji sprawdzane są tylko zmienione pola i dodane zdjęcia. Dzięki temu miejsca i opinie sprzed tych zasad (dłuższe teksty, dawna kategoria, zdjęcia spoza magazynu) można dalej poprawiać.

## Dzienne limity

Nowe miejsca, opinie, zgłoszenia i propozycje zmian przechodzą tylko razem z licznikiem `daily_limits/{uid}_{rodzaj}` podbitym w tym samym zapisie. Administratorzy są z tego zwolnieni. Liczby i działanie: `docs/abuse-rate-limiting.md`. Wiadomości kontaktowych klient nie zapisuje wcale, robi to funkcja.

## Miejsca

- publiczny odczyt,
- tworzenie przez zalogowanego użytkownika,
- `ownerUserId` musi odpowiadać UID, a pole `id` identyfikatorowi dokumentu,
- nazwa do 50 znaków, opis i adres do 500, współrzędne jako liczby, kategoria z listy `PlaceCategory` (zgodność sprawdza `PlaceCategoryRulesTest`),
- właściciel edytuje wyłącznie dozwolone pola,
- pola agregowane, data dodania i autorzy istniejących zdjęć są chronieni,
- usuwanie i moderacja zgodnie z rolą i polityką produktu.

## Opinie

- tworzenie przez zalogowanego użytkownika,
- `userId` odpowiada UID, a `authorName` nazwie z profilu,
- identyfikator to `{placeId}_{uid}` (`Review.idFor`), więc każdy ma jedną opinię o miejscu; po usunięciu można napisać nową,
- `rating` to liczba całkowita 1–5, komentarz ma do 500 znaków, a zdjęć jest najwyżej 3,
- po zmianie nazwy w profilu starsze opinie zachowują poprzednią,
- autor zarządza własną opinią,
- pola moderacyjne i agregaty nie są edytowalne przez klienta,
- reguły ograniczają niepożądane dodatkowe pola.

## Zgłoszenia i change requests

- użytkownik może utworzyć zgłoszenie lub propozycję zmiany,
- autor nie może ustawić statusu rozpatrzenia, `resolvedBy`, `reviewedBy` ani pól administracyjnych,
- odczyt cudzych zgłoszeń jest zabroniony,
- obsługa kolejki moderacji wymaga roli administratora.

## Powiadomienia i dane prywatne

- użytkownik czyta wyłącznie własne powiadomienia,
- tokeny FCM nie znajdują się w publicznych dokumentach,
- klient nie może tworzyć dowolnego powiadomienia dla innego użytkownika,
- zapis systemowy odbywa się po stronie zaufanej.

## Walidacja

Rules powinny sprawdzać:

- wymagane pola,
- typy,
- maksymalne długości tekstu,
- zakresy liczb,
- dozwolone enumy,
- ownership,
- brak dodatkowych niedozwolonych pól,
- niezmienność pól systemowych,
- serwerowe znaczniki czasu tam, gdzie to możliwe.

## Testy

Każda zmiana Rules wymaga testów emulatorowych dla:

- dozwolonego odczytu i zapisu,
- niezalogowanego użytkownika,
- obcego właściciela,
- próby eskalacji roli,
- zmiany chronionego pola,
- błędnego typu i wartości granicznej,
- nieznanego dodatkowego pola,
- administratora,
- danych prywatnych.

## Wdrożenie

1. Uruchom testy emulatora.
2. Wykonaj review diffu Rules.
3. Wdróż do projektu testowego.
4. Wykonaj smoke aplikacji.
5. Wdróż do produkcji przed buildem zależnym od nowej reguły.
6. Monitoruj błędy `permission-denied`.

## Checklista

- [ ] deny by default,
- [ ] ownership sprawdzony,
- [ ] role i pola administracyjne chronione,
- [ ] publiczne dokumenty nie zawierają PII,
- [ ] prywatne ścieżki mają ograniczony odczyt,
- [ ] typy, zakresy i dodatkowe pola są walidowane,
- [ ] testy emulatora przechodzą,
- [ ] smoke po deployu ma PASS,
- [ ] rollback lub poprzednia wersja Rules jest dostępna.
