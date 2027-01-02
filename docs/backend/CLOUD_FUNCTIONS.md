# Cloud Functions

Ostatnia aktualizacja: 2026-07-13

## Cel

Dokument opisuje odpowiedzialności Cloud Functions w kidZone, typy triggerów oraz zasady bezpieczeństwa, idempotencji, kosztów i obsługi błędów.

## Kategorie funkcji

```text
Auth lifecycle
Moderation
Admin actions
Notifications
Ranking
Maintenance
Account deletion
```

## Auth lifecycle

### User created

Odpowiedzialność:

- utworzenie wymaganych danych profilu,
- ustawienie wartości domyślnych,
- bezpieczne zainicjalizowanie danych prywatnych,
- powiadomienie administratora o rejestracji.

Wiadomość powitalna wychodzi później: `onUserBanned` wysyła ją raz, przy pierwszej akceptacji regulaminu (`tosAcceptedAtMillis`), jeśli e-mail w Firebase Auth jest potwierdzony. Znacznik wysłania to `welcomeEmailSentAtMillis` w `private/profile`.

Funkcja musi być odporna na ponowne wykonanie i nie może nadpisywać danych wprowadzonych przez użytkownika.

### E-maile logowania

`sendAuthEmail` (callable) wysyła w szacie kidZone link do weryfikacji konta, resetu hasła i zmiany adresu.

- Szablon i treści PL/EN: `functions/src/emailTemplate.ts`. Z tego samego szablonu korzystają pozostałe e-maile.
- Reset hasła: 5 na 15 minut i 10 na dobę na adres, 20 na 15 minut i 60 na dobę na IP.
- Weryfikacja i zmiana adresu: 5 na godzinę na adres i rodzaj, 30 na godzinę na IP.
- Zmiana adresu dodatkowo: 3 na dobę na konto i 50 na dobę łącznie w całej aplikacji. Wspólny limit nie obejmuje resetu hasła.
- Nazwa konta jest tylko w e-mailu na potwierdzony adres (`greetingName`), czyli przy resecie hasła.
- Pożegnanie po usunięciu konta (`onPrivateProfileDeleted`): raz na konto i 3 na dobę na adres.
- Limity są w `functions/src/emailLimits.ts`. IP to ostatni wpis `X-Forwarded-For`, bo tylko ten dopisuje Google. Liczniki są w `email_limits` pod skrótem SHA-256, a `dailyCleanup` usuwa je po 24 godzinach.
- Reset hasła nie zdradza, czy konto istnieje.
- Linki prowadzą na jedną stronę `/account-action` (`public/account-action.html`, PL/EN) w domenie `firebaseapp.com`, bo tylko na niej działa klucz API strony. Obsługuje potwierdzenie adresu, zmianę adresu, nowe hasło i przywrócenie poprzedniego adresu. Operację wykonuje dopiero przycisk, bo skanery poczty same otwierają linki.
- Po zmianie adresu sam Firebase wysyła zwykły e-mail na poprzedni adres, z linkiem do przywrócenia na stronie Firebase. Treści nie da się zmienić, a zmianę adresu strony (Customize action URL) konsola odrzuciła 2.01.2027; odblokować ją może wsparcie Firebase. Docelowy adres: `https://playground-705e7162.firebaseapp.com/account-action`, który obsługuje też przywracanie.
- Wymagania hasła są w trzech miejscach i muszą być takie same: `PasswordPolicy.kt`, `public/assets/password-rules.js` i zasady haseł w konsoli Firebase (Authentication → Settings → Password policy).
- Firebase nie tworzy linków dla tego samego konta jeden po drugim (`TOO_MANY_ATTEMPTS_TRY_LATER`). Funkcja zwraca wtedy `resource-exhausted`, a przy resecie zwykłą odpowiedź.
- Gdy funkcja zawiedzie, aplikacja (`AuthEmailSender`) i panel wysyłają standardowy e-mail Firebase. Nie robią tego po wyczerpaniu limitu.
- Błędne hasła: aplikacja (`LoginAttemptLimiter`) dopuszcza 5 na 15 minut na adres, a próby z pominięciem aplikacji ogranicza Firebase Auth.
- Poczta wychodzi z konta Gmail, które ma dzienny limit wysyłki.

Powiadomienia do administratora (zgłoszenia, propozycje zmian, wiadomości, nowe i usunięte konta) wysyła `sendAdminEmail`: najwyżej 50 w ciągu 24 godzin. Po wyczerpaniu limitu przychodzi jeden e-mail z tą informacją, a kolejne zgłoszenia i wiadomości są tylko w panelu.

Pozostałe e-maile do użytkowników idą na adres z Firebase Auth (`userContact.ts`). Kopia w `private/profile` odświeża się dopiero przy logowaniu, więc służy tylko jako zapas.

### User deleted

Odpowiedzialność:

- cleanup danych prywatnych,
- usunięcie lub anonimizacja profilu publicznego,
- cleanup plików i tokenów FCM,
- obsługa częściowego błędu i retry,
- zgodność z polityką account deletion.

`adminWarnUser` wysyła użytkownikowi ostrzeżenie przed blokadą (push i e-mail, treść w `userWarning.ts`) i zapisuje je w `audit_logs` jako `WARN_USER`. Szanuje wyłączone e-maile, a w odpowiedzi podaje, co udało się wysłać.

`adminReplyMessage` (POST) wysyła odpowiedź na wiadomość z formularza kontaktowego na adres konta autora, zapisuje ją w `contact_messages.replies` i oznacza wiadomość jako `done`. E-mail jest po polsku lub angielsku (`language`) i może mieć do 5 załączników, razem 10 MB; pliki nie są zapisywane, zostają tylko ich nazwy. Wpis `REPLY_MESSAGE` w `audit_logs` nie zawiera treści.

`adminUserActivity` zwraca ostatnią aktywność kont (`{activity: {uid: millis}}`): późniejszy z czasów logowania i odświeżenia sesji w Firebase Auth. Sesja odświeża się co około godzinę, więc to przybliżenie, a nie status „online”. Obejmuje też logowanie do panelu.

Gdy konto usuwa administrator (`adminDeleteUser`), funkcja robi to samo co aplikacja: anonimizuje opinie i miejsca (`accountDeletion.ts`), usuwa avatar i dokumenty `users/{uid}`. Zmiany w `performAccountDeletion` trzeba powtórzyć w tym pliku. Błąd usuwania avatara przerywa operację przed skasowaniem profilu i zwraca 500, więc można ją powtórzyć.

`adminDeletePhoto` i `adminDeletePhotoFromPlace` kasują plik tylko wtedy, gdy zdjęcie jest w opinii lub miejscu, a adres wskazuje folder `places/` lub `reviews/` w naszym buckecie (`photoStoragePath`). Gdy `adminDeletePhoto` nie zdoła skasować pliku, zapisuje jego ścieżkę w `photo_reports.leftoverFile`, a `dailyCleanup` ponawia próbę.

Odebranie roli administratora unieważnia sesje konta (`syncAdminClaim`), a funkcje `admin*` sprawdzają to przy każdym wywołaniu. Były administrator musi zalogować się ponownie. Reguły Firestore i Storage nie sprawdzają unieważnienia, więc wydany wcześniej token działa w nich jeszcze do godziny.

Adresy e-mail we wpisach `audit_logs` (`DELETE_USER`, `UPDATE_USER_EMAIL`) usuwa `dailyCleanup` po 90 dniach; sam wpis zostaje (`auditLog.ts`).

Nie wysyłamy wiadomości po usunięciu konta, jeśli wymagałoby to zachowania e-maila dłużej niż jest to potrzebne.

## Moderation

Eventy zgłoszeń miejsca, opinii i zdjęcia powinny:

- walidować typ celu i identyfikator,
- blokować oczywiste duplikaty,
- zapisywać bezpieczny rekord audytowy,
- tworzyć zadanie dla panelu administracyjnego,
- nie kopiować zbędnych danych osobowych.

## Admin actions

Operacje takie jak usunięcie miejsca, opinii, zdjęcia lub zmiana danych użytkownika wymagają:

- uwierzytelnienia,
- weryfikacji roli administratora,
- walidacji payloadu,
- jawnego powodu operacji,
- audytu bez PII,
- idempotencji,
- kontrolowanego wyniku częściowego,
- aktualizacji agregatów i zależnych danych.

Klient nie może przekazywać roli ani pól administracyjnych jako zaufanego źródła.

## Notifications

Funkcje push:

- sprawdzają preferencje użytkownika,
- nie wysyłają do autora zdarzenia bez potrzeby,
- deduplikują powiadomienia,
- walidują target i deep link,
- sprzątają nieważne tokeny,
- nie umieszczają danych wrażliwych w payloadzie.

## Ranking i scheduled functions

- operacje mają limity i paginację,
- nie skanują całej bazy bez kontroli,
- zapisują checkpoint lub datę ostatniego wykonania,
- są odporne na ponowne uruchomienie,
- mają limit liczby powiadomień,
- błędy pojedynczego rekordu nie zatrzymują całej partii bez raportu.

## Walidacja wejścia

Każda funkcja callable lub HTTP powinna walidować:

- auth context,
- rolę,
- typy i długości pól,
- dozwolone wartości enum,
- identyfikatory zasobów,
- limity liczby elementów,
- ownership lub uprawnienie administracyjne.

## Bezpieczeństwo

- brak sekretów i tokenów w logach,
- brak pełnych e-maili, treści formularzy i dokładnej lokalizacji,
- App Check włączony tam, gdzie jest obsługiwany i uzasadniony,
- zasada najmniejszych uprawnień dla service account,
- brak zaufania do danych przesłanych przez klienta,
- dane administracyjne aktualizowane wyłącznie po stronie zaufanej.

## Idempotencja i retry

Funkcja powinna zakładać, że event może zostać dostarczony ponownie.

Stosujemy:

- identyfikator zdarzenia lub klucz deduplikacji,
- transakcje albo warunkowe aktualizacje,
- status operacji,
- bezpieczny retry z backoffem,
- dead-letter lub follow-up dla trwałych błędów.

Nie oznaczamy operacji jako zakończonej, jeśli cleanup albo zapis zależny nie został wykonany.

## Koszty i wydajność

- zapytania mają limity,
- batch ma kontrolowany rozmiar,
- operacje masowe są dzielone,
- unikamy N+1 reads,
- scheduled functions mają checkpointy,
- anomalie czasu wykonania i kosztów są monitorowane,
- funkcje nie uruchamiają nieograniczonej kaskady triggerów.

## Logowanie i monitoring

Bezpieczny log może zawierać:

- nazwę funkcji,
- typ operacji,
- status,
- wersję wdrożenia,
- liczbę przetworzonych rekordów,
- pseudonimizowany identyfikator korelacyjny.

Nie logujemy payloadów użytkownika ani pełnych tokenów.

## Testy

Wymagane są:

- build i lint,
- testy jednostkowe walidacji i auth,
- testy idempotencji,
- scenariusze błędu częściowego,
- testy nieważnego payloadu,
- manualny smoke na projekcie testowym dla funkcji krytycznych.

## Checklist PR

- [ ] odpowiedzialność funkcji jest jednoznaczna,
- [ ] auth, rola i App Check są zweryfikowane,
- [ ] payload ma walidację i limity,
- [ ] funkcja jest idempotentna,
- [ ] retry nie tworzy duplikatów,
- [ ] logi nie zawierają PII,
- [ ] wpływ na koszty jest oceniony,
- [ ] testy pokrywają sukces i błędy częściowe,
- [ ] wpływ na Data Safety i account deletion jest sprawdzony.

## Checklist release

- [ ] `npm run lint` przechodzi,
- [ ] `npm run build` przechodzi,
- [ ] testy przechodzą,
- [ ] deploy wykonano do właściwego projektu,
- [ ] konfiguracja i sekrety są właściwe,
- [ ] logi po deployu są czyste,
- [ ] funkcje krytyczne mają smoke PASS,
- [ ] monitoring i alerty są aktywne.
