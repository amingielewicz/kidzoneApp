# Changelog

Wszystkie istotne zmiany w projekcie kidZone.

Format oparty na [Keep a Changelog](https://keepachangelog.com/pl/1.0.0/),
a wersjonowanie zgodne z [Semantic Versioning](https://semver.org/lang/pl/).

## [1.1.0] — w przygotowaniu

### Dodane
- Obowiązkowy pop-up akceptacji Regulaminu (TOS) i Polityki prywatności dla wszystkich użytkowników (Email + Google).
- System blokowania użytkowników (Bans) na poziomie aplikacji i reguł Firestore.
- Walidacja siły hasła z interaktywną checklistą wymagań.
- Wyświetlanie przybliżonej odległości do miejsc w sekcjach na ekranie Start.
- Ekran „Zaktualizuj aplikację” dla wersji starszych niż minimalna ustawiona w Remote Config.
- Linki do pełnych wersji Regulaminu i Polityki prywatności na stronie kidZone.
- Zgłaszanie użytkowników do administratora z menu przy opinii i w rankingu; zgłoszenia trafiają do panelu i na e-mail.

### Zmienione
- Zablokowana osoba widzi przy logowaniu powód podany przez administratora i może do niego napisać; e-mail o blokadzie podaje koniec w polskim czasie.
- Przy dużej czcionce okna (m.in. zgłoszenia, usuwanie konta, zmiana hasła i e-maila) przewijają treść, a przyciski są zawsze widoczne.
- Panel: czytnik ekranu odczytuje błędy przy otwartym oknie, a „Dodaj zdjęcie” działa z klawiatury.
- Przerwa techniczna obejmuje też otwarte aplikacje i ekran logowania, a po jej zakończeniu wraca ostatni ekran.
- Każdy może mieć jedną opinię o danym miejscu: można ją edytować albo usunąć i napisać nową.
- Dodawanie treści i zdjęć wymaga potwierdzonego adresu e-mail, a zablokowane konto nie zmieni nazwy ani avatara.
- Serwer sprawdza długość i rodzaj danych oraz przyjmuje tylko zdjęcia wysłane przez aplikację. Nazwa użytkownika, imię i nazwisko mają do 50 znaków.
- Usuwanie zdjęć i kont w panelu jest pewniejsze, a odebranie roli administratora od razu wyłącza operacje w panelu.
- Adresy e-mail znikają z dziennika działań administratora po 90 dniach.
- Aplikacja zgłasza do Crashlytics nieoczekiwane błędy zapisu i odczytu (nazwa operacji i kod, bez danych użytkownika).
- Dzienne limity na konto: 10 miejsc, 30 opinii, 20 zgłoszeń, 20 propozycji zmian, 60 zdjęć, 10 zmian avatara i 5 wiadomości. Nie dotyczą administratorów.
- Linki z e-maili o koncie (potwierdzenie adresu, zmiana adresu, nowe hasło) otwierają stronę kidZone po polsku lub angielsku; nowe hasło ma tam te same wymagania co w aplikacji.
- Za znak specjalny w haśle nie są już uznawane m.in. „+” i „=”, bo nie uznaje ich Firebase.
- Przy niepotwierdzonym adresie aplikacja podpowiada sprawdzenie spamu, a przy zbyt szybkiej ponownej wysyłce linku prosi o odczekanie kilku minut.
- Mapa ma tryb nocny, gdy telefon jest w trybie ciemnym.
- Ekrany startu, logowania, rejestracji i powitania mają ciemne tło w trybie ciemnym.
- Aplikacja zbiera dane o używaniu i szybkości działania tylko za zgodą; decyzję można zmienić w Profilu. Pytanie pojawia się przy otwarciu aplikacji, najwcześniej dzień po akceptacji Regulaminu.
- Zaktualizowano politykę prywatności, regulamin i stronę usuwania konta.
- Polityka prywatności opisuje przycisk wsparcia Suppi i adres IP, który ten serwis otrzymuje.
- Aplikacja nie pobiera identyfikatora reklamowego.
- Usunięto niedziałającą lokalizację po adresie IP; bez zgody na lokalizację ekran Start pokazuje, jak dotąd, okolice Warszawy.
- Nowy wygląd e-maili: logo kidZone i przyciski zamiast długich linków, także przy weryfikacji konta, resecie hasła i zmianie adresu.
- E-maile do administratora nie pokazują już ID ani kodów w nawiasach, np. `[DUPLICATE]`.
- Sekcja „Nowości w okolicy” pokazuje miejsca z ostatnich 30 dni w promieniu 5 km; gdy takich nie ma, sekcja jest ukryta.
- Docelowa wersja Androida: 16 (API 36).
- Podbicie JDK do wersji 21 dla wszystkich procesów CI/CD.
- Ujednolicenie walidacji formularza rejestracji (real-time feedback).

### Poprawki
- Podziękowanie za zgłoszenie lub propozycję zmiany pojawia się dopiero po przyjęciu przez serwer; przy niepowodzeniu widać przyczynę.
- Powiadomienia e-mail trafiają na aktualny adres od razu po jego zmianie lub przywróceniu, a nie dopiero po ponownym zalogowaniu.
- Po potwierdzeniu nowego adresu e-mail aplikacja przechodzi do logowania, zamiast pokazywać w Profilu brak uprawnień.
- Zmiana adresu e-mail w Profilu działa; wcześniej zawsze kończyła się błędem „Nieprawidłowy e-mail lub hasło”.
- Wzmocniono zabezpieczenia wysyłki e-maili przy zmianie adresu i usuwaniu konta.
- Przy słabym zasięgu miejsca, opinie i zgłoszenia nie zapisują się po czasie mimo komunikatu o błędzie, a ponowna próba nie tworzy duplikatu i nie gubi zdjęć.
- Gdy zdjęcie opinii się nie wyśle, pojawia się komunikat.
- Ekran powitalny, Start, dolne menu i formularz miejsca mieszczą tekst przy dużej czcionce.
- Przycisk usuwania zdjęcia w formularzach jest większy.
- Na mapie bez GPS nie ma już dodatkowej ikony wyłączonej lokalizacji nad kategoriami.
- Na Starcie przycisk „Wybierz miasto ręcznie” nazywa się teraz „Znajdź miejsca na mapie”, bo otwiera mapę.
- „Moje miejsca” i „Moje opinie” pokazują zrozumiały komunikat błędu zamiast technicznego.
- Formularz opinii przyjmuje do 500 znaków, tyle, ile można zapisać; wcześniej licznik pokazywał 1000, a dłuższa opinia nie dawała się opublikować.
- Gdy nie uda się usunąć opinii lub jej zdjęcia, pojawia się komunikat.
- Bez internetu okno usuwania od razu o tym informuje; wcześniej opinia znikała, a aplikacja usuwała ją po powrocie sieci.
- Napis „Brak internetu” pod przyciskami formularzy jest czerwony.
- Gratulacje za każdą odznakę pojawiają się raz: odznaki z rankingu nie wracają po każdym uruchomieniu, a stare nie pokazują się ponownie na nowym telefonie. Przy wolnym internecie gratulacje już nie giną.
- Odznaki za ranking w profilu dostają tylko konta z miejscem lub opinią i miejsca z oceną, tak jak na ekranie Ranking.
- Gwiazdki w formularzu opinii są żółte, jak w reszcie aplikacji.
- Kategorie, odznaki, przyciski w oknach i ramki pól są czytelne w trybie ciemnym.
- Czytnik ekranu podaje, co jest zaznaczone: udogodnienia, powód zgłoszenia, gwiazdki, powiadomienia, język i wymagania hasła.
- Formularz opinii daje się przewinąć, gdy nie mieści się na ekranie.
- Usunięcie własnej opinii na stronie miejsca i własnego zdjęcia wymaga potwierdzenia.
- E-mail powitalny przychodzi dopiero po potwierdzeniu adresu i pierwszym zalogowaniu.
- Przycisk „Zaczynamy!” na ekranie powitalnym jest na tej samej wysokości co „Dalej”.
- Limit błędnych haseł (5 na 15 minut) i resetów hasła, z czytelnym komunikatem po jego przekroczeniu.
- Avatary są zmniejszane przed wysłaniem i nie zawierają danych o miejscu wykonania zdjęcia; duże zdjęcia dają się teraz ustawić.
- Mapa pokazuje miejsca z całego widocznego obszaru, a nie tylko z jednego miasta.
- Można znowu dodawać zdjęcia i zmieniać dane miejsc, które mają starsze zdjęcia; gdy zdjęcie się nie zapisze, pojawia się komunikat.
- Można usunąć własne zdjęcie dodane do cudzego miejsca.
- E-mail z potwierdzeniem po samodzielnym usunięciu konta.
- Naprawiono błąd wielokrotnego wyświetlania gratulacji za tę samą odznakę.
- Usunięto błąd formatowania adresu e-mail w ustawieniach profilu (%1$s).
- Lista „dodane przeze mnie” ładuje się od razu i pokazuje wszystkie własne miejsca; ikona ładowania znika najpóźniej po kilkunastu sekundach, a pustą listę można odświeżyć gestem.
- Po wylogowaniu telefon nie dostaje już powiadomień poprzedniego konta.
- Regulamin do akceptacji pojawia się od razu po wejściu do aplikacji, bez czekania na zamknięcie karty powitalnej.

## [1.0.0] — 2026-06-15

### Dodane
- Mapa miejsc przyjaznych dzieciom (Google Maps SDK)
- Dodawanie nowych miejsc z 7 kategoriami i 40+ udogodnieniami
- Opinie i oceny (1-5 gwiazdek + komentarz + zdjecia)
- System odznak i rankingów (TOP 10 użytkowników i miejsc)
- Galeria zdjęć miejsc (upload, kompresja WebP)
- Powiadomienia push (FCM): nowa opinia, nowe zdjęcie, nowa odznaka, ranking
- Profil użytkownika z edycją danych i ustawieniami powiadomień
- Wyszukiwanie miejsc po nazwie
- Zgłaszanie naruszeń (miejsca, opinie, zdjęcia)
- Propozycje zmian w danych miejsc
- Widget "Miejsca w pobliżu" na ekranie głównym (Glance AppWidget)
- In-App Update (automatyczne powiadomienie o nowej wersji)
- In-App Review (zachęta do oceny w Google Play)
- Tryb offline (Room cache + WorkManager sync queue)
- Deep linking (https + custom scheme `kidzone://`)
- A/B Testing framework (Remote Config + Analytics)
- Maintenance mode (Remote Config gate)
- Onboarding (pierwszy uruchomienie)
- Panel administracyjny (React 19 + Material UI 6)
- Cloud Functions (18 triggerów: email, push, CRUD admin)
- Firestore Security Rules z walidacją typów i ownership
- Storage Rules z limitami rozmiaru i MIME
- Firebase App Check (Play Integrity + reCAPTCHA Enterprise)
- CI/CD: Android, Functions, Admin Panel, Firestore Rules Tests
- Staging environment z osobnym projektem Firebase
- Paginacja server-side (cursor-based) na liście miejsc
- Content Security Policy headers na hostingu
- Release signing config (keystore z local.properties / env vars)

### Bezpieczeństwo
- Firebase App Check (Play Integrity)
- Auth verification na wszystkich admin Cloud Functions
- Input sanitization (escapeHtml) w emailach
- ProGuard/R8 z minifikacją i shrink resources
- allowBackup=false
- Network Security Config (no cleartext HTTP)
- 1 zgłoszenie per user per target (duplicate prevention)
- CSP headers na Firebase Hosting

### Poprawki
- R8 missing classes fix dla play-services-location i play-core-ktx
- Zachowanie pozycji scrollu listy przy powrocie ze szczegółów miejsca
- Auto-scroll profilu do sekcji odznak po push notification

---

_Format wpisów w przyszłych wersjach:_

```
## [X.Y.Z] — YYYY-MM-DD

### Dodane
- Nowe funkcje

### Zmienione
- Zmiany w istniejących funkcjach

### Poprawki
- Naprawione bugi

### Usunięte
- Usunięte funkcje

### Bezpieczeństwo
- Poprawki bezpieczeństwa
```
