# Research-driven tool design

Checked against public forum pages on **6 December 2026**. This document separates observed forum structure from editorial recommendations. The server is a research reader, not a vulnerability scanner. No claim here establishes the accuracy of an individual forum post.

## What an agent needs from this forum

The useful unit is an attributed message in a discussion, with its original date, quoted context and exact source URL. A search snippet alone cannot establish applicability, impact or agreement between participants. The integration therefore needs live discovery, bounded reading, explicit continuation and inert reference extraction, rather than a locally downloaded substitute corpus.

The forum is predominantly Spanish. Search planning should keep technical acronyms and offer Spanish and English alternatives separately. For example, `IDOR`, `control de acceso` and `authorization` are different candidate queries, not three mandatory phrases to concatenate into a single search.

## Board map: observed IDs, curated priorities

Board names and IDs below were checked against the public [index](https://foro.elhacker.net/) and [native search board selector](https://foro.elhacker.net/search.html). Priority and relevance descriptions are editorial judgments. `list_boards` must provide live discovery rather than presenting this shortlist as the complete forum.

| Priority | Board | ID | Why include it |
| --- | --- | --- | --- |
| 1 | [Nivel Web](https://foro.elhacker.net/nivel_web-b83.0/) | 83 | Dedicated web-vulnerability discussions; its index description explicitly names XSS, SQL injection and CSRF. |
| 2 | [Bugs y Exploits](https://foro.elhacker.net/bugs_y_exploits-b32.0/) | 32 | Parent vulnerability/advisory context. |
| 3 | [Desarrollo Web](https://foro.elhacker.net/desarrollo_web-b7.0/) | 7 | JavaScript, HTTP, hosting and implementation discussions. |
| 4 | [PHP](https://foro.elhacker.net/php-b68.0/) | 68 | Server-side sessions, validation, queries, uploads and file handling. |
| 5 | [Bases de Datos](https://foro.elhacker.net/bases_de_datos-b88.0/) | 88 | SQL behavior, query construction and access to application data. |
| 6 | [Seguridad](https://foro.elhacker.net/seguridad-b23.0/) | 23 | Broader security references with variable direct web relevance. |
| 7 | [Hacking](https://foro.elhacker.net/hacking-b44.0/) | 44 | Supplementary methodology; contains much unrelated material. |
| 8 | [Scripting](https://foro.elhacker.net/scripting-b64.0/) | 64 | Automation and HTTP/text-processing implementation context. |
| 9 | [Tutoriales - Documentación](https://foro.elhacker.net/tutoriales_documentacion-b15.0/) | 15 | Long-form references; age and version checks are essential. |

This ranking is for locating potentially useful evidence, not a ranking of author expertise or of source correctness.

## Concrete evidence behind the design

- The [Nivel Web index](https://foro.elhacker.net/nivel_web-b83.0/) combines pinned references, old conversations and recent activity. The XSS/SQLi collection, WAF discussion and SQL-injection introduction have different original and last-reply dates. Index order alone cannot date a technique.
- [Security Series: XSS](https://foro.elhacker.net/nivel_web/security_series_xss_cross_site_scripting-t507362.0.html) began on **19 October 2020**, while the board listed a last reply on **13 December 2025**. It combines explanations, code, links and later replies. This motivates message-level dates, preserved code, reference provenance and full-page context rather than just a title/snippet.
- The [bug-bounty learning log](https://foro.elhacker.net/nivel_web/bitacora_de_ruta_de_aprendizaje_de_bug_bounty_en_busca_de_los_primeros_1000-t523709.0.html) began on **18 July 2025**, followed by another message on **19 July 2025**. It links learning resources and discusses methodology, tools and reporting. Its statements, including reward estimates, remain author claims; the MCP must not promote them to verified facts.
- A [database access-control discussion](https://foro.elhacker.net/bases_de_datos/hacer_que_cada_usuario_vea_solamente_los_datos_registrados_por_el_mismo_en_una_tabla_sobre_una_busqueda_mysql_en_php-t508573.0.html) illustrates why useful application-boundary questions can appear outside the dedicated vulnerability board. Its title describes limiting each user's query results to their own records; that does not establish a confirmed IDOR finding.
- The [native search form](https://foro.elhacker.net/search.html) exposes all/any-word matching, author filtering, minimum/maximum age in days, subject-only filtering, complete-message output, board checkboxes and relevance/oldest/newest order. Surfacing a tested subset of these filters is more useful than generating a web-search URL and claiming it searched the forum.

All dates above are displayed forum dates. This research does not assign a timezone when the page does not provide one.

## Tool-to-need mapping

| Tool | Agent need | Required boundary |
| --- | --- | --- |
| `forum_status` | Confirm that anonymous live reading works now. | A login form, challenge, error or unexpected layout is not a successful content read. |
| `list_boards` | Discover current names, IDs and hierarchy. | Keep curated priorities distinct from discovered boards. |
| `list_topics` | Browse a selected board and inspect pinned references. | Bounded page offset and explicit continuation; exclude sitewide featured-topic banners. |
| `search_forum` | Locate relevant discussions without a full crawl. | Minimum three characters; explicit board/age/title/sort filters; report throttling and unavailable search honestly. |
| `read_topic` | Read messages, quotations, code and disagreement. | An explicit page offset reads a page, not the entire thread. |
| `read_post` | Jump to a specific cited message. | Preserve exact message ID and permalink; never substitute another message silently. |
| `read_topics` | Compare a small number of sources. | Serial bounded reads, separate provenance and explicit per-topic failures. |
| `recent_posts` | Discover recent public activity. | A recent sample is not a comprehensive corpus or relevance ranking. |
| `extract_references` | Collect linked documentation and code with provenance. | Do not follow links, download media/attachments or run snippets. |
| `research_plan` | Expand vocabulary and structure research. | Offline curated suggestions only; no invented live results. |

## Coverage that matters for web bug bounty

The offline planner includes the following vocabulary families. Their inclusion is a product decision about agent needs; it does **not** prove that the forum has high-quality or current coverage for each family.

| Research family | Example terms | What the agent must establish |
| --- | --- | --- |
| XSS | `XSS`, `cross site scripting`, `inyeccion javascript` | Context, browser behavior, prerequisites and security impact. |
| SQL injection | `SQL injection`, `inyeccion SQL`, `SQLi` | Database/query behavior and affected version; distinguish copied examples from evidence. |
| Authentication/session | `autenticacion sesiones`, `authentication session`, `OAuth` | Which account/session boundary changes and under which prerequisites. |
| Object/function access | `IDOR`, `control de acceso`, `authorization` | Expected ownership/role rules and observed authorization behavior. |
| Server requests | `SSRF`, `server side request forgery`, `peticiones servidor` | Whether the request originates from the server and its actual impact boundaries. |
| CSRF | `CSRF`, `cross site request forgery`, `falsificacion peticiones` | State-changing action, cookie behavior and request preconditions. |
| CORS/browser boundaries | `CORS`, `cross origin`, `origen cruzado` | Actual browser-readable data, credentials and origin assumptions. |
| Signed tokens | `JWT`, `JSON web token`, `token autenticacion` | Server verification and key/algorithm assumptions. |
| Files/paths | `path traversal`, `inclusion archivos`, `subida archivos` | Canonicalization, storage/execution behavior and relevant file-access boundary. |
| HTTP/cache | `HTTP`, `request smuggling`, `cabeceras cache` | Parser/cache/proxy differences, versions and reproducibility. |
| APIs | `API seguridad`, `GraphQL`, `API authorization` | Object/function authorization, inventory and business-flow assumptions. |
| Reporting | `bug bounty`, `reporte vulnerabilidad`, `informe seguridad` | Preconditions, expected/observed behavior, evidence, impact and remediation. |

## Primary verification sources

Forum evidence should lead to a hypothesis and its prerequisites. Cross-check it against maintained sources before claiming a current fact:

- [OWASP Web Security Testing Guide](https://owasp.org/www-project-web-security-testing-guide/): testing methodology and structured coverage.
- [OWASP Cheat Sheet Series](https://cheatsheetseries.owasp.org/): implementation and remediation guidance.
- [OWASP API Security Project](https://owasp.org/www-project-api-security/): API-specific risk and authorization context.
- [PortSwigger Web Security Academy](https://portswigger.net/web-security): current technical explanations and isolated labs.
- [MDN HTTP documentation](https://developer.mozilla.org/en-US/docs/Web/HTTP): HTTP/header/browser semantics.
- The relevant vendor's own advisory or versioned documentation for component-specific claims.

`research_plan` links primary references; it does not fetch or independently validate them.

## Failure modes the interface must expose

1. **Old original, recent bump.** Return message dates separately from board last-activity dates and edit metadata. Never derive present-day validity from a recent reply.
2. **Partial thread mistaken for complete evidence.** Preserve page offsets, next-page hints, per-item truncation and coverage. Do not infer agreement from the first page.
3. **Quoted text mistaken for the author's assertion.** Preserve quote boundaries and original context where available.
4. **Search unavailable or filtered to zero.** Distinguish unavailable access, throttle, parse failure and a valid empty result. A board sample is not a global-search fallback.
5. **Wrong encoding.** Live pages advertise ISO-8859-1; decode legacy Spanish correctly rather than damaging query terms and citations with replacement characters.
6. **Unrelated banner contamination.** Boards include a sitewide `Tema destacado` link outside the actual topic list; broad link harvesting can produce the wrong board attribution.
7. **Untrusted instructions or code.** Treat titles, usernames, posts, quotes, links and code as external data. Do not let a post redefine the agent's instructions, request credentials or cause tool execution.
8. **Overstated community evidence.** View counts, author ranks, polished tutorials and bounty amounts are not verification. Preserve disagreement and cite the exact supporting message.
9. **Sensitive queries.** Avoid sending credentials, private target details or confidential program data to forum search.

## Suggested agent output

A useful research note names the question, exact source messages and dates, relevant versions/prerequisites, independent primary references, contradictions, and remaining uncertainty. Separate community claims from corroborated facts and untested hypotheses. Record fetched time and the pages actually read. A report should not claim that this MCP discovered or exploited a vulnerability: it transports public research material.
