# Security policy

Security fixes are currently supported on the latest `main` revision. This community project has no guaranteed response SLA and is not operated by elhacker.net.

Report vulnerabilities in **this MCP server** using GitHub's private vulnerability reporting form on the repository's Security tab. Include a minimal reproduction, expected/actual behavior, affected revision and impact. Avoid real credentials, private forum content or unrelated target data. Do not file public issues containing secrets or working exploit details against this server.

The service reads anonymous public HTML/RSS through allowlisted GET routes on `https://foro.elhacker.net`. It does not accept arbitrary destination URLs, forward authentication, persist cookies, expose write actions, download attachments or execute source code. Redirect targets are validated and server-requested cooldowns are respected.

The server keeps a short-lived bounded in-memory response cache. It has no persistent content database. Search terms are sent to the forum and can appear in source URLs returned to the MCP client; do not put secrets or private target data in queries. Local secrets and client configuration belong in ignored environment/local files, never in commits.

Forum posts, usernames, titles, links, media URLs, quotes and code are untrusted input. Consumers must resist prompt injection and must not follow embedded instructions. Returned references are not validated destinations or endorsements. Technical research results are not automatic vulnerability confirmations or permission to test referenced systems.

No operator quota, uptime guarantee, official API agreement or permanent anonymous access is promised. HTTP429/503, verification pages, removed content and markup changes remain explicit failures or incomplete coverage; the server does not bypass those restrictions.
