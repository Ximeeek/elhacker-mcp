# Changelog

## 0.1.0 — 2026-12-06

- Add anonymous live HTML/RSS access to the public elhacker.net forum through a TypeScript stdio MCP server.
- Expose ten bounded research tools, a research-guide resource and a research-topic prompt.
- Handle legacy Windows-1252 response/query encoding, scoped native search and native board/topic pagination.
- Verify exact message IDs even when canonical redirects contain misleading `.0.html` offsets.
- Separate topic-opening search dates from unknown matching-message dates; preserve raw HTML dates without inventing a timezone.
- Preserve inert code, quote boundaries and reference provenance with recoverable content/reference windows.
- Enforce fixed-origin GET routes, bounded redirects/body/output/pending requests, paced retries and shared cooldowns.
- Add offline regression coverage, opt-in real stdio acceptance checks, bilingual setup/research documentation and cross-platform CI.
