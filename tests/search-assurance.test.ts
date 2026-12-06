import test from 'node:test';
import assert from 'node:assert/strict';
import { ForumClient } from '../src/forum.js';
import { planResearch, researchGuide } from '../src/research.js';

const base = 'https://foro.elhacker.net/';
const message = base + 'desarrollo_web/test-t510427.0.html;msg2243088#msg2243088';
const oldResult = `<title>Search</title><table><tr><td>icon</td><td>icon</td><td><div class="quoteheader"><a href="${message}">OAuth</a></div><div class="quote">Old source evidence</div></td><td>90%</td><td>Topic author</td><td>28 Mayo 2021, 08:27 am</td></tr></table>`;

test('ignored upstream age bounds stay explicit without pretending topic dates verify a reply', async () => {
  const calls: string[] = [];
  const client = new ForumClient({ get: async (path: string) => { calls.push(path); return { html: oldResult, sourceUrl: base + path, fetchedAt: '2026-12-06T12:00:00Z', cacheHit: false, encoding: 'windows-1252' }; }, status: () => ({}) } as any);
  const result = await client.search({ query: 'OAuth', boardIds: [7], author: '#!drvy', minAgeDays: 0, maxAgeDays: 1, sort: 'newest' });
  assert.equal(calls.length, 1);
  assert.match(calls[0]!, /minage=0;maxage=1/);
  assert.equal(result.requestedFilters.maxAgeDays, 1);
  assert.equal(result.results[0]!.messageId, 2243088);
  assert.equal(result.results[0]!.topicPublished.localDateTime, '2021-05-28T08:27:00');
  assert.equal(result.results[0]!.messagePublished, null);
  assert.equal(result.filterAssurance.nativeParametersSent, true);
  assert.equal(result.filterAssurance.upstreamApplicationVerified, false);
  assert.equal(result.filterAssurance.age.status, 'unverified');
  assert.equal(result.filterAssurance.age.knownUpstreamFailures, true);
  assert.equal(result.filterAssurance.age.topicOpeningDatesUsedForFiltering, false);
  assert.equal(result.filterAssurance.localPostFilteringApplied, false);
  assert.equal(result.warnings[0]!.code, 'UPSTREAM_AGE_FILTER_UNVERIFIED');
  assert.match(result.warnings[0]!.message, /read_post/);
});

test('empty search results do not certify effective age filtering either', async () => {
  const client = new ForumClient({ get: async () => ({ html: '<title>Search</title><div>No se encontraron resultados</div>', sourceUrl: base, fetchedAt: '2026-12-06T12:00:00Z', cacheHit: false, encoding: 'windows-1252' }), status: () => ({}) } as any);
  const result = await client.search({ query: 'OAuth' });
  assert.equal(result.results.length, 0);
  assert.equal(result.requestedFilters.maxAgeDays, 9999);
  assert.equal(result.filterAssurance.age.status, 'unverified');
  assert.equal(result.warnings.length, 1);
});

test('research guidance preserves upstream age-filter caveats for agents', () => {
  assert.match(researchGuide, /filterAssurance/);
  assert.ok(planResearch('OAuth').caveats.some(caveat => /ignored upstream/.test(caveat)));
});
