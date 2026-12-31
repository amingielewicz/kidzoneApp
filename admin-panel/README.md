# kidZone Admin Panel

Panel administracyjny do zarządzania aplikacją kidZone.

## Funkcje

- **Dashboard** — statystyki: liczba miejsc, opinii, użytkowników, oczekujących zgłoszeń
- **Zgłoszenia** — zarządzanie zgłoszeniami (miejsca, opinie, zdjęcia): rozwiązanie lub odrzucenie
- **Miejsca** — lista wszystkich miejsc z wyszukiwarką, podgląd szczegółów, usuwanie
- **Użytkownicy** — lista użytkowników z wyszukiwarką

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

Panel będzie dostępny pod `http://localhost:5173`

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
