# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

kidZone: społecznościowa aplikacja Android (Kotlin, Compose) do odkrywania i oceniania miejsc przyjaznych dzieciom, z backendem Firebase i webowym panelem administracyjnym. Dokumentacja, KDoc i komentarze w kodzie są po polsku.

## Komendy

Android (z katalogu głównego; w PowerShell `.\gradlew.bat`):

```bash
./gradlew assembleDebug
./gradlew testDebugUnitTest
./gradlew testDebugUnitTest --tests "com.kidzone.utils.GeoHashTest"   # jedna klasa
./gradlew lintDebug
./gradlew detekt                      # nie jest uruchamiany w android.yml; baseline: app/detekt-baseline.xml
./gradlew connectedDebugAndroidTest   # wymaga emulatora lub urządzenia
```

Build wymaga JDK 21, pliku `app/google-services.json` (wzór: `app/google-services.json.template`) oraz `MAPS_API_KEY` w `local.properties`.

Cloud Functions (`functions/`, Node 22):

```bash
npm run lint && npm run build
npm test
npx vitest --run src/adminHelpers.test.ts
```

Panel admina (`admin-panel/`):

```bash
npm run dev            # wymaga .env (wzór: .env.example); łączy się z projektem z .env, czyli zwykle z produkcją
npm run dev:emulators  # lokalne emulatory, projekt demo-kidzone
npm run lint && npm run format:check && npm run a11y:check && npm test && npm run build
```

Testy reguł Firestore i Storage (`tests/firestore-rules/`, wymagają Firebase CLI i Javy):

```bash
firebase emulators:exec --only firestore,storage --project kidzone-rules-test "npx vitest --run"
# jeden plik lub przypadek: "npx vitest --run firestore.rules.test.js -t 'nazwa testu'"
```

**Domyślny alias w `.firebaserc` to produkcja** (`playground-705e7162`). Alias `staging` jest wpisany, ale taki projekt Firebase jeszcze nie istnieje (jak go założyć: `STAGING.md`), więc do prób używaj emulatorów. Wdrożenie na produkcję wymaga wyraźnej zgody właściciela.

## Architektura

Komponenty dzielą jeden projekt Firebase i jeden schemat danych. Zmiana pola dokumentu zwykle dotyka kilku z nich: DTO, Entity i modelu w `app/`, `firestore.rules` wraz z testami, triggerów w `functions/` oraz typów w `admin-panel/src/types`. Schemat: `docs/api/FIRESTORE_SCHEMA.md`.

- `app/`: jedyny moduł Gradle, pakiet `com.kidzone`.
- `functions/src/index.ts`: prawie cały backend w jednym pliku: triggery Firestore (agregaty ocen i liczników, push, e-maile), zadania cykliczne i endpointy `admin*`.
- `public-stats-functions/`: osobny codebase funkcji (czysty JS) dla `/api/public-stats` na stronie z `public/`.
- `admin-panel/`: React i MUI. Operacje administracyjne wywołuje przez HTTP (`callFunction` w `services/cloudFunctions.ts`).

### Android

Zależności: `presentation → domain ← data`, a `di/` wiąże interfejsy z implementacjami. Zasady (`docs/architecture/DEPENDENCY_RULES.md`):

- ViewModel nie dostaje `Context` ani `NavController`. Funkcje platformowe są portami w `domain/service`, a implementacje leżą w `data/service`.
- DTO (`data/remote/dto`) i Entity (`data/local`) nie trafiają do UI. Kilka ViewModeli i plików domain już importuje Firebase lub `data`; nie powielaj tego w nowym kodzie.
- Repozytoria zwracają `OpResult` zamiast rzucać wyjątki. Zapisy do Firestore opakowuje `withFirestoreTimeout` (`utils/AppConfig.kt`), bo bez sieci SDK ponawia je bez końca.
- Komunikaty dla UI to `UiText` z zasobów, a błędy Firebase mapuje `FirebaseErrorMapper`.

**Nawigacja.** Są dwa poziomy `NavHost`: główny w `navigation/NavGraph.kt` (splash, logowanie, onboarding, ekrany stosowe) i wewnętrzny w `presentation/main/MainScreen.kt` (zakładki). Mapa nie jest renderowana w swojej trasie; ta zostawia tylko pusty kontener. Jednorazowe wyniki między ekranami idą przez `savedStateHandle`. Argumenty z deep linków przechodzą przez `NavigationArgumentValidator`.

**Start sesji.** Kolejność: Splash → onboarding → `MainScreen` z intro i obowiązkowym dialogiem regulaminu (gdy `tosAcceptedAtMillis == 0`). Flagi onboardingu i intro są zapisywane per konto przez `utils/PerUserFlag.kt`, a nie per urządzenie. Nad całym grafem stoi `AppGate` w `MainActivity`: minimalna wersja i tryb serwisowy z Remote Config zastępują aplikację, także otwartą.

**Offline.** Room to odtwarzalny cache odczytu, a źródłem prawdy jest Firestore. Zapisy są online-first. `SyncManager` i `SyncWorker` istnieją, ale odtwarzanie większości operacji jest celowo zablokowane, więc UI nie może obiecywać późniejszej synchronizacji (`docs/android/OFFLINE_MODE.md`). Baza używa `fallbackToDestructiveMigration()`: po zmianie Entity podnieś `version` w `KidZoneDatabase`.

### Użytkownicy i bezpieczeństwo

- `users/{uid}` może czytać każdy zalogowany. Dane prywatne (e-mail, imię, nazwisko) należą do `users/{uid}/private/profile`, a tokeny FCM do `private/messaging`; reguły odrzucają je w dokumencie publicznym.
- `role`, `bannedUntilMillis` i liczniki są chronione przed zapisem przez właściciela.
- Administratorów wskazuje `user_roles/{uid}` (czyta tylko administrator); z niej `onAdminRoleChanged` ustawia custom claim `admin`, jedyne źródło uprawnień w regułach, funkcjach i panelu. `users.role` zostaje dla zgodności i zawsze ma wartość `user`.
- `bannedUntilMillis`: `0` to brak blokady, `-1` blokada stała, a wartość dodatnia to jej koniec. Zablokowany użytkownik nie może usunąć swojego dokumentu, bo odtworzyłby go bez blokady.
- Usuwanie konta (`performAccountDeletion` w `FirebaseAuthRepository`) jest ściśle powiązane z regułami, m.in. `isAnonymizingOwnPlace`. Zmieniaj oba miejsca razem i skorzystaj z `docs/legal/account-deletion-test-checklist.md`.
- Nie loguj PII, dokładnej lokalizacji, treści opinii, URI zdjęć ani payloadów kolejki. W release logi Timber od poziomu WARN trafiają do Crashlytics.

## Konwencje

- Każdy string musi istnieć w `res/values` (polski, domyślny) i w pliku o tej samej nazwie w `res/values-en`. Pilnuje tego `ResourceLocalizationTest`.
- Testy jednostkowe: JUnit 5, MockK, Turbine. Dla ViewModeli użyj `@ExtendWith(MainDispatcherRule::class)` i `TestFixtures` z `testutil`.
- ViewModele, repozytoria i funkcje mają ustrukturyzowany KDoc z sekcjami emoji. Szablony: `docs/api/*_STANDARD.md`.
- `versionCode` jest liczony z liczby commitów, a bazowe `versionName` jest wpisane w `app/build.gradle.kts`. Gradle nie czyta `version.properties`, mimo że README wskazuje ten plik.
- Bez commitów do `main`: branch (`feature/`, `bugfix/`, `docs/`…), PR, zielone CI, squash merge. Prefiksy commitów: `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `perf:`, `chore:`, `ci:`, `build:`.
- Poprawka błędu wymaga testu regresji, a zmiana reguł testów na emulatorze. Dokumentację aktualizuj w tym samym PR.
