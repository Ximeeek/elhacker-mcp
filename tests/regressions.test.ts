import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBoard, parseSearch, parseBody } from '../src/parser.js';

test('native board offsets adapt to a changed page size rather than skipping with a fixed45', () => {
  const html = '<title>Board</title><div>Páginas: [<b>1</b>] <a class="navPages" href="https://foro.elhacker.net/nivel_web-b83.60/">2</a><a class="navPages" href="https://foro.elhacker.net/nivel_web-b83.120/">3</a></div><div>No hay temas</div>';
  const result = parseBoard(html, 'https://foro.elhacker.net/nivel_web-b83.0/');
  assert.equal(result.pagination.nextOffset, 60); assert.equal(result.pagination.pageSize, 60);
  assert.equal(result.pagination.pageSizeSource, 'native_links');
});

test('search dates and topic author are never assigned to a matched reply author', () => {
  const url = 'https://foro.elhacker.net/nivel_web/sample-t507362.0.html';
  const html = `<title>Resultados de la búsqueda</title><table><tr><td>icon</td><td>icon</td><td><div class="quoteheader"><a href="${url};msg2282267#msg2282267">A later reply</a> por <a href="https://foro.elhacker.net/profiles/replier-u200.html">Reply author</a></div><div class="quote">excerpt</div></td><td>90%</td><td><a href="https://foro.elhacker.net/profiles/original-u100.html">Original author</a></td><td>19 Octubre 2020, 03:19 am</td></tr></table>`;
  const result = parseSearch(html, 'https://foro.elhacker.net/index.php?action=search2;search=xss').results[0]!;
  assert.equal(result.author.name, 'Reply author'); assert.equal(result.topicAuthor.name, 'Original author');
  assert.equal(result.topicPublished.localDateTime, '2020-10-19T03:19:00');
  assert.equal(result.messagePublished, null); assert.equal('published' in result, false);
});

test('GeSHi syntax documentation does not crowd genuine author reference links', () => {
  const body = parseBody('<pre class="html4strict geshi"><a href="http://december.com/tag/a">&lt;a&gt;</a></pre><a href="https://owasp.org/">reference</a>', 'https://foro.elhacker.net/');
  assert.equal(body.codeBlocks[0]?.text, '<a>'); assert.deepEqual(body.links.map(l => l.url), ['https://owasp.org/']);
});

test('code quoted from another message retains quoted provenance', () => {
  const body = parseBody('<div class="quoteheader">Earlier author</div><div class="quote"><pre>quoted()</pre></div><pre>own()</pre>', 'https://foro.elhacker.net/');
  assert.deepEqual(body.codeBlocks.map(c => c.quoted), [true, false]);
});
