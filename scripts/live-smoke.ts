import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const client = new Client({ name: 'elhacker-live-acceptance', version: '0.1.0' });
const transport = new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL('../dist/cli.js', import.meta.url)), 'serve'], cwd: root, stderr: 'pipe', env: { ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)), ELHACKER_CACHE_TTL_MS: '300000' } });
const checks: { name: string; ok: boolean; details?: unknown }[] = [];
let stderr = '';
transport.stderr?.on('data', chunk => { stderr += String(chunk); });
async function check(name: string, test: () => Promise<unknown>) {
  const details = await test(); checks.push({ name, ok: true, details });
  console.log(JSON.stringify({ check: name, ok: true }));
}
async function call(name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 120_000 });
  const payload = result.structuredContent as { ok: boolean; data: any; error?: unknown } | undefined;
  assert.ok(payload, name + ' must return structuredContent');
  assert.equal(payload.ok, true, name + ': ' + JSON.stringify(payload.error));
  assert.notEqual(result.isError, true);
  return payload.data;
}

let firstMessage = 0;
try {
  await client.connect(transport);
  await check('stdio initialization and read-only tool discovery', async () => {
    const result = await client.listTools(); assert.equal(result.tools.length, 10);
    assert.ok(result.tools.every(t => t.annotations?.readOnlyHint === true));
    return { tools: result.tools.map(t => t.name) };
  });
  await check('research guide resource and topic prompt', async () => {
    const resource = await client.readResource({ uri: 'elhacker://research-guide' });
    assert.ok(resource.contents.length);
    const prompt = await client.getPrompt({ name: 'research_topic', arguments: { topic: 'XSS and IDOR' } });
    assert.equal(prompt.messages[0]?.role, 'user');
  });
  await check('curated bilingual plan is explicitly offline', async () => {
    const plan = await call('research_plan', { topic: 'XSS IDOR API' });
    assert.equal(plan.liveFindings, false); assert.ok(plan.selectedBoardIds.includes(83));
    assert.ok(plan.matchedAreas.includes('access-control')); return { queries: plan.queries.length };
  });
  await check('real live access and ISO-8859-1 decoding', async () => {
    const status = await call('forum_status', {}); assert.equal(status.accessVerified, true);
    assert.equal(status.source.encoding, 'windows-1252'); assert.equal(status.limits.publishedOperatorQuota, null);
    return { source: status.source, requestIntervalMs: status.transport.requestIntervalMs };
  });
  await check('discover nested boards and editorial relevance', async () => {
    const result = await call('list_boards', { relevantOnly: false });
    assert.ok(result.boards.length > 20); assert.ok(result.boards.some((b: any) => b.id === 83 && b.name === 'Nivel Web'));
    return { publicBoards: result.boards.length, cacheHit: result.source.cacheHit };
  });
  await check('browse native board page with pinned and continuation', async () => {
    const result = await call('list_topics', { board: 83 }); assert.ok(result.topics.length > 0);
    assert.equal(result.pagination.nextOffset, 45); assert.ok(result.topics.some((t: any) => t.id === 507362));
    return { topics: result.topics.length, nextOffset: result.pagination.nextOffset };
  });
  await check('board continuation changes topic set', async () => {
    const result = await call('list_topics', { board: 83, start: 45 }); assert.ok(result.topics.length);
    assert.equal(result.pagination.offset, 45); return { topics: result.topics.length, source: result.source };
  });
  let matchIds: number[] = [];
  await check('native board-scoped search returns message citations', async () => {
    const result = await call('search_forum', { query: 'XSS', boardIds: [83] });
    assert.ok(result.results.length > 0); assert.ok(result.results.every((r: any) => r.board.id === 83));
    assert.ok(result.results.every((r: any) => /;msg\d+#msg\d+$/.test(r.messageUrl)));
    assert.ok(result.results.every((r: any) => r.topicPublished && r.messagePublished === null && !('published' in r)));
    matchIds = result.results.map((r: any) => r.messageId); return { results: result.results.length, source: result.source };
  });
  await check('native search continuation preserves filter and advances', async () => {
    const result = await call('search_forum', { query: 'XSS', boardIds: [83], start: 25 });
    assert.equal(result.pagination.offset, 25); assert.ok(result.results.length);
    assert.ok(result.results.some((r: any) => !matchIds.includes(r.messageId))); return { results: result.results.length };
  });
  await check('age-constrained search discloses unverified native filter effectiveness', async () => {
    const result = await call('search_forum', { query: 'OAuth', boardIds: [7], author: '#!drvy', minAgeDays: 0, maxAgeDays: 1, sort: 'newest' });
    assert.equal(result.requestedFilters.maxAgeDays, 1);
    assert.equal(result.filterAssurance.age.status, 'unverified');
    assert.equal(result.filterAssurance.age.matchedMessageDatesAvailable, false);
    assert.equal(result.filterAssurance.localPostFilteringApplied, false);
    assert.ok(result.warnings.some((warning: any) => warning.code === 'UPSTREAM_AGE_FILTER_UNVERIFIED'));
    assert.ok(result.results.every((result: any) => result.messagePublished === null));
    return { results: result.results.length, filterAssurance: result.filterAssurance, source: result.source };
  });
  await check('Spanish search accents use legacy percent bytes', async () => {
    const result = await call('search_forum', { query: 'programación', titleOnly: true });
    assert.ok(result.results.length); assert.match(result.source.url, /programaci%F3n/);
    return { results: result.results.length, source: result.source };
  });
  await check('explicit no-match response is not a parser failure', async () => {
    const result = await call('search_forum', { query: 'zzelhackermcpunmatched6491723' });
    assert.equal(result.noResults, true); assert.equal(result.results.length, 0);
  });
  await check('read dated topic page with code and exact IDs', async () => {
    const result = await call('read_topic', { topic: 271199, fresh: false, maxContentChars: 1000 });
    assert.equal(result.messages[0].id, 1330367); firstMessage = result.messages[0].id;
    assert.equal(result.messages[0].published.localDateTime, '2009-10-18T23:13:00');
    assert.equal(result.messages[0].published.timeZone, null); assert.equal(result.pagination.nextOffset, 10);
    assert.equal(result.coverage.completeTopic, false); assert.equal(result.coverage.contentTruncated, true);
    return { messages: result.messages.length, firstMessage, source: result.source };
  });
  await check('later topic page uses actual reply positions', async () => {
    const result = await call('read_topic', { topic: 271199, start: 40, fresh: false });
    assert.equal(result.messages[0].ordinal, 40); assert.equal(result.pagination.offset, 40);
    assert.equal(result.pagination.nextOffset, null); assert.equal(result.coverage.originalMessageIncluded, false);
    return { messages: result.messages.length, ids: result.messages.map((m: any) => m.id) };
  });
  await check('exact later message overrides misleading SEO offset', async () => {
    const result = await call('read_post', { topic: 271199, messageId: 1358140, fresh: false });
    assert.equal(result.message.id, 1358140); assert.equal(result.page.offset, 40);
    return { message: result.message.id, offset: result.page.offset, source: result.source };
  });
  await check('exact historical message edit metadata excludes duplicate/presence text', async () => {
    const result = await call('read_post', { topic: 510427, messageId: 2243088, maxContentChars: 100, fresh: false });
    assert.equal(result.message.id, 2243088);
    assert.equal(result.message.published.localDateTime, '2021-05-28T08:27:00');
    assert.match(result.message.modifiedRaw, /Última modificación: 28 Mayo 2021, 08:30 am/);
    assert.equal((result.message.modifiedRaw.match(/Última modificación/g) ?? []).length, 1);
    assert.doesNotMatch(result.message.modifiedRaw, /En línea/);
    return { message: result.message.id, editRecord: result.message.modifiedRaw, source: result.source };
  });
  await check('long-message continuation recovers distinct character windows', async () => {
    const first = await call('read_post', { topic: 271199, messageId: firstMessage, maxContentChars: 100, fresh: false });
    const next = first.message.body.coverage.nextContentOffset; assert.equal(next, 100);
    const second = await call('read_post', { topic: 271199, messageId: firstMessage, contentOffset: next, maxContentChars: 100, fresh: false });
    assert.equal(second.message.body.coverage.contentOffset, 100); assert.notEqual(first.message.body.text, second.message.body.text);
  });
  await check('bounded multi-topic comparisons retain provenance', async () => {
    const result = await call('read_topics', { topics: [271199], fresh: false, maxContentChars: 100 });
    assert.equal(result.attempted, 1); assert.equal(result.results[0].ok, true); assert.ok(result.results[0].data.source.url);
  });
  await check('RSS is live board-scoped recent activity', async () => {
    const result = await call('recent_posts', { boardId: 83, limit: 3, maxContentChars: 100 });
    assert.ok(result.items.length > 0 && result.items.length <= 3); assert.equal(result.coverage.recentWindowOnly, true);
    assert.equal(result.coverage.sourceBodiesMayBeAbbreviated, true);
    for (const item of result.items) {
      assert.equal(item.sourceBody.kind, 'rss_excerpt');
      assert.equal(item.sourceBody.complete, null);
      assert.equal(item.sourceBody.completeness, 'unknown');
      assert.equal(item.sourceBody.recovery.tool, 'read_post');
      assert.equal(item.sourceBody.recovery.exactMessage, true);
      assert.equal(item.sourceBody.recovery.arguments.messageId, item.messageId);
    }
    return { messages: result.items.length, source: result.source };
  });
  await check('reference extraction preserves source and stays inert', async () => {
    const result = await call('extract_references', { topic: 271199, fresh: false, maxItems: 100 });
    assert.ok(result.items.length); assert.ok(result.items.some((i: any) => i.type === 'code'));
    assert.ok(result.items.every((i: any) => i.sourceMessageId && i.sourceUrl));
    assert.equal(result.coverage.externalUrlsFetched, false); assert.equal(result.coverage.codeExecuted, false);
    return { references: result.items.length, nextReferenceOffset: result.coverage.nextReferenceOffset };
  });
  await check('off-origin and unencodable query errors stay explicit', async () => {
    for (const [name, args, code] of [['read_topic', { topic: 'https://example.com/topic/1' }, 'INVALID_URL'], ['read_post', { topic: 'https://foro.elhacker.net/index.php?topic=123.msg456#msg789' }, 'INVALID_URL'], ['list_topics', { board: 'https://foro.elhacker.net/index.php?board=83.0;board=7.0' }, 'INVALID_URL'], ['search_forum', { query: '漏洞测试' }, 'UNSUPPORTED_QUERY_ENCODING']] as const) {
      const result = await client.callTool({ name, arguments: args });
      assert.equal(result.isError, true); assert.equal((result.structuredContent as any).error.code, code);
    }
  });
  assert.equal(stderr.trim(), '', 'stdio server must not print unexpected diagnostics');
  const report = { checkedAt: new Date().toISOString(), transport: 'real_child_process_stdio', endpoint: 'https://foro.elhacker.net', publicOnly: true, cacheTtlMsForSmoke: 300000, result: 'passed', passed: checks.length, checks };
  if (process.env.ELHACKER_LIVE_REPORT) await writeFile(process.env.ELHACKER_LIVE_REPORT, JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({ result: 'passed', checks: checks.length }));
} catch (error) {
  console.error(JSON.stringify({ result: 'failed', completed: checks.length, message: error instanceof Error ? error.message : String(error) }));
  process.exitCode = 1;
} finally { await client.close(); }
