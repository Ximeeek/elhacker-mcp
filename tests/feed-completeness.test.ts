import test from 'node:test';
import assert from 'node:assert/strict';
import { ForumClient } from '../src/forum.js';
import { parseFeed } from '../src/parser.js';

const url = 'https://foro.elhacker.net/nivel_web/test-t507362.0.html;msg2285838#msg2285838';
const feed = (text: string, link = url) => `<rss version="2.0"><channel><item><title>Original source</title><link>${link.replaceAll('&', '&amp;')}</link><description><![CDATA[<p>${text}</p>]]></description></item></channel></rss>`;

test('RSS completeness is unknown even without a visible abbreviation marker', () => {
  const result = parseFeed(feed('A short source excerpt'));
  const item = result.items[0]!;
  assert.equal(item.sourceBody.kind, 'rss_excerpt');
  assert.equal(item.sourceBody.complete, null);
  assert.equal(item.sourceBody.completeness, 'unknown');
  assert.equal(item.sourceBody.localWindowScope, 'received_rss_description');
  assert.deepEqual(item.sourceBody.recovery, { tool: 'read_post', arguments: { topic: 507362, messageId: 2285838 }, exactMessage: true });
  assert.equal(result.coverage.sourceBodiesMayBeAbbreviated, true);
});

test('RSS exact recovery supports query message selectors and labels missing targets', () => {
  const exact = parseFeed(feed('excerpt', 'https://foro.elhacker.net/index.php?topic=507362.msg2285838#msg2285838')).items[0]!;
  assert.equal(exact.messageId, 2285838);
  assert.deepEqual(exact.sourceBody.recovery.arguments, { topic: 507362, messageId: 2285838 });
  const ordinaryUrl = 'https://foro.elhacker.net/index.php?topic=507362.0';
  const ordinary = parseFeed(feed('excerpt', ordinaryUrl)).items[0]!;
  assert.equal(ordinary.sourceBody.recovery.exactMessage, false);
  assert.deepEqual(ordinary.sourceBody.recovery.arguments, { topic: ordinaryUrl });
});

test('source excerpt completeness remains separate from local windows without extra fetches', async () => {
  let calls = 0;
  const client = new ForumClient({ get: async () => { calls++; return { html: feed('x'.repeat(2022)), sourceUrl: url, fetchedAt: '2026-12-06T12:00:00Z', cacheHit: false, encoding: 'windows-1252' }; }, status: () => ({}) } as any);
  const completeWindow = await client.recentPosts({ boardId: 83, limit: 30, maxContentChars: 10000 });
  assert.equal(completeWindow.contentTruncated, false);
  assert.equal(completeWindow.items[0]!.body.coverage.contentTruncated, false);
  assert.equal(completeWindow.items[0]!.body.coverage.nextContentOffset, null);
  assert.equal(completeWindow.items[0]!.sourceBody.complete, null);
  assert.equal(calls, 1);
  const clippedWindow = await client.recentPosts({ maxContentChars: 100 });
  assert.equal(clippedWindow.contentTruncated, true);
  assert.equal(clippedWindow.items[0]!.body.coverage.nextContentOffset, 100);
  assert.equal(clippedWindow.items[0]!.sourceBody.complete, null);
});
