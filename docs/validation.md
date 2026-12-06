# Validation

Checked on **2026-12-06**: TypeScript checking/build and **69 offline tests passed**; **19 real child-process stdio acceptance checks passed** against public live forum content. The live evidence report is linked below. GitHub Actions reports cross-platform results separately.

The later [audit repair run](audit-repairs.md) on the same date passed **91 offline tests**, TypeScript checking/build, **21 expanded real child-process stdio checks** and a separate exact EL065 RSS replay. It additionally covers Unicode-safe evidence windows, contradictory reference rejection, machine-readable upstream filter assurance, RSS source completeness and isolated edit metadata. Its reports remain separate from the original baseline evidence below.

Run the offline checks with:

```sh
npm ci
npm run check
npm test
npm run build
node dist/cli.js doctor
```

Offline tests cover URL/action rejection, legacy request encoding, charset detection, streamed and declared body limits, timeouts, validated redirect chains, pacing/coalescing, cache TTL/LRU/serialized byte bounds, shared429/503 cooldowns and sanitized failures. Synthetic parser fixtures cover message IDs, Spanish date semantics, later-page message permalinks, title-only search rows, native page-size changes, banner exclusion, code indentation, guest names and prompt/code/reference boundaries. Client tests verify missing exact messages, recoverable character windows, metadata bounds, per-topic provenance and serial batch failure handling.

The live acceptance test uses the actual MCP SDK client over stdio to a separate built server process:

```sh
npm run test:live
```

It exercises tool discovery, resource/prompt retrieval, offline research planning, real board/search/topic/RSS reads, exact later-message lookup, native pagination, accented queries, explicit no-match responses, character continuation, inert references and invalid-input errors. It increases only the test server's cache TTL to300000ms to avoid repeating requests for the same pages; default request pacing remains1500ms. It performs no login, target scanning or external reference fetching. Source bodies are not saved by the acceptance script.

To write a small JSON evidence report, set `ELHACKER_LIVE_REPORT` to a path before running it. [The checked report](live-validation-2026-12-06.json) records the real execution time, test names, counts, fixture IDs and selected provenance. It contains no full scraped messages, cookies or credentials. A passing historical report is not a future availability guarantee.

The fixture topic271199 is a 2009 SMF audit discussion with multiple native pages. Exact later message1358140 is useful because its canonical SEO URL misleadingly contains `.0.html` despite being on reply-offset40. Board83, XSS search and board RSS provide complementary public reads. Search column dates must remain labeled as topic-opening dates.

The default GitHub Actions workflow performs offline checks on Node22/24 on Ubuntu/Windows. A separate workflow supports manually requested live acceptance checks; it has no schedule and no pull-request trigger. The server is distributed from this source repository; no npm publication or hosted MCP endpoint is implied.
