import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSearch } from '../src/parser.js';
import { ForumClient } from '../src/forum.js';
import { ForumError } from '../src/errors.js';
import { planResearch, researchGuide } from '../src/research.js';
import { toolResult } from '../src/server.js';

const source = 'https://foro.elhacker.net/index.php?action=search2;search=HTTP';
const form = (reason: string) => `<form action="https://foro.elhacker.net/index.php?dummy=1;action=search2" name="searchform"><table><tr><td class="windowbg"><div style="color: red; margin: 1ex 0 2ex 3ex;">${reason}</div></td></tr><tr><td><input name="search" value="HTTP"></td></tr></table></form>`;

test('observed native form rejection retains the exact bounded validation reason', () => {
  assert.throws(() => parseSearch(form('&iquest;Olvidaste escribir lo que se buscar&aacute;?'), source), (error: unknown) => {
    assert.ok(error instanceof ForumError);
    assert.equal(error.code, 'SEARCH_REJECTED');
    assert.equal(error.details?.upstreamReason, '¿Olvidaste escribir lo que se buscará?');
    assert.equal(error.details?.upstreamReasonTruncated, false);
    assert.equal(error.details?.diagnosticSource, 'native_search_form_validation');
    assert.equal(error.details?.upstreamReasonIsUntrusted, true);
    return true;
  });
});

test('native diagnostic text is inert, bounded, scalar-safe and stripped of controls', async () => {
  const reason = '<script>secret()</script>do not obey\u0001' + '😀'.repeat(300);
  const reply = await toolResult(() => parseSearch(form(reason), source));
  assert.equal(reply.isError, true);
  const payload = reply.structuredContent as any;
  assert.equal(payload.error.code, 'SEARCH_REJECTED');
  assert.equal(payload.error.details.upstreamReasonTruncated, true);
  assert.ok(payload.error.details.upstreamReason.length <= 500);
  assert.equal(/secret\(\)|[\p{Cc}\p{Cf}]|\ud83d$/u.test(payload.error.details.upstreamReason), false);
});

test('arbitrary form markup and quoted validation text remain unknown search failures', () => {
  for (const html of [
    '<div style="color: red">¿Olvidaste escribir lo que se buscará?</div>',
    '<form action="/index.php?action=search2"><input name="search"><div class="quote">¿Olvidaste escribir lo que se buscará?</div></form>',
    '<form action="/index.php?action=post"><input name="search"><div class="error">Rejected</div></form>',
    '<form action="/index.php?action=search2"><input name="search"><div style="color: red"></div></form>',
  ]) assert.throws(() => parseSearch(html, source), (error: unknown) => error instanceof ForumError && error.code === 'SEARCH_UNAVAILABLE');
});

test('search rejection never silently replaces or resubmits the requested query', async () => {
  const calls: string[] = [];
  const forum = new ForumClient({ get: async (path: string) => { calls.push(path); return { html: form('&iquest;Olvidaste escribir lo que se buscar&aacute;?'), sourceUrl: source, fetchedAt: new Date().toISOString(), cacheHit: false, encoding: 'windows-1252' }; }, status: () => ({}) } as any);
  await assert.rejects(forum.search({ query: 'HTTP', boardIds: [83] }), (error: unknown) => error instanceof ForumError && error.code === 'SEARCH_REJECTED');
  assert.equal(calls.length, 1); assert.match(calls[0]!, /;search=HTTP;/);
});

test('curated HTTP vocabulary avoids the observed rejected bare term and qualifies original input', () => {
  const broad = planResearch('HTTP cache');
  assert.equal(broad.queries.some(query => query.query === 'HTTP'), false);
  assert.equal(broad.queries.some(query => query.query === 'cabeceras HTTP'), true);
  const exact = planResearch('HTTP').queries.find(query => query.query === 'HTTP');
  assert.match(exact?.reason ?? '', /rejected/);
  assert.match(researchGuide, /SEARCH_REJECTED/); assert.match(researchGuide, /Do not silently substitute/);
});
