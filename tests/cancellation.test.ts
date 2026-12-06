import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { loadConfig, type Config } from '../src/config.js';
import { ForumHttpClient } from '../src/http.js';
import { ForumClient } from '../src/forum.js';
import { createServer } from '../src/server.js';
import { ForumError } from '../src/errors.js';

const config = (overrides: Partial<Config> = {}) => ({ ...loadConfig({}), requestIntervalMs: 0, maxRetries: 0, ...overrides });
const response = (html = '<title>Fixture</title><div class="post">source</div>') => new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
const fetcher = (callback: (url: URL, init?: RequestInit) => Promise<Response> | Response) => (async (input: string | URL | Request, init?: RequestInit) => callback(new URL(String(input)), init)) as typeof fetch;
const fails = (code: string, promise: Promise<unknown>) => assert.rejects(promise, (error: unknown) => error instanceof ForumError && error.code === code);
const tick = () => delay(0);
function gate<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }

test('pre-cancelled reads never use cached data or queue a network read', async () => {
  let calls = 0;
  const http = new ForumHttpClient(config(), fetcher(() => { calls++; return response(); }));
  await http.get('/');
  const controller = new AbortController(); controller.abort();
  await fails('CANCELLED', http.get('/', { signal: controller.signal }));
  assert.equal(calls, 1); assert.equal(http.status().inFlightRequests, 0);
});

test('queued cancellation removes work immediately and permits a fresh replacement', async () => {
  const hold = gate<Response>(); const paths: string[] = [];
  const http = new ForumHttpClient(config(), fetcher(url => { paths.push(url.pathname + url.search); return paths.length === 1 ? hold.promise : response(); }));
  const active = http.get('/'); await tick();
  const controller = new AbortController();
  const queued = http.get('/index.php?topic=1.0', { signal: controller.signal });
  const rejected = fails('CANCELLED', queued);
  assert.equal(http.status().queuedRequests, 1);
  controller.abort(); await rejected;
  assert.equal(http.status().queuedRequests, 0); assert.equal(http.status().inFlightRequests, 1);
  const replacement = http.get('/index.php?topic=1.0');
  hold.resolve(response()); await Promise.all([active, replacement]);
  assert.deepEqual(paths, ['/', '/index.php?topic=1.0']);
});

test('cancelling the last active caller aborts fetch and releases the queue', async () => {
  let upstreamSignal: AbortSignal | undefined;
  const entered = gate<void>();
  const http = new ForumHttpClient(config(), fetcher((url, init) => {
    if (url.pathname !== '/') return response();
    upstreamSignal = init?.signal as AbortSignal; entered.resolve();
    return new Promise<Response>((_, reject) => upstreamSignal!.addEventListener('abort', () => reject(upstreamSignal!.reason), { once: true }));
  }));
  const controller = new AbortController();
  const active = http.get('/', { signal: controller.signal });
  const rejected = fails('CANCELLED', active);
  await entered.promise;
  const queued = http.get('/index.php?topic=2.0');
  controller.abort(); await rejected;
  assert.equal(upstreamSignal?.aborted, true);
  assert.equal((await queued).html.includes('source'), true);
  assert.equal(http.status().inFlightRequests, 0);
});

test('one cancelled coalesced caller preserves the peer and shared upstream read', async () => {
  const hold = gate<Response>(); let upstreamSignal: AbortSignal | undefined; let calls = 0;
  const http = new ForumHttpClient(config(), fetcher((_, init) => { calls++; upstreamSignal = init?.signal as AbortSignal; return hold.promise; }));
  const firstController = new AbortController(); const secondController = new AbortController();
  const first = http.get('/', { signal: firstController.signal });
  const second = http.get('/', { signal: secondController.signal });
  const rejected = fails('CANCELLED', first);
  await tick(); firstController.abort(); await rejected;
  assert.equal(upstreamSignal?.aborted, false); assert.equal(http.status().inFlightRequests, 1);
  hold.resolve(response()); assert.ok((await second).html.includes('source'));
  assert.equal(calls, 1); assert.equal(http.status().deduplicatedRequests, 1);
});

test('body cancellation cancels a stalled stream and frees its reader', async () => {
  let cancelled = false; const entered = gate<void>();
  const stream = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new TextEncoder().encode('<html>')); entered.resolve(); }, cancel() { cancelled = true; } });
  const http = new ForumHttpClient(config(), fetcher(() => new Response(stream, { headers: { 'content-type': 'text/html' } })));
  const controller = new AbortController(); const pending = http.get('/', { signal: controller.signal });
  const rejected = fails('CANCELLED', pending);
  await entered.promise; await tick(); controller.abort(); await rejected; await tick();
  assert.equal(cancelled, true); assert.equal(stream.locked, false);
  assert.equal(http.status().inFlightRequests, 0);
});

test('late responses from a cancelled fetch have their body cancelled', async () => {
  const hold = gate<Response>(); let bodyCancelled = false;
  const http = new ForumHttpClient(config(), fetcher(() => hold.promise));
  const controller = new AbortController(); const pending = http.get('/', { signal: controller.signal });
  const rejected = fails('CANCELLED', pending);
  await tick(); controller.abort(); await rejected;
  hold.resolve(new Response(new ReadableStream({ cancel() { bodyCancelled = true; } }), { headers: { 'content-type': 'text/html' } }));
  await tick(); assert.equal(bodyCancelled, true); assert.equal(http.status().cacheEntries, 0);
});

test('one deadline includes time spent queued, pacing and retrying', async () => {
  const hold = gate<Response>(); let calls = 0;
  const http = new ForumHttpClient(config({ timeoutMs: 55 }), fetcher(() => { calls++; return hold.promise; }));
  const first = fails('TIMEOUT', http.get('/'));
  const second = fails('TIMEOUT', http.get('/index.php?topic=1.0'));
  await Promise.all([first, second]);
  assert.ok(calls <= 2); assert.equal(http.status().inFlightRequests, 0); assert.equal(http.status().queuedRequests, 0);

  let pacedCalls = 0;
  const paced = new ForumHttpClient(config({ timeoutMs: 35, requestIntervalMs: 500 }), fetcher(() => { pacedCalls++; return response(); }));
  await paced.get('/'); await fails('TIMEOUT', paced.get('/index.php?topic=2.0'));
  assert.equal(pacedCalls, 1);

  let retryCalls = 0;
  const retried = new ForumHttpClient(config({ timeoutMs: 35, maxRetries: 3 }), fetcher(() => { retryCalls++; return new Response('', { status: 503, headers: { 'content-type': 'text/html' } }); }));
  await fails('TIMEOUT', retried.get('/'));
  assert.equal(retryCalls, 1);
});

test('actual SDK cancellation reaches and aborts active downstream HTTP', async () => {
  let upstreamSignal: AbortSignal | undefined; const entered = gate<void>(); const aborted = gate<void>();
  const http = new ForumHttpClient(config(), fetcher((_, init) => {
    upstreamSignal = init?.signal as AbortSignal; entered.resolve();
    return new Promise<Response>((_, reject) => upstreamSignal!.addEventListener('abort', () => { aborted.resolve(); reject(upstreamSignal!.reason); }, { once: true }));
  }));
  const { server } = createServer(config(), { http });
  const [a, b] = InMemoryTransport.createLinkedPair(); const client = new Client({ name: 'cancellation-regression', version: '1' });
  await server.connect(b); await client.connect(a);
  try {
    const caller = new AbortController();
    const pending = client.callTool({ name: 'forum_status', arguments: {} }, undefined, { signal: caller.signal, timeout: 2000 });
    const rejected = assert.rejects(pending);
    await entered.promise; caller.abort(); await rejected;
    await aborted.promise; await tick();
    assert.equal(upstreamSignal?.aborted, true); assert.equal(http.status().inFlightRequests, 0); assert.equal(http.status().activeRequests, 0);
  } finally { await client.close(); await server.close(); }
});

test('actual SDK timeout removes queued work before its fetch starts', async () => {
  const hold = gate<Response>(); let calls = 0;
  const http = new ForumHttpClient(config(), fetcher(() => { calls++; return hold.promise; }));
  const blocker = http.get('/'); await tick();
  const { server } = createServer(config(), { http });
  const [a, b] = InMemoryTransport.createLinkedPair(); const client = new Client({ name: 'queued-cancellation-regression', version: '1' });
  await server.connect(b); await client.connect(a);
  try {
    await assert.rejects(client.callTool({ name: 'forum_status', arguments: {} }, undefined, { timeout: 35 }));
    await tick();
    assert.equal(http.status().queuedRequests, 0); assert.equal(http.status().inFlightRequests, 1); assert.equal(calls, 1);
    hold.resolve(response()); await blocker;
    assert.equal(calls, 1);
  } finally { hold.resolve(response()); await blocker; await client.close(); await server.close(); }
});

test('actual SDK timeout preserves another coalesced SDK caller', async () => {
  const hold = gate<Response>(); let upstreamSignal: AbortSignal | undefined; let calls = 0;
  const http = new ForumHttpClient(config(), fetcher((_, init) => { calls++; upstreamSignal = init?.signal as AbortSignal; return hold.promise; }));
  const { server } = createServer(config(), { http });
  const [a, b] = InMemoryTransport.createLinkedPair(); const client = new Client({ name: 'coalesced-cancellation-regression', version: '1' });
  await server.connect(b); await client.connect(a);
  try {
    const first = client.callTool({ name: 'forum_status', arguments: {} }, undefined, { timeout: 35 });
    const rejected = assert.rejects(first);
    const second = client.callTool({ name: 'forum_status', arguments: {} }, undefined, { timeout: 2000 });
    await rejected; await tick();
    assert.equal(upstreamSignal?.aborted, false); assert.equal(http.status().inFlightRequests, 1);
    hold.resolve(response('<title>Board</title><div>No hay temas</div>'));
    const reply = await second;
    assert.equal(reply.isError, undefined); assert.equal(calls, 1); assert.equal(http.status().inFlightRequests, 0);
  } finally { hold.resolve(response('<title>Board</title><div>No hay temas</div>')); await client.close(); await server.close(); }
});

test('batch shares one deadline and retains successful pages with explicit continuation', async () => {
  const base = 'https://foro.elhacker.net/nivel_web/test-t1.0.html';
  const html = `<title>Topic</title><table><tr><td><b>Researcher</b></td><td><table><tr><td><a href="${base};msg11#msg11">Title</a><div class="smalltext">en: 18 Octubre 2009, 23:13 pm</div></td></tr></table><div class="post">first page</div></td></tr></table>`;
  let calls = 0;
  const http = new ForumHttpClient(config(), fetcher((_, init) => {
    if (++calls === 1) return response(html);
    return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason), { once: true }));
  }));
  const forum = new ForumClient(http, 45);
  const result = await forum.readTopics({ topics: [1, 2, 3] });
  assert.equal(result.results[0]?.ok, true); assert.equal(result.results[1]?.error?.code, 'TIMEOUT');
  assert.equal(calls, 2); assert.equal(result.coverage.stoppedReason, 'TIMEOUT');
  assert.deepEqual(result.coverage.unattemptedInputs, [3]); assert.deepEqual(result.coverage.continuation?.arguments.topics, [2, 3]);
  assert.equal(result.coverage.completed, false); assert.equal(http.status().inFlightRequests, 0);
});
