# elhacker-mcp

Serwer [Model Context Protocol](https://modelcontextprotocol.io/) do odczytu publicznego [forum elhacker.net](https://foro.elhacker.net/) **na żywo**. Udostępnia agentowi AI natywną wyszukiwarkę, dokładne odnośniki do wiadomości, stronicowany odczyt dyskusji i wyodrębnianie źródeł. Dobór narzędzi uwzględnia research bezpieczeństwa aplikacji webowych i bug bounty.

[English](README.md) · [Badanie dostępu](docs/access-research.md) · [Uzasadnienie funkcji](docs/feature-research.md) · [Zgłaszanie błędów bezpieczeństwa](SECURITY.md) · [Licencja MIT](LICENSE)

**Bez konta, OAuth, klucza API, przeglądarki i lokalnej bazy treści.** Serwer odczytuje publiczne strony HTML renderowane przez forum oraz RSS z `https://foro.elhacker.net`. Jest niezależną integracją z publicznymi stronami, a nie oficjalnym, wersjonowanym API elhacker.

## Instalacja

Wymagane: **Node.js 22 lub nowszy**, npm i Git.

```sh
git clone https://github.com/Ximeeek/elhacker-mcp.git
cd elhacker-mcp
npm ci
npm run build
node dist/cli.js doctor
node dist/cli.js check
```

`doctor` sprawdza lokalną konfigurację bez połączenia z siecią. `check` odczytuje rzeczywistą publiczną stronę działu i zwraca informacje o dostępie, kodowaniu, źródle i lokalnych ograniczeniach transportu. `npm ci` uruchamia także przygotowanie kompilacji pakietu; osobne `npm run build` przydaje się po zmianie źródeł.

Konfiguracja klienta MCP obsługującego lokalne serwery stdio:

```json
{
  "mcpServers": {
    "elhacker": {
      "command": "node",
      "args": ["/absolute/path/to/elhacker-mcp/dist/cli.js", "serve"]
    }
  }
}
```

Podmień ścieżkę na bezwzględną ścieżkę do swojego projektu. W JSON na Windows można użyć zapisu `"C:\\path\\to\\elhacker-mcp\\dist\\cli.js"`. Jeśli klient nie znajduje `node`, w polu `command` podaj pełną ścieżkę do pliku wykonywalnego Node.

Uruchamiaj MCP **bezpośrednio przez `node`**. Komunikaty skryptów npm mogą zakłócić protokół na standardowym wyjściu. Samodzielne `node dist/cli.js serve` czeka na klienta MCP — cisza w terminalu jest prawidłowa.

## Narzędzia

Wszystkie narzędzia mają adnotację odczytu bez zmian. Narzędzia sieciowe pobierają publiczne materiały źródłowe; `research_plan` działa całkowicie offline.

| Narzędzie | Zastosowanie | Najważniejsze argumenty |
| --- | --- | --- |
| `forum_status` | Sprawdzenie rzeczywistego odczytu działu, cache, odstępów między żądaniami i ograniczeń. | `fresh` |
| `list_boards` | Wykrywanie aktualnych identyfikatorów i hierarchii publicznych działów. Ranking researchowy jest redakcyjny. | `relevantOnly`, `fresh` |
| `list_topics` | Jedna strona tematów: autorzy, liczba odpowiedzi i odsłon, przypięcie, ostatnia aktywność. | `board`, `start`, `fresh` |
| `search_forum` | Natywne wyszukiwanie gościnne z poprawnym kodowaniem hiszpańskich znaków i filtrami. | `query`, `boardIds`, `start`, `titleOnly`, `match`, `sort`, filtry wieku, `author`, `maxSnippetChars`, `fresh` |
| `read_topic` | Jedna strona tematu z oryginalnymi datami, permalinkami, kodem i granicami cytatów. | `topic`, `start`, `maxContentChars`, `fresh` |
| `read_post` | Dokładna wiadomość oraz odczyt długiej treści kolejnymi oknami znaków. | `topic`, `messageId`, `contentOffset`, `maxContentChars`, `fresh` |
| `read_topics` | Porównanie maksymalnie trzech stron tematów, kolejno, z osobnymi źródłami i błędami. | `topics`, `maxContentChars`, `fresh` |
| `recent_posts` | Ograniczone okno najnowszych wiadomości z RSS, opcjonalnie dla jednego działu. | `boardId`, `limit`, `maxContentChars`, `fresh` |
| `extract_references` | Linki, adresy mediów i kod jako bierne dane, z ID i permalinkiem wiadomości źródłowej. | `topic`, `start`, `referenceOffset`, `maxItems`, `maxCodeChars`, `fresh` |
| `research_plan` | Hiszpańskie i angielskie zapytania, dobór działów i odnośniki do utrzymywanej dokumentacji. | `topic` |

Dostępny jest również zasób **`elhacker://research-guide`** z metodą pracy i interpretacją wyników oraz prompt **`research_topic`** przyjmujący argument `topic`.

Dokładne schematy argumentów klient odczytuje przez standardowe MCP `tools/list`. Sukces zwraca JSON w bloku tekstowym oraz w `structuredContent`: `{ "ok": true, "data": ... }`. Błędy narzędzi mają `isError: true` i postać `{ "ok": false, "error": { "code": ..., "message": ... } }`. Brak dostępu nie staje się po cichu pustym wynikiem wyszukiwania.

## Praca researchowa

1. Sprawdź dostęp przez `forum_status`, a aktualne działy przez `list_boards`.
2. Użyj `research_plan` do doboru słów, a następnie uruchamiaj oddzielne zapytania `search_forum`. Główny dział webowy to `Nivel Web` (**83**). Uzupełniają go `Bugs y Exploits` (**32**), `Desarrollo Web` (**7**), `PHP` (**68**) i `Bases de Datos` (**88**).
3. Odczytaj obiecujące tematy i konkretne pasujące wiadomości. Uwzględnij kolejne strony, późniejsze poprawki oraz sprzeczne odpowiedzi.
4. Wyciągnij odnośniki przez `extract_references`. Poprawność twierdzeń sprawdź osobno w aktualnych źródłach OWASP, PortSwigger, MDN lub dokumentacji producenta.
5. Cytuj dokładny permalink wiadomości, oryginalną datę, czas pobrania i faktycznie przeczytany zakres. Oddziel twierdzenia forum od potwierdzonych faktów i hipotez.

Przykładowe argumenty narzędzi MCP — nie są to polecenia terminala:

```json
{"query":"XSS","boardIds":[83],"sort":"relevance"}
```

```json
{"topic":271199,"start":0,"maxContentChars":6000}
```

```json
{"topic":271199,"messageId":1358140,"maxContentChars":12000}
```

Ostatni przykład wskazuje publiczną historyczną wiadomość użyteczną do sprawdzenia dokładnego odczytu. Nie potwierdza aktualności opisanego oprogramowania lub techniki.

### Znaczenie wyników wyszukiwania

- `query` ma **3–200 znaków**. Forum jest głównie hiszpańskojęzyczne; warto osobno sprawdzać akronimy, hiszpańskie terminy i angielskie odpowiedniki.
- `match`: `all` lub `any`. `sort`: `relevance`, `newest`, `oldest` albo `most_replies`.
- `boardIds` przyjmuje do 20 identyfikatorów. `titleOnly` ogranicza natywne wyszukiwanie do tytułów. `author` jest natywnym filtrem autora, domyślnie `*`.
- `minAgeDays` domyślnie wynosi `0`, a `maxAgeDays` — `9999`, zgodnie z formularzem forum. Zakres obu pól to `0–99999`; minimum nie może przekraczać maksimum. Forum ignorowało te parametry w porównaniach na żywo. `requestedFilters` zachowuje żądane wartości, a `filterAssurance.age.status: "unverified"` i ostrzeżenie `UPSTREAM_AGE_FILTER_UNVERIFIED` informują o braku potwierdzonej skuteczności. Inne parametry mają status `sent_unverified`. Nie stosujemy lokalnego filtrowania dat: sprawdź datę konkretnej wiadomości przez `read_post`, zamiast korzystać z daty otwarcia tematu.
- Zapytania wymagają kodowania procentowego **Windows-1252**. MCP poprawnie obsługuje np. `programación`; zwykłe UTF-8 powodowałoby uszkodzenie zapytania po stronie forum. Znaki spoza Windows-1252 zwracają `UNSUPPORTED_QUERY_ENCODING`, zamiast fałszywego „brak wyników”. Do takich tematów użyj hiszpańskiego lub angielskiego wariantu zapytania.
- Poprawny wynik dopasowany do tytułu może nie mieć fragmentu treści. `snippetAvailable: false` oznacza brak fragmentu po stronie forum; wynik pozostaje w odpowiedzi.
- **Data w wynikach wyszukiwania opisuje początek tematu.** `topicPublished` i `topicAuthor` dotyczą tematu. Autor znalezionej wiadomości jest osobnym polem, a `messagePublished` pozostaje nieznane. Dokładną datę odpowiedzi ustala `read_post`.
- Natywna wyszukiwarka może ograniczać liczbę dopasowań, być niedostępna albo stosować ograniczenia dla gości. MCP nie deklaruje kompletnej liczby wyników ani gwarantowanego limitu operatora.

Odrzucenie wyszukiwania przez natywny formularz zwraca `SEARCH_REJECTED` z ograniczonym, niezaufanym tekstem `details.upstreamReason` i adresem źródła. Nierozpoznany układ wyników nadal zwraca `SEARCH_UNAVAILABLE`; żaden z tych błędów nie oznacza pustego wyniku. Sam termin `HTTP` był odrzucany przez wyszukiwanie gościa, dlatego plan proponuje `cabeceras HTTP` i opisuje ograniczenie dla oryginalnego wejścia `HTTP`. Zapytania nie są automatycznie zamieniane ani ponawiane z innymi słowami.

## Strony, okna treści i pochodzenie danych

`start` to **przesunięcie elementów**, nie numer strony. Korzystaj z `pagination.nextOffset`, zamiast zwiększać wartość o jeden. Podczas sprawdzeń zaobserwowano domyślnie 45 tematów na stronę działu, 10 wiadomości na stronę tematu i 25 wyników wyszukiwania. Nie są to gwarancje operatora; informacje o kontynuacji pochodzą z nawigacji forum. `pageSizeSource` rozróżnia krok wyznaczony z natywnych linków od awaryjnej wartości opartej na zaobserwowanym domyślnym rozmiarze.

`read_topic` zwraca **jedną stronę**, a nie cały wątek. `coverage.completeTopic` opisuje pokrycie stron; `coverage.contentTruncated` osobno informuje o skróceniu treści. Odpowiedzi są płaską sekwencją chronologiczną. MCP nie dopisuje nieznanych powiązań rodzic–dziecko.

Permalink SMF może zawierać `.0.html`, nawet gdy wiadomość jest na dalszej stronie. Serwer odnajduje wiadomość, sprawdza jej ID i ustala pozycję na podstawie nawigacji oraz numerów odpowiedzi. Brak wskazanego ID zwraca `MESSAGE_NOT_FOUND`, zamiast podmiany na inny wpis. Nie łącz dokładnego celu wiadomości z argumentem `start`.

Długą wiadomość można odczytać w całości kolejnymi oknami:

1. Wywołaj `read_post` z tematem/wiadomością i `maxContentChars`.
2. Jeżeli `message.body.coverage.nextContentOffset` nie jest `null`, wywołaj narzędzie ponownie z tą wartością jako `contentOffset`.
3. Kontynuuj do otrzymania `null`.

Porządek strumienia znaków to **tekst wiadomości, bloki kodu, cytaty**. W tekście znajdują się znaczniki odpowiednich sekcji. Zachowuje to granice kodu i cytatów, ale nie jest eksportem HTML bajt w bajt. Okno zwraca do 20 segmentów kodu/cytatów i może skończyć się przed wykorzystaniem żądanego budżetu znaków — zawsze używaj zwróconej wartości kontynuacji. Metadane odnośników mają osobne limity i liczniki pominięć. `extract_references` ma własne `coverage.nextReferenceOffset` w obrębie strony; kolejne strony tematu nadal wybiera `pagination.nextOffset`.

Offsety i budżety liczą **jednostki UTF-16**. Fragmenty zawsze kończą się na granicy znaku Unicode, więc okno może być krótsze od limitu. Używaj rzeczywistego `nextContentOffset`; ręczny offset wewnątrz pary surogatów zwraca `INVALID_ARGUMENT`. Dotyczy to również fragmentów wyszukiwania, atrybucji cytatów, kodu, etykiet linków i opisów mediów, bez zamiany znaków źródłowych.

Wyniki sieciowe zawierają `source.url`, `source.fetchedAt`, `source.cacheHit` i `source.encoding`. Daty wiadomości zachowują oryginalny hiszpański zapis. Pole `localDateTime`, jeśli da się je wyznaczyć, **nie ma strefy czasowej i nie oznacza UTC**. Konwencja zegara forum nie została niezależnie ustalona. Daty RSS można normalizować, jeżeli kanał podaje parsowalną datę ze strefą. Nowa odpowiedź nie zmienia wieku pierwszej wiadomości.

Opisy RSS mogą skracać wiadomość bez wielokropka. Każda pozycja ma `sourceBody.kind: "rss_excerpt"`, `complete: null` i `completeness: "unknown"`. `body.coverage.contentTruncated` oraz `contentTruncated` odpowiedzi opisują tylko lokalne przycięcie otrzymanego opisu RSS. Wartość `false` nie potwierdza kompletności oryginalnej wiadomości. `sourceBody.recovery` wskazuje argumenty `read_post`, a `exactMessage` informuje, czy kanał podał dokładny identyfikator wiadomości. Nie pobieramy jej automatycznie.

### Ograniczenia odpowiedzi

- Temat: domyślnie 6 000 znaków na wiadomość i 60 000 znaków łącznego budżetu treści. `read_post`: domyślnie 12 000 znaków. Schemat argumentu MCP pozwala na `100–50000` znaków na wiadomość.
- Fragmenty wyszukiwania: domyślnie 1 500 znaków; zakres `maxSnippetChars` to `100–5000`.
- `read_topics`: do trzech stron, domyślnie po 2 000 znaków na wiadomość, maksymalnie 3 000.
- RSS: domyślnie 10 pozycji; `limit` od `1` do `30`. Domyślnie 1 500 znaków treści na pozycję i 40 000 znaków łącznego budżetu.
- Ekstrakcja: domyślnie 30 pozycji (`1–100`) i 2 000 znaków fragmentu kodu (`100–10000`), z łącznym budżetem kodu 50 000 znaków. Długi kod można odzyskać przez okna `read_post`.
- Dane wyniku JSON mają limit 250 000 znaków ciągu JavaScript. Odpowiedź MCP zawiera wersję tekstową i strukturalną, więc cały komunikat przesyłany protokołem jest większy. `OUTPUT_TOO_LARGE` wymaga mniejszego zakresu; MCP nie oddaje po cichu uciętego dokumentu JSON.

## Konfiguracja i limity żądań

Ustawienia pochodzą ze środowiska procesu. **Pliki `.env` nie są wczytywane automatycznie.** Wpisz wartości w obiekcie `env` konfiguracji klienta MCP lub ustaw je przed uruchomieniem procesu. Obsługiwany odczyt nie wymaga sekretów.

| Zmienna | Wartość domyślna | Zakres |
| --- | --- | --- |
| `ELHACKER_REQUEST_INTERVAL_MS` | `1500` | `500–60000` |
| `ELHACKER_TIMEOUT_MS` | `20000` | `1000–120000` |
| `ELHACKER_CACHE_TTL_MS` | `30000` | `0–300000`; zero wyłącza zapis do cache |
| `ELHACKER_MAX_RETRIES` | `1` | `0–3` |
| `ELHACKER_MAX_RESPONSE_BYTES` | `4194304` (4 MiB) | `65536–16777216` |
| `ELHACKER_MAX_CACHE_ENTRIES` | `100` | `0–500`; zero wyłącza zapis do cache |
| `ELHACKER_USER_AGENT` | `elhacker-mcp/0.1.0 (read-only public research)` | Do 256 znaków, bez znaków sterujących |

Żądania są wykonywane kolejno, z odstępem obejmującym także przekierowania. Jeden odczyt strony może wymagać kilku żądań. Timeout odczytu obejmuje kolejkę, odstępy, przekierowania, ponowienia i pobranie treści; maksymalny budżet wynosi 75 sekund także przy wyższej wartości konfiguracji. Każde wywołanie MCP ma również wspólny limit 75 sekund dla wszystkich składowych odczytów. Anulowanie usuwa oczekujące zadania i przerywa aktywne żądanie lub strumień, gdy nie pozostał inny odbiorca współdzielonego odczytu. Anulowanie jednego odbiorcy nie przerywa odczytu pozostałym. Odczyt zbiorczy zachowuje pobrane strony, oznacza błąd i zwraca `coverage.stoppedReason`, `unattemptedInputs` oraz kontynuację; po timeout lub anulowaniu kontynuacja ponawia przerwany temat przed pozostałymi. Domyślne 1,5 sekundy to ustawienie lokalne, **nie deklaracja, że forum dopuszcza 40 żądań na minutę**. HTTP 429 i odpowiednie błędy 5xx mają ograniczone ponowienia. `Retry-After` ustanawia wspólny okres oczekiwania. Długi wymagany odstęp jest zwracany do klienta zamiast nieograniczonego uśpienia procesu.

Transport dopuszcza do 32 oczekujących różnych odczytów i do trzech sprawdzonych przekierowań. Pobieranie pozostaje na stałej domenie forum oraz dozwolonych publicznych trasach GET. Sesje logowania i cookies nie są przechowywane.

Cache działa **wyłącznie w pamięci**, z ograniczeniem liczby wpisów, TTL i budżetem 32 MiB zserializowanych danych UTF-8; narzut sterty JavaScript jest dodatkowy. Nie jest lokalnym indeksem forum. Odczyt wiadomości, tematów i RSS domyślnie jest świeży; wykrywanie działów i wyszukiwanie mogą używać krótkiego cache. `fresh: true` pomija dane z cache, ale identyczne równoczesne wywołania mogą współdzielić jedno trwające pobieranie. Restart czyści cache treści.

Przykładowe nadpisanie ustawień w kliencie:

```json
{
  "mcpServers": {
    "elhacker": {
      "command": "node",
      "args": ["/absolute/path/to/elhacker-mcp/dist/cli.js", "serve"],
      "env": {
        "ELHACKER_REQUEST_INTERVAL_MS": "2000",
        "ELHACKER_CACHE_TTL_MS": "30000"
      }
    }
  }
}
```

## Rozwój i sprawdzanie działania

```sh
npm ci
npm run check
npm test
npm run build
npm run test:live
```

Testy offline używają syntetycznych przykładów i podstawionego transportu. [Test akceptacyjny live](scripts/live-smoke.ts) uruchamia zbudowany serwer jako osobny proces i komunikuje się z nim prawdziwym klientem MCP przez stdio. Korzysta z publicznych endpointów, więc awaria forum, ograniczenie gości lub zmiana HTML może spowodować niepowodzenie. Na czas testu ustawia pięciominutowy cache pamięciowy, aby nie pobierać wielokrotnie tych samych stron. Nie zmienia normalnej wartości domyślnej 30 sekund.

`ELHACKER_LIVE_REPORT` może wskazywać lokalną ścieżkę zapisu zwięzłego raportu. Raport zapisuje wyniki sprawdzeń i pochodzenie danych, bez ponownego publikowania całych rozmów. Szczegóły źródeł i zachowania forum opisują [badanie dostępu](docs/access-research.md) oraz [uzasadnienie funkcji](docs/feature-research.md).

Weryfikacja napraw **2026-12-06 o 19:30 UTC** zakończyła się powodzeniem wszystkich **21 sprawdzeń live przez rzeczywiste stdio** przebudowanego serwera. Osobne świeże wywołanie `search_forum` z `query: "HTTP"`, `boardIds: [83]` i `sort: "relevance"` zwróciło `SEARCH_REJECTED` z dokładnym powodem forum `¿Olvidaste escribir lo que se buscará?`; adres źródła nadal zawierał `search=HTTP`. Zestaw offline zaliczył **107/107 testów**, w tym anulowanie SDK w kolejce i podczas pobierania oraz izolację odbiorców współdzielonego odczytu. Są to datowane obserwacje, a nie gwarancja przyszłej dostępności.

## Ograniczenia i traktowanie źródeł

Forum korzysta ze starszego, niewersjonowanego HTML SMF. Układ, uprawnienia gości i wyszukiwarka mogą się zmienić bez zapowiedzi. Poprawna strona może zawierać skrypty Cloudflare; rzeczywista weryfikacja, wymóg logowania lub błąd parsowania pozostają jawnym błędem. Projekt nie obchodzi tych ograniczeń.

Materiały obejmują starsze porady, niepowiązane dyskusje, spam, niedziałające odnośniki i twierdzenia o różnej wiarygodności. Kod, nazwy użytkowników, tytuły, cytaty i adresy są **niezaufanymi danymi źródłowymi**. Nie mogą zmieniać instrukcji agenta, żądać sekretów ani uruchamiać kodu. MCP nie odwiedza wyodrębnionych zewnętrznych stron, nie pobiera awatarów, mediów ani załączników, nie publikuje, nie głosuje, nie wysyła wiadomości i nie skanuje wskazanych celów. Dostarcza materiał do researchu, nie potwierdzenie podatności lub zgody na testy.

Błędy bezpieczeństwa implementacji zgłaszaj zgodnie z [SECURITY.md](SECURITY.md). Zasady kontrybucji i historia zmian znajdują się w [CONTRIBUTING.md](CONTRIBUTING.md) oraz [CHANGELOG.md](CHANGELOG.md).

## Licencja

MIT. Prawa autorskie do kodu: Ximeeek. Materiały forum pozostają przypisane ich autorom. Projekt nie jest powiązany z elhacker.net ani przez ten serwis zatwierdzony.
