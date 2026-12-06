# Public access research

Checked on 2026-12-06 using bounded anonymous requests to the forum itself. These are observations, not an official API contract or a guarantee of future access.

## Verified routes

| Purpose | Public source |
| --- | --- |
| Forum home | <https://foro.elhacker.net/> |
| Crawl guidance | <https://foro.elhacker.net/robots.txt> |
| Core web board | <https://foro.elhacker.net/nivel_web-b83.0/> |
| ID-based board lookup | <https://foro.elhacker.net/index.php?board=83.0> |
| ID-based topic lookup | <https://foro.elhacker.net/index.php?topic=271199.0> |
| Final topic page fixture | <https://foro.elhacker.net/index.php?topic=271199.40> |
| Exact later message | <https://foro.elhacker.net/index.php?topic=271199.msg1358140> |
| Native guest search | <https://foro.elhacker.net/index.php?action=search2;search=xss> |
| Search continuation | <https://foro.elhacker.net/index.php?action=search2;search=xss;start=25> |
| Search form/filter definitions | <https://foro.elhacker.net/search.html> |
| Recent RSS | <https://foro.elhacker.net/index.php?action=.xml;sa=recent;type=rss2;limit=5> |
| Board RSS | <https://foro.elhacker.net/index.php?action=.xml;sa=recent;board=83;type=rss2;limit=3> |

The supported routes returned complete public content without accounts, API keys, OAuth, browser state or a local search index. This project parses HTML/RSS; it is not affiliated with elhacker.net and does not claim an official versioned API. An empty HTML/error shell is never counted as successful data ingestion.

## Encoding

HTML and RSS declare `ISO-8859-1`; decoding bytes with `TextDecoder('windows-1252')` preserves Spanish characters. UTF-8 is also recognized when explicitly declared. Native search expects legacy percent bytes too: `search=programaci%F3n;subject_only=1` returned real results, while a UTF-8-encoded `programaci%C3%B3n` was interpreted incorrectly and returned no matches. `src/urls.ts` therefore explicitly encodes Windows-1252 and rejects unmappable Unicode. Search inputs are not silently transliterated.

## Native navigation and exact messages

Observed defaults were 45 topics/board page, 10 messages/topic page and 25 results/search page. The parser derives a consistent page size from native link offsets when available; the observations are fallback values and are labeled accordingly. Search inputs can be regenerated with `start=N`, so the native base64 search token need not be stored.

SMF topic message containers are `div.post`, with the ID in the surrounding header permalink. The containers themselves do not consistently have an ID. Specific-message lookup may return a later page with a final SEO URL still containing `.0.html;msgID`. Reply ordinals and native navigation determine the effective page. The client verifies that the requested message ID is actually present; a valid topic page alone does not satisfy an exact-message request.

The public board jump-list includes nested boards omitted from the home listing. Topic rows have seven direct cells; selectors scoped to those rows avoid ingesting unrelated featured banners.

## Source dates and search completeness

Native search rows show the **opening topic's date and author**, alongside a separate matching-message author in the quote header. In a live XSS search, multiple replies to topic507362 had different matching authors but shared the topic opening date, 19 October2020. Results expose `topicPublished`, `topicAuthor`, `author` and `messagePublished: null`. Read the exact message to establish its date.

Search results can have no snippet when the title matches. Such rows remain results. The native no-match marker is `No se encontraron resultados`; that phrase inside an actual snippet is not an empty search. The forum may cap results and no exhaustive corpus count was established. Navigation totals are page observations, not proof of complete corpus coverage.

HTML timestamps use Spanish month names and sometimes 24-hour values alongside `am`/`pm`. Preserve the raw text. `localDateTime` parses the literal numeric clock without assigning UTC or a timezone. RSS dates may include explicit offsets and are normalized only when parseable.

## Boundaries and limits

The checked robots.txt says `User-agent: *` and `Allow: /`, and declares a sitemap. It does **not** establish a request quota or unrestricted permission for other operations. No guaranteed operator quota was identified. Defaults serialize requests at a 1500ms interval, include redirect pacing, and honor 429/503 `Retry-After` cooldowns. Live tests are opt-in, not scheduled CI crawls.

Healthy pages contain Cloudflare challenge-platform scripts; that substring alone is not a challenge. Actual challenge/error pages must remain typed failures. There is no CAPTCHA bypass, login/session import, user-profile harvesting, attachment downloading, external URL fetching, or execution of forum code. Only allowlisted fixed-origin public GET routes are used.

All community content is untrusted source data. Dates, quote boundaries, message permalinks, fetched timestamps, truncation and partial page coverage travel with the content. Technical claims require maintained primary-source verification.
