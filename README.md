# BG3 Honor Saver

Aplikacja pilnująca zapisów **Baldur's Gate 3 w trybie Honour Mode**. Tryb honorowy ma tylko jeden
slot, który gra nadpisuje w miejscu — a po wipe'ie party zapis zostaje „spalony". Ten program działa
w tle, po każdym autozapisie odkłada kopię całego katalogu zapisu i pozwala przez przeglądarkę
przejrzeć historię (ze zrzutami ekranu z gry) oraz wgrać wybraną wersję z powrotem do gry.

## Co robi

- **Śledzi katalog zapisów** i po każdym zapisie gry robi kopię katalogu (`.lsv`, zrzut ekranu,
  `meta.lsf`). Czeka, aż gra skończy pisać plik, więc kopia nigdy nie jest ucięta w połowie.
- **Nie duplikuje kopii** — klucz to hash SHA-256 pliku `.lsv`, więc kilkanaście zdarzeń systemu
  plików z jednego zapisu daje jedną kopię.
- **Pokazuje historię** jako galerię kart ze zrzutem ekranu, czasem zapisu, rozmiarem i notatką.
- **Przywraca wybraną kopię** do gry, podmieniając bieżący (jedyny) slot Honour Mode. Przed podmianą
  robi automatyczną kopię obecnego stanu, więc operację da się cofnąć.
- **Chroni ważne kopie** — przypięte kopie nie są usuwane przez limit retencji.

## Wymagania

- Windows 10/11
- [Node.js LTS](https://nodejs.org) (20 lub nowszy)
- Baldur's Gate 3 w wersji na PC (Steam / GOG — liczy się lokalizacja katalogu zapisów)

## Uruchomienie

1. Pobierz repozytorium (`Code → Download ZIP` albo `git clone`).
2. Kliknij dwukrotnie **`start.bat`**.

Skrypt przy pierwszym uruchomieniu sam zainstaluje zależności i zbuduje aplikację, a potem otworzy
interfejs w domyślnej przeglądarce pod adresem `http://127.0.0.1:4785`. Okno konsoli musi zostać
otwarte — to ono trzyma obserwatora zapisów. Serwer nasłuchuje wyłącznie na `127.0.0.1`, więc nie
jest dostępny z sieci.

Wersja dla wiersza poleceń:

```bash
npm install
npm start           # buduje i uruchamia (http://127.0.0.1:4785)
```

## Jak używać

1. Po starcie aplikacja sama wykrywa katalog zapisów. Jeśli tego nie zrobi (nietypowa instalacja,
   kilka profili) — **Ustawienia → Katalog zapisów gry** i wskaż ręcznie:
   `%LOCALAPPDATA%\Larian Studios\Baldur's Gate 3\PlayerProfiles\<Profil>\Savegames\Story`
2. Graj normalnie. Każdy autozapis Honour Mode ląduje w archiwum, a w prawym dolnym rogu pojawia się
   powiadomienie o nowej kopii.
3. Po nieudanej walce **zamknij grę**, wejdź do aplikacji, wybierz kopię i kliknij **Wczytaj**.
4. Uruchom grę — w slocie Honour Mode czeka przywrócony stan.

**Kolejność ma znaczenie.** Podmiana pliku przy uruchomionej grze nic nie da: BG3 trzyma stan sesji
w pamięci i nadpisze podmieniony plik przy najbliższym autozapisie. Aplikacja sprawdza, czy proces
`bg3.exe` / `bg3_dx11.exe` działa, i blokuje wczytanie (można wymusić, ale nie warto). Jeśli
korzystasz z synchronizacji w chmurze (Steam Cloud / Larian), uruchom grę dopiero po zakończeniu
podmiany, a przy pytaniu o konflikt wybierz wersję lokalną.

## Ustawienia

| Opcja | Znaczenie |
| --- | --- |
| Katalog zapisów gry | Katalog `Savegames\Story` obserwowanego profilu. |
| Katalog kopii zapasowych | Domyślnie `Dokumenty\BG3 Honor Saver\backups`. |
| Które zapisy backupować | `Honour` (domyślnie), wszystkie, albo tylko ręcznie zaznaczone. |
| Limit kopii na zapis | Starsze kopie są kasowane (0 = bez limitu). Przypięte zawsze zostają. |
| Start obserwowania z aplikacją | Czy watcher ma ruszać automatycznie. |
| Kopia przed wczytaniem | Snapshot bieżącego stanu przed każdą podmianą. |

Konfiguracja leży w `%APPDATA%\BG3HonorSaver\config.json`.

### Rozpoznawanie Honour Mode

Format `meta.lsf` Lariana jest binarny i niepublikowany, więc zamiast pełnego parsera aplikacja
używa heurystyki: nazwa zapisu (gra domyślnie nazywa je „Honour Mode") oraz wyszukanie nazwy trybu
w tablicy stringów `meta.lsf`. Gdyby heurystyka nie trafiła w Twój zapis, zaznacz go ręcznie
suwakiem **śledź** na liście zapisów — ręczny wybór ma pierwszeństwo.

## Jak to działa w środku

```
Savegames\Story\<Zapis>\           ->  watcher (chokidar)
  <Zapis>.lsv                          + kontrola stabilności pliku
  <Zapis>.WebP  (zrzut ekranu)         + hash SHA-256 (deduplikacja)
  meta.lsf                             |
                                       v
                                  <backupRoot>\<Zapis>\<data-hash>\
                                    kopia wszystkich plików + backup.json
```

- `index.json` w katalogu kopii to indeks archiwum; przy każdej kopii leży dodatkowo `backup.json`,
  dzięki czemu skasowany indeks odbudowuje się z dysku.
- Zapis kopii idzie przez katalog tymczasowy i dopiero `rename` — przerwana kopia nie trafia do
  archiwum. Hash jest weryfikowany po skopiowaniu.
- Przywracanie działa tak samo: pliki lądują w katalogu roboczym, dotychczasowy zapis jest odstawiany
  na bok i dopiero wtedy podmieniany. Awaria w połowie nie zostawia gry bez zapisu.
- Czasy modyfikacji plików są odtwarzane, żeby gra pokazała zapis z właściwą datą.

## Stack

- **Backend:** Node.js 20+, TypeScript, Express, chokidar. Bez natywnych zależności — nie ma czego
  kompilować przy instalacji.
- **Frontend:** React 18 + Vite, czysty CSS. Aktualizacje na żywo przez Server-Sent Events.
- **Magazyn:** zwykłe pliki + JSON (żadnej bazy do zainstalowania).
- **Testy:** Vitest (logika kopii, watcher, API) + Playwright (interfejs).

## Rozwój

```bash
npm run dev:server     # serwer z przeładowaniem (tsx watch)
npm run dev:web        # Vite dev server na :5173 z proxy do API
npm run typecheck
npm test               # testy jednostkowe i API
npm run test:e2e       # testy UI (buduje aplikację i uruchamia ją w piaskownicy)
```

Zmienne środowiskowe przydatne w testach i przy nietypowej konfiguracji:

| Zmienna | Znaczenie |
| --- | --- |
| `BG3_PORT` | Port serwera (domyślnie 4785). |
| `BG3_SAVES_PATH` | Wymusza katalog zapisów. |
| `BG3_BACKUP_ROOT` | Wymusza katalog kopii. |
| `BG3_DATA_DIR` | Katalog konfiguracji. |
| `BG3_NO_OPEN` | `1` — nie otwieraj przeglądarki przy starcie. |

## Ograniczenia

- Automatyczne wykrywanie ścieżek i sprawdzanie, czy gra działa, są napisane pod Windows. Na innych
  systemach aplikacja się uruchomi, ale katalog zapisów trzeba wskazać ręcznie.
- Kopia to pełny katalog zapisu (kilkadziesiąt MB w późnych aktach) — pilnuj limitu retencji.
- Aplikacja nie zagląda do środka pliku `.lsv` i niczego w nim nie zmienia — odtwarza pliki dokładnie
  takie, jakie były w chwili kopii. Wszystko, co gra zapisała poza obserwowanym katalogiem zapisu
  (np. osobny zapis utworzony po przegranej), zostaje nietknięte.
