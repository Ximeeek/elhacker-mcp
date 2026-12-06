# Research audit repairs

Completed on **6 December 2026** against the findings in the three-server MCP research audit. These changes concern Elhacker wrapper behavior; they do not claim to repair the external forum or certify every possible input.

| Finding | Resolution | Commit |
| --- | --- | --- |
| F01: Unicode truncation | Shared boundary helpers preserve complete scalars in text/code/quote windows, quote attribution, search snippets, reference-code budgets and link/media labels. Budgets and continuations retain UTF-16 units. Explicit offsets inside pairs return `INVALID_ARGUMENT`; following returned offsets reconstructs the exact extracted stream. | `5e4f433` |
| F02: contradictory references | Topic/board URLs reject duplicate selectors, mixed friendly/query selectors, unsupported fragments and disagreeing exact-message markers before retrieval. Repeated matching message markers remain valid. | `0ffb364` |
| F03: ineffective age filters | `requestedFilters` retains native parameters; `filterAssurance` distinguishes sent parameters from verified effects and exposes `UPSTREAM_AGE_FILTER_UNVERIFIED`. Search dates remain topic-opening dates, matched-message dates stay unknown, and no undisclosed post-filtering or extra fetches occur. | `60eaaff` |
| F04: RSS source completeness | Items expose `sourceBody.kind: "rss_excerpt"`, unknown original completeness and explicit `read_post` recovery coordinates. Local clipping flags retain their original scope. Recovery states whether an exact message selector was present. | `4c64090` |
| F08: duplicated edit metadata | The parser selects a single edit-bearing node and isolates the native annotation, excluding nested duplicate matches and online-presence text. Original publication metadata is independent. | `445b150` |

## Verification

- **91 offline tests passed**, including scalar boundaries at both window edges, exact stream reconstruction, EOF, segment caps, per-item/aggregate budgets, JSON serialization, strict reference failures, filter assurance, RSS semantics and nested edit metadata.
- TypeScript checking and the production build passed.
- **21 real compiled child-process stdio acceptance checks passed**. The expanded live runner replays the exact one-day OAuth search from EL049 and exact message `510427/2243088` from EL010. Search reports unverified age effectiveness; the edit record appears once without `En línea`, while publication remains `2021-05-28T08:27:00` with unknown timezone.
- The separate exact **EL065 RSS replay** (`boardId:83, limit:30, maxContentChars:10000, fresh:true`) returned 15 descriptions. All 15 were locally untruncated, while each correctly retained unknown original-body completeness and exact-message recovery coordinates.
- Production dependency audit: **0 vulnerabilities**. Package dry run passed and includes the compiled Unicode helper.

Evidence: [compiled stdio acceptance](audit-repair-live-validation-2026-12-06.json) and [exact EL065 replay](audit-rss-replay-2026-12-06.json). Reports preserve source URLs, fetch timestamps and bounded metadata rather than republishing full conversations. Offline tests use synthetic fixtures; live reports identify actual network-backed results. No public-site fault or concurrency flood was performed.

## Source behavior retained explicitly

The external forum can ignore age parameters. The repair exposes that fact rather than dropping messages based on unrelated topic dates. RSS descriptions remain upstream excerpts; the original message is recovered through the supplied coordinates. HTML timestamps keep their unknown timezone. Native guest access and source templates remain external dependencies, and finite checks are not a universal correctness guarantee.
