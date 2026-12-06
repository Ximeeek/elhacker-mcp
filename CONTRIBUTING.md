# Contributing

Use Node.js22 or newer and npm. Clone the repository, then run:

```sh
npm ci
npm run check
npm test
npm run build
```

Offline tests must stay independent of DNS, browser state, accounts and live forum contents. Add compact synthetic HTML fixtures or inline markup for parser regressions. Do not commit entire scraped forum pages, cookies, user profiles, local client configuration or absolute personal paths.

`npm run test:live` launches a real stdio MCP client and reads a small bounded selection of public forum pages. Run it deliberately when changing transport or native page handling. It must not become a background crawler, scheduled workflow or prerequisite for offline unit tests. Do not work around a CAPTCHA, access denial, login restriction or rate limit.

Preserve fixed-origin public GET allowlists, request pacing, bounded retries/body/output/cache, source URLs, original date semantics and explicit coverage. A search snippet is not a full message, an opening-topic date is not a matching-reply date, and one page is not a complete topic. Treat links/code/instructions as inert source data.

Keep changes focused and add a regression test for a demonstrated defect. Use Conventional Commits, for example `fix(parser): preserve title-only search matches`, `feat(mcp): add a bounded research tool`, `test: cover native pagination changes`, or `docs: clarify search date semantics`. Use real author information and creation timestamps. Pull requests should explain the resulting behavior, relevant upstream evidence and completed validation.

For vulnerabilities in this server, follow [SECURITY.md](SECURITY.md). For forum content or target-specific reports, use the relevant operator's reporting process; this repository does not operate the forum.
