import test from 'node:test';
import assert from 'node:assert/strict';
import { ForumClient, bodyWindow } from '../src/forum.js';
import { parseBody } from '../src/parser.js';
import { ForumError } from '../src/errors.js';
import { toolResult, createServer } from '../src/server.js';
import { loadConfig } from '../src/config.js';
import { planResearch } from '../src/research.js';
import { encodeSearch } from '../src/urls.js';

const base = 'https://foro.elhacker.net/nivel_web/test-t1.0.html';
function topic(messages = [{ id: 11, ordinal: 0, content: 'a'.repeat(500) }], title = 'Synthetic topic') {
  return `<html><head><title>${title}</title></head><body>` + messages.map(message => `<table><tr><td>\n<b>Former member</b><br>Visitante</td><td><table><tr><td><b><a href="${base};msg${message.id}#msg${message.id}">${title}</a></b><div class="smalltext">« ${message.ordinal ? 'Respuesta #' + message.ordinal + ' en:' : 'en:'} 18 Octubre 2009, 23:13 pm »</div></td></tr></table><div class="post">${message.content}</div></td></tr></table>`).join('') + '</body></html>';
}
function mock(html = topic()) {
  const calls: { path: string; fresh?: boolean }[] = [];
  const client = new ForumClient({ get: async (path, options = {}) => { calls.push({ path, ...options }); return { html, sourceUrl: base, fetchedAt: '2026-12-06T12:00:00Z', cacheHit: false, encoding: 'windows-1252' }; }, status: () => ({}) } as any);
  return { client, calls };
}

test('message windows recover the whole text/code/quote stream with bounded segment metadata', () => {
  const body = parseBody('own text' + Array.from({ length: 45 }, (_, i) => '<pre>c' + i + '</pre>').join('') + '<div class="quoteheader">Earlier author</div><div class="quote">quoted text</div>', base);
  const expected = body.text + body.codeBlocks.map(c => c.text).join('') + body.quotes.map(q => q.text).join('');
  let start = 0, recovered = '', iterations = 0;
  do {
    const result = bodyWindow(body, 50, start);
    recovered += result.text + result.codeBlocks.map(c => c.text).join('') + result.quotes.map(q => q.text).join('');
    assert.ok(result.codeBlocks.length + result.quotes.length <= 20);
    assert.ok(result.coverage.returnedContentCharacters <= 50);
    if (result.coverage.nextContentOffset === null) break;
    assert.ok(result.coverage.nextContentOffset > start);
    start = result.coverage.nextContentOffset;
    assert.ok(++iterations < 100);
  } while (true);
  assert.equal(recovered, expected);
});

test('fresh topic reads preserve provenance and do not fabricate reply parents', async () => {
  const { client, calls } = mock();
  const result = await client.readTopic({ topic: 1, maxContentChars: 100 });
  assert.deepEqual(calls, [{ path: '/index.php?topic=1.0', fresh: true }]);
  assert.equal(result.messages[0]?.author.name, 'Former member');
  assert.equal(result.coverage.replyParentsKnown, false);
  assert.equal(result.coverage.contentTruncated, true);
  assert.equal(result.messages[0]?.body.coverage.nextContentOffset, 100);
  assert.equal(result.source.fetchedAt, '2026-12-06T12:00:00Z');
});

test('an Error-prefixed topic title with real messages is not an upstream error', async () => {
  const { client } = mock(topic(undefined, 'Error SQL en PHP'));
  assert.equal((await client.readTopic({ topic: 1 })).messages[0]?.id, 11);
});

test('exact post lookup validates returned message instead of trusting a URL marker', async () => {
  const { client, calls } = mock();
  await assert.rejects(client.readPost({ topic: 1, messageId: 12 }), { code: 'MESSAGE_NOT_FOUND' });
  assert.equal(calls[0]?.path, '/index.php?topic=1.msg12');
  const result = await client.readPost({ topic: 1, messageId: 11 });
  assert.equal(result.selection, 'exact_message');
});

test('conflicting message/page selections fail before a request', async () => {
  const { client, calls } = mock();
  await assert.rejects(client.readTopic({ topic: base + ';msg11#msg11', start: 10 }), { code: 'INVALID_ARGUMENT' });
  await assert.rejects(client.readPost({ topic: base + ';msg11#msg11', messageId: 12 }), { code: 'INVALID_ARGUMENT' });
  assert.equal(calls.length, 0);
});

test('contradictory URL selectors fail before retrieving or attributing another message', async () => {
  const { client, calls } = mock();
  await assert.rejects(client.readPost({ topic: 'https://foro.elhacker.net/index.php?topic=1.msg11#msg12' }), { code: 'INVALID_URL' });
  await assert.rejects(client.readTopic({ topic: 'https://foro.elhacker.net/index.php?topic=1.0;topic=2.0' }), { code: 'INVALID_URL' });
  await assert.rejects(client.listTopics({ board: 'https://foro.elhacker.net/index.php?board=83.0&board=7.0' }), { code: 'INVALID_URL' });
  assert.equal(calls.length, 0);
});

test('long-post offsets advance and out-of-range offsets are explicit', async () => {
  const { client } = mock();
  const result = await client.readPost({ topic: 1, contentOffset: 450, maxContentChars: 100 });
  assert.equal(result.message.body.text.length, 50);
  assert.equal(result.message.body.coverage.nextContentOffset, null);
  await assert.rejects(client.readPost({ topic: 1, contentOffset: 501 }), { code: 'INVALID_ARGUMENT' });
});

test('oversized URL metadata cannot make a minimum-budget topic unreadable', async () => {
  const links = Array.from({ length: 10 }, (_, i) => '<a href="https://example.test/' + i + '/' + 'a'.repeat(3870) + '">ref</a>').join('');
  const { client } = mock(topic(Array.from({ length: 10 }, (_, i) => ({ id: 11 + i, ordinal: i, content: links }))));
  const result = await toolResult(() => client.readTopic({ topic: 1, maxContentChars: 100 }));
  assert.equal(result.structuredContent.ok, true);
  assert.ok(JSON.stringify(result.structuredContent).length < 250_000);
  const data = (result.structuredContent as any).data;
  assert.ok(data.messages.every((m: any) => m.body.coverage.linksOmitted === 10));
  const references = await client.extractReferences({ topic: 1, maxItems: 1 });
  assert.ok(references.items[0]?.url?.length! > 3800);
  assert.equal(references.coverage.nextReferenceOffset, 1);
});

test('batch reads stop on shared site cooldown and report unattempted topics', async () => {
  let calls = 0;
  const client = new ForumClient({ get: async () => { calls++; throw new ForumError('RATE_LIMITED', 'Wait.', { retryAfterMs: 60000 }); }, status: () => ({}) } as any);
  const result = await client.readTopics({ topics: [1, 2, 3] });
  assert.equal(calls, 1); assert.equal(result.requested, 3); assert.equal(result.attempted, 1);
  assert.equal(result.results[0]?.error?.code, 'RATE_LIMITED');
});

test('reference pagination preserves code provenance and rejects external execution', async () => {
  const { client } = mock(topic([{ id: 11, ordinal: 0, content: '<a href="https://owasp.org/">guide</a><pre>inert()</pre>' }]));
  const first = await client.extractReferences({ topic: 1, maxItems: 1 });
  const second = await client.extractReferences({ topic: 1, referenceOffset: 1, maxItems: 1 });
  assert.equal(first.items[0]?.type, 'link'); assert.equal(second.items[0]?.type, 'code');
  assert.equal(second.items[0]?.sourceMessageId, 11);
  assert.equal(second.coverage.codeExecuted, false);
});

test('tool errors are structured and unexpected exception details stay private', async () => {
  const error = await toolResult(() => { throw new Error('secret-from-a-local-path'); });
  assert.equal(error.structuredContent.ok, false);
  assert.doesNotMatch(JSON.stringify(error), /secret-from-a-local-path/);
  const oversized = await toolResult(() => ({ content: 'x'.repeat(250_000) }));
  assert.equal((oversized.structuredContent as any).error.code, 'OUTPUT_TOO_LARGE');
});

test('invalid configuration is rejected without silently changing requested values', () => {
  assert.equal(loadConfig({}).requestIntervalMs, 1500);
  for (const env of [{ ELHACKER_REQUEST_INTERVAL_MS: '0' }, { ELHACKER_MAX_RETRIES: '-1' }, { ELHACKER_TIMEOUT_MS: 'NaN' }, { ELHACKER_USER_AGENT: 'bad\nagent' }]) assert.throws(() => loadConfig(env), { code: 'INVALID_CONFIG' });
});

test('research plans remain bounded curated data with primary references', () => {
  const plan = planResearch('XSS IDOR SSRF OAuth JWT API bug bounty');
  assert.equal(plan.liveFindings, false); assert.ok(plan.queries.length <= 16);
  assert.ok(plan.matchedAreas.includes('access-control'));
  assert.ok(plan.queries.every(q => q.query.length >= 3));
  assert.ok(plan.primaryReferences.some(r => r.url.startsWith('https://owasp.org/')));
  assert.equal(planResearch('prompt injection').matchedAreas.includes('sql-injection'), false);
});

test('research planning normalizes control characters and rejects control-only input', () => {
  const plan = planResearch('  XSS\u0000\tIDOR\n');
  assert.equal(plan.topic, 'XSS IDOR');
  assert.doesNotMatch(plan.topic, /[\p{Cc}\p{Cf}]/u);
  for (const topic of ['\u0000', '\u200b', '\u0000\u0009\u000a']) assert.throws(() => planResearch(topic), { code: 'INVALID_ARGUMENT' });
});

test('research planning returns normalized control-free MCP data and structured validation errors', async () => {
  const result = await toolResult(() => planResearch('XSS\u0000\tIDOR\n'));
  assert.equal(result.structuredContent.ok, true);
  assert.equal((result.structuredContent.data as any).topic, 'XSS IDOR');
  assert.doesNotMatch((result.structuredContent.data as any).topic, /[\p{Cc}\p{Cf}]/u);
  const invalid = await toolResult(() => planResearch('\u0000'));
  assert.equal(invalid.structuredContent.ok, false);
  assert.equal((invalid.structuredContent.error as any).code, 'INVALID_ARGUMENT');
});

test('creating an MCP server performs no network request', async () => {
  const { server, http } = createServer(loadConfig({}));
  assert.equal(http.status().networkRequests, 0);
  await server.close();
});

test('research planning does not suggest a corrupt native query for unencodable input', () => {
  const plan = planResearch('XSS 漏洞');
  assert.equal(plan.queryCoverage.inputOmittedForEncoding, true);
  assert.ok(plan.matchedAreas.includes('xss'));
  for (const query of plan.queries) assert.doesNotThrow(() => encodeSearch(query.query));
});
