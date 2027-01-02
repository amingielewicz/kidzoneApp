# kidZone Admin Panel

Panel administracyjny do zarządzania aplikacją kidZone.

## Funkcje

- **Pulpit**: liczniki, nowe zgłoszenia, zablokowani użytkownicy oraz najnowsze miejsca, konta i opinie
- **Zgłoszenia**: miejsca, opinie, zdjęcia i użytkownicy; usunięcie treści, rozwiązanie, odrzucenie lub przywrócenie
- **Propozycje zmian**: porównanie obecnych i proponowanych danych miejsca, zatwierdzenie lub odrzucenie
- **Wiadomości**: wiadomości z formularza kontaktowego, odpowiedź wysyłana e-mailem z panelu (po polsku lub angielsku, z załącznikami), oznaczanie jako załatwione
- **Miejsca**: wyszukiwarka, szczegóły, zdjęcia i opinie; zmiany dopiero po kliknięciu ołówka; usuwanie
- **Opinie**: wszystkie opinie od najnowszych, wyszukiwarka, zdjęcia, edycja treści i oceny, usuwanie
- **Użytkownicy**: wyszukiwarka, edycja, role, ostrzeżenia, blokady, reset hasła, usuwanie konta

## Wymagania

- Node.js 20+
- Konto Firebase z rolą `admin` (patrz „Nadanie roli admin”)

## Instalacja

```bash
cd admin-panel
npm install
```

## Konfiguracja

Skopiuj `.env.example` do `.env` i uzupełnij wartości:

```bash
cp .env.example .env
```

Klucze Firebase znajdziesz w Firebase Console → Project Settings → General → Your apps → Web app.

## Uruchomienie

```bash
npm run dev
```

Panel będzie dostępny pod `http://localhost:5173`. Łączy się z projektem z `.env`, czyli zwykle z produkcją.

Do prób użyj lokalnych emulatorów. Z katalogu głównego repozytorium:

```bash
firebase emulators:start --only auth,firestore,storage,functions:default --project demo-kidzone
```

a w `admin-panel/`:

```bash
npm run dev:emulators
```

Emulatory startują puste. Załóż konto w ich panelu (`http://localhost:4000`) i nadaj mu rolę `admin`.

## Skąd panel bierze dane

- Listy miejsc, opinii i użytkowników wczytują się po 500 i są pamiętane przez 5 minut. Przycisk odświeżania pobiera je od nowa.
- Zgłoszenia i propozycje pobierają się tylko dla wybranej zakładki i statusu, najwyżej 200 najnowszych.
- Liczniki w menu odświeżają się co 2 minuty, gdy karta przeglądarki jest widoczna.
- Wylogowanie czyści zapamiętane dane.

## Deploy (Firebase Hosting)

```bash
npm run build
```

Pliki produkcyjne trafią do `dist/`. Możesz je skopiować do `public/admin/` i deployować z Firebase Hosting, lub ustawić osobny target w `firebase.json`.

## Nadanie roli admin

Kolejnym osobom rolę nadaje administrator w panelu (Użytkownicy → Nadaj admin).

Pierwszy administrator: w Firebase Console → Firestore utwórz dokument `user_roles/{uid}`
z polem `role` o wartości `"admin"`. Funkcja `onAdminRoleChanged` ustawi custom claim `admin`.
Nie wpisuj roli do `users/{uid}`: ten dokument czyta każdy zalogowany i nie daje on uprawnień.

### Przeniesienie ról z `users` (jednorazowo)

Kolejność ma znaczenie, inaczej administrator straci dostęp:

1. Wdróż funkcje. Firebase zapyta o usunięcie starej `onUserRoleChanged`; potwierdź.
2. Dla każdego dokumentu `users` z `role == "admin"` utwórz `user_roles/{uid}` z `role: "admin"`.
3. W logach `onAdminRoleChanged` sprawdź, że claim ma wartość `true`.
4. Wdróż reguły Firestore, a zaraz po nich panel. Zaloguj się i otwórz listę użytkowników.
5. W tych samych dokumentach `users` zmień `role` na `"user"`. Nie usuwaj pola: jego brak
   odróżniałby administratorów od reszty kont.

## Firestore Security Rules

Panel wymaga zaktualizowanych reguł Firestore (dodane w tym PR) — admin może czytać/edytować zgłoszenia oraz usuwać miejsca i opinie.
