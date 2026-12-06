import test from 'node:test';
import assert from 'node:assert/strict';
import { bodyWindow, ForumClient } from '../src/forum.js';
import { parseBody, type Body } from '../src/parser.js';
import { isTextBoundary, textPrefix } from '../src/text.js';
import { toolResult } from '../src/server.js';

const base = 'https://foro.elhacker.net/test-t1.0.html';
const body = (text = ''): Body => ({ text, codeBlocks: [], quotes: [], links: [], media: [], extractionTruncated: false });
const flatten = (value: ReturnType<typeof bodyWindow>) => value.text + value.codeBlocks.map(block => block.text).join('') + value.quotes.map(quote => quote.text).join('');
const clientFor = (html: string) => new ForumClient({ get: async () => ({ html, sourceUrl: base, fetchedAt: '2026-12-06T12:00:00Z', cacheHit: false, encoding: 'windows-1252' }), status: () => ({}) } as any);
const topic = (contents: string[]) => '<title>Test</title>' + contents.map((content, index) => `<table><tr><td><b>Author</b></td><td><table><tr><td><a href="${base};msg${index + 1}#msg${index + 1}">Test</a><div class="smalltext">en: 28 Mayo 2021, 08:27 am</div></td></tr></table><div class="post">${content}</div></td></tr></table>`).join('');

test('Unicode helpers retain source scalars within UTF-16 budgets', () => {
  assert.equal(textPrefix('x😀Z', 2), 'x');
  assert.equal(textPrefix('x😀Z', 3), 'x😀');
  assert.equal(textPrefix('😀', 1), '');
  assert.equal(isTextBoundary('x😀Z', 2), false);
  assert.equal(isTextBoundary('x😀Z', 3), true);
});

test('text/code/quotation continuations reconstruct exact Unicode without replacement', () => {
  const input = body('x'.repeat(99) + '😀Z');
  input.codeBlocks = [{ language: null, quoted: false, text: 'c'.repeat(98) + '🧪K' }];
  input.quotes = [{ attribution: 'a'.repeat(159) + '😀Z', text: 'q'.repeat(99) + '🚀END' }];
  const expected = input.text + input.codeBlocks[0]!.text + input.quotes[0]!.text;
  let start = 0, recovered = '';
  for (let count = 0; count < 20; count++) {
    const result = bodyWindow(input, 100, start);
    const chunk = flatten(result);
    assert.ok(chunk.isWellFormed());
    assert.ok(result.quotes.every(quote => quote.attribution.isWellFormed()));
    assert.equal(result.coverage.returnedContentCharacters, chunk.length);
    assert.ok(chunk.length <= 100);
    assert.ok(JSON.parse(JSON.stringify(result)).text.isWellFormed());
    recovered += chunk;
    if (result.coverage.nextContentOffset === null) break;
    assert.ok(result.coverage.nextContentOffset > start);
    start = result.coverage.nextContentOffset;
  }
  assert.equal(recovered, expected);
  assert.equal(bodyWindow(input, 100).coverage.nextContentOffset, 99);
  assert.equal(flatten(bodyWindow(input, 100, expected.length)), '');
  for (const start of [100, input.text.length + 99, input.text.length + input.codeBlocks[0]!.text.length + 100]) {
    assert.throws(() => bodyWindow(input, 100, start), { code: 'INVALID_ARGUMENT' });
  }
});

test('segment caps preserve astral code blocks across continuation windows', () => {
  const input = body('😀');
  input.codeBlocks = Array.from({ length: 45 }, () => ({ language: null, quoted: false, text: '😀' }));
  let start = 0, recovered = '';
  do {
    const value = bodyWindow(input, 100, start);
    assert.ok(flatten(value).isWellFormed());
    assert.ok(value.codeBlocks.length <= 20);
    recovered += flatten(value);
    if (value.coverage.nextContentOffset === null) break;
    assert.ok(value.coverage.nextContentOffset > start);
    start = value.coverage.nextContentOffset;
  } while (true);
  assert.equal(recovered, '😀'.repeat(46));
});

test('parser link labels and image descriptions are boundary-aware', () => {
  const text = 'x'.repeat(299) + '😀Z';
  const parsed = parseBody(`<a href="https://example.test">${text}</a><img src="https://example.test/a.png" alt="${text}">`, base);
  assert.equal(parsed.links[0]!.text, 'x'.repeat(299));
  assert.equal(parsed.media[0]!.alt, 'x'.repeat(299));
});

test('search snippet and per-code limits never split astral source text', async () => {
  const snippet = 'x'.repeat(99) + '😀Z';
  const html = `<title>Search</title><table><tr><td>icon</td><td>icon</td><td><div class="quoteheader"><a href="${base};msg1#msg1">Match</a></div><div class="quote">${snippet}</div></td><td>90%</td><td>Author</td><td>28 Mayo 2021, 08:27 am</td></tr></table>`;
  const result = await clientFor(html).search({ query: 'test', maxSnippetChars: 100 });
  assert.equal(result.results[0]!.snippet, 'x'.repeat(99));
  assert.equal(result.results[0]!.snippetTruncated, true);
  const references = await clientFor(topic([`<pre>${snippet}</pre>`])).extractReferences({ topic: 1, maxCodeChars: 100 });
  assert.equal(references.items[0]!.text, 'x'.repeat(99));
  assert.equal(references.items[0]!.truncated, true);
});

test('aggregate topic/reference budgets preserve scalars and count actual output units', async () => {
  const page = topic(['x'.repeat(49999) + '😀Z', 'y'.repeat(10000) + '🧪', '😀']);
  const messages = (await clientFor(page).readTopic({ topic: 1, maxContentChars: 50000 })).messages;
  assert.ok(messages.every(message => flatten(message.body).isWellFormed()));
  assert.equal(messages.reduce((sum, message) => sum + flatten(message.body).length, 0), 59999);
  const codes = [...Array(5).fill('c'.repeat(9999)), 'last😀Z'];
  const refs = await clientFor(topic([codes.map(code => '<pre>' + code + '</pre>').join('')])).extractReferences({ topic: 1, maxCodeChars: 10000, maxItems: 10 });
  assert.equal(refs.items.at(-1)!.text, 'last');
  assert.ok(refs.items.every(item => !item.text || item.text.isWellFormed()));
});

test('MCP results serialize scalar-safe windows and reject an offset within a pair', async () => {
  const client = clientFor(topic(['x'.repeat(99) + '😀Z']));
  const result = await toolResult(() => client.readPost({ topic: 1, maxContentChars: 100 }));
  assert.equal(result.structuredContent.ok, true);
  assert.ok(result.content[0]!.text.isWellFormed());
  const invalid = await toolResult(() => client.readPost({ topic: 1, contentOffset: 100 }));
  assert.equal(invalid.structuredContent.ok, false);
  assert.equal((invalid.structuredContent as any).error.code, 'INVALID_ARGUMENT');
});
