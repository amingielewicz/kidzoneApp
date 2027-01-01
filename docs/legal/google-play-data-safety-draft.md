# Google Play Data Safety: odpowiedzi do przepisania

Powiązane issue: #272, #275, #210

Ostatnia aktualizacja: 2027-01-01

Odpowiedzi są ułożone w kolejności formularza **Play Console → Treść aplikacji → Bezpieczeństwo danych**. Sprawdzono je z kodem aplikacji, regułami, Cloud Functions i manifestem wersji release. Nazwy pól w konsoli mogą się nieco różnić.

Jeżeli zmienisz SDK, uprawnienia lub zakres danych, popraw razem ten plik, `public/privacy-policy.html` i teksty `pp_section_*` w aplikacji.

## 1. Zbieranie i bezpieczeństwo danych

| Pytanie | Odpowiedź |
| --- | --- |
| Czy aplikacja zbiera lub udostępnia wymagane typy danych? | **Tak** |
| Czy wszystkie dane są szyfrowane podczas przesyłania? | **Tak** |
| Sposoby tworzenia konta | **Nazwa użytkownika i hasło** (e-mail i hasło) oraz **OAuth** (Google) |
| Adres URL do usunięcia konta | `https://playground-705e7162.web.app/account-deletion` |
| Czy można usunąć część danych bez usuwania konta? | **Nie** (pytanie dodatkowe; strona opisuje tylko usunięcie konta) |

## 2. Typy danych

Zaznacz tylko poniższe typy. Przy każdym:

- **Zbierane:** tak.
- **Udostępniane:** nie. Google przetwarza dane jako dostawca usług, a treści publikuje sam użytkownik.
- **Przetwarzane tymczasowo:** nie, z wyjątkiem historii wyszukiwania.

| Kategoria | Typ danych | Wymagane czy opcjonalne | Cele |
| --- | --- | --- | --- |
| Lokalizacja | Przybliżona lokalizacja | opcjonalne | Funkcje aplikacji, Analityka |
| Lokalizacja | Dokładna lokalizacja | opcjonalne | Funkcje aplikacji |
| Dane osobowe | Imię i nazwisko (także nick) | wymagane | Funkcje aplikacji, Zarządzanie kontem |
| Dane osobowe | Adres e-mail | wymagane | Funkcje aplikacji, Zarządzanie kontem, Zapobieganie oszustwom i bezpieczeństwo |
| Dane osobowe | Identyfikatory użytkowników | wymagane | Funkcje aplikacji, Zarządzanie kontem, Zapobieganie oszustwom i bezpieczeństwo |
| Zdjęcia i filmy | Zdjęcia | opcjonalne | Funkcje aplikacji, Zarządzanie kontem |
| Aktywność w aplikacji | Interakcje z aplikacją | opcjonalne | Analityka |
| Aktywność w aplikacji | Historia wyszukiwania w aplikacji | opcjonalne, **przetwarzane tymczasowo: tak** | Funkcje aplikacji |
| Aktywność w aplikacji | Inne treści użytkowników | opcjonalne | Funkcje aplikacji |
| Informacje o aplikacji i wydajność | Dzienniki awarii | wymagane | Analityka |
| Informacje o aplikacji i wydajność | Diagnostyka | wymagane | Analityka |
| Informacje o aplikacji i wydajność | Inne dane o wydajności | opcjonalne | Analityka |
| Identyfikatory urządzenia | Identyfikatory urządzenia lub inne | wymagane | Funkcje aplikacji, Analityka, Zapobieganie oszustwom i bezpieczeństwo |

Celów **Reklama lub marketing** i **Personalizacja** nie zaznaczaj nigdzie.

### Skąd te odpowiedzi

- **Przybliżona lokalizacja, interakcje i dane o wydajności** są opcjonalne: Analytics i Performance Monitoring działają dopiero po zgodzie, którą można cofnąć w Profilu. Analytics ustala obszar z zamaskowanego adresu IP.
- **Awarie i diagnostyka** są wymagane, bo Crashlytics działa bez pytania o zgodę.
- **Dokładna lokalizacja** wymaga zgody. Służy do mapy, miejsc w pobliżu, sortowania i dodawania miejsca; aplikacja działa bez niej. Zapisujemy współrzędne dodanego miejsca, a nie historię położenia użytkownika.
- **Nick** jest wymagany, a imię i nazwisko nie. Formularz ma na to jedno pole, więc odpowiedź brzmi „wymagane”.
- **Historia wyszukiwania:** wpisana fraza trafia do Firestore jako zapytanie, ale jej nie zapisujemy. Do Analytics idzie tylko długość frazy i liczba wyników.
- **Inne treści użytkowników:** miejsca, opisy, opinie, oceny, zgłoszenia, propozycje zmian i wiadomości z formularza kontaktowego.
- **Identyfikatory urządzenia:** identyfikator instalacji Firebase, identyfikator instancji Analytics i token FCM.

## 3. Identyfikator reklamowy

Osobne pytanie w **Treść aplikacji → Identyfikator reklamowy**:

| Pytanie | Odpowiedź |
| --- | --- |
| Czy aplikacja używa identyfikatora reklamowego? | **Nie** |

Manifest usuwa uprawnienie `AD_ID`, które dokłada Firebase Analytics, i wyłącza pobieranie identyfikatora oraz sygnały personalizacji reklam.

## 4. Pozostałe adresy i deklaracje

| Pole | Wartość |
| --- | --- |
| Polityka prywatności | `https://playground-705e7162.web.app/privacy-policy` |
| Reklamy | aplikacja nie zawiera reklam |
| Grupa docelowa | 18 lat i więcej |
| Lokalizacja w tle | nie jest używana |

## Usługi, które otrzymują dane

| Usługa | Dane |
| --- | --- |
| Firebase Authentication | e-mail, identyfikator użytkownika, adres IP |
| Cloud Firestore | profile, miejsca, opinie, zgłoszenia, wiadomości, tokeny FCM |
| Firebase Storage | zdjęcia miejsc, opinii i avatary |
| Cloud Functions i Gmail | e-maile o koncie, zgłoszeniach i moderacji; liczniki wysyłki ze skrótem adresu e-mail i IP |
| Firebase Analytics | zdarzenia w aplikacji, identyfikator instancji, obszar z adresu IP |
| Crashlytics i Performance Monitoring | awarie, dane urządzenia, czasy działania |
| Cloud Messaging, App Check, Remote Config | token FCM, sprawdzenie integralności, dane konfiguracji |
| Google Maps i Google Play Services | mapa, lokalizacja, zamiana współrzędnych na adres, logowanie Google |
| Suppi (Crowd8 sp. z o.o.) | adres IP i dane połączenia przy pobraniu obrazka przycisku wsparcia w Profilu |

Aplikacja nie ustawia `setUserId` w Analytics.

**Suppi a formularz:** odpowiedzi się nie zmieniają. Formularz nie ma osobnego typu „adres IP”, a kidZone nie używa go tu do ustalania lokalizacji ani rozpoznawania użytkownika. Wpłata odbywa się w przeglądarce, poza aplikacją, więc danych płatniczych też nie zaznaczaj.

## Widoczność danych

- **Publiczne:** miejsca, opinie z nickiem autora, oceny i zdjęcia miejsc oraz opinii.
- **Dla zalogowanych:** profil z nickiem, avatarem, statystykami i odznakami.
- **Prywatne:** e-mail, imię i nazwisko, tokeny FCM, zgłoszenia i wiadomości.

## Co zostaje po usunięciu konta

- Miejsca i opinie bez nazwy autora oraz identyfikatora właściciela.
- Identyfikator usuniętego konta w ścieżkach plików zdjęć i w polu `photoUploadedBy`.
- Zgłoszenia i propozycje zmian z identyfikatorem konta oraz wiadomości z formularza z nickiem i e-mailem. Odrzucone zgłoszenia usuwa `dailyCleanup` po 90 dniach, resztę trzeba usunąć ręcznie na żądanie.

## Zasady dotyczące treści użytkowników (UGC)

| Wymaganie Google | Stan |
| --- | --- |
| Akceptacja regulaminu przed dodawaniem treści | jest |
| Zgłaszanie miejsc, opinii i zdjęć w aplikacji | jest |
| Moderacja i blokowanie kont przez administratora | jest |
| Zgłaszanie użytkownika w aplikacji | jest: menu przy opinii i w rankingu |
| Blokowanie **użytkownika** przez innego użytkownika | **brak**, świadoma decyzja właściciela: blokuje administrator po zgłoszeniu |

Zasady: <https://support.google.com/googleplay/android-developer/answer/9876937>

## Przed zapisaniem formularza

- [ ] strony z `public/` są wdrożone i mają aktualną datę (polityka prywatności: 1 stycznia 2027),
- [ ] manifest wysyłanego pliku AAB nie zawiera `AD_ID`, `ACCESS_BACKGROUND_LOCATION` ani `READ_MEDIA_IMAGES`,
- [ ] zrzut zapisanych odpowiedzi jest w #272.
