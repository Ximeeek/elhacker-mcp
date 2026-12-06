import test from 'node:test';
import assert from 'node:assert/strict';
import { forumDate, parseBody, parseBoard, parseBoards, parseFeed, parseSearch, parseTopic } from '../src/parser.js';

const origin = 'https://foro.elhacker.net';
const topic = origin + '/nivel_web/synthetic-t271199.0.html';
const profile = origin + '/profiles/testauthor-u100.html';
function shell(content: string, title = 'Synthetic test topic'): string { return '<!doctype html><html><head><title>' + title + '</title></head><body>' + content + '</body></html>'; }
function message(messageId: number, ordinal: number, html = 'Synthetic message body'): string {
  const stamp = ordinal ? 'Respuesta #' + ordinal + ' en:' : 'en:';
  return `<table><tr><td><b><a href="${profile}">Researcher</a></b><div>signature outside message body</div></td><td><table><tr><td><a href="${topic};msg${messageId}#msg${messageId}"><img src="icon.gif"></a></td><td><b><a href="${topic};msg${messageId}#msg${messageId}">Synthetic message ${ordinal}</a></b><div class="smalltext">« ${stamp} 18 Octubre 2009, 23:13 pm »</div></td></tr></table><div class="post">${html}</div></td></tr><tr><td><div class="smalltext">« Última modificación: 19 Octubre 2009 »</div></td></tr></table>`;
}
function navigation(kind: 'topic' | 'board' | 'search', current: number, pages: number[]): string {
  return '<div>Páginas: [<b>' + current + '</b>] ' + pages.map(p => '<a class="navPages" href="' + (kind === 'topic' ? origin + '/nivel_web/synthetic-t271199.' + (p - 1) * 10 + '.html' : kind === 'board' ? origin + '/nivel_web-b83.' + (p - 1) * 45 + '/' : origin + '/index.php?action=search2;search=xss;start=' + (p - 1) * 25) + '">' + p + '</a>').join(' ') + '</div>';
}
function boardRow(topicId = 507362): string {
  const url = origin + '/nivel_web/synthetic-t' + topicId + '.0.html';
  return `<tr><td><img src="normal_post_sticky.gif"></td><td><img src="xx.gif"></td><td><a href="${url}">Synthetic XSS topic</a></td><td><a href="${profile}">Researcher</a></td><td>8</td><td>57,477</td><td><a href="${url};msg2285838#new"><img alt="Último mensaje"></a><span class="smalltext">13 Diciembre 2025, 22:23 pm<br>por <a href="${profile}">Researcher</a></span></td></tr>`;
}
function searchRow(snippet = 'Synthetic matching XSS excerpt'): string {
  const url = origin + '/buscador-t271199.0.html';
  return `<tr><td>icon</td><td>icon</td><td><a href="${url}">Synthetic XSS</a><div class="smalltext">en <a href="${origin}/nivel_web-b83.0/">Nivel Web</a></div><div class="quoteheader"><a href="${url};msg1330367#msg1330367">Synthetic XSS</a> por <a href="${profile}">Researcher</a></div><div class="quote">${snippet}</div></td><td>95%</td><td><a href="${profile}">Researcher</a></td><td>18 Octubre 2009, 23:13 pm</td></tr>`;
}

test('forum dates preserve raw Spanish stamp and never invent a timezone', () => {
  const date = forumDate('« Respuesta #40 en: 18 Octubre 2009, 23:13 pm »');
  assert.equal(date.raw, '18 Octubre 2009, 23:13 pm');
  assert.equal(date.localDateTime, '2009-10-18T23:13:00');
  assert.equal(date.timeZone, null);
  assert.equal(forumDate('Hoy a las 10:00').localDateTime, null);
  assert.equal(forumDate('18 Nunca 2009, 10:00').localDateTime, null);
  assert.equal(forumDate('18 Octubre 2009, 99:00').localDateTime, null);
});

test('topic IDs come from native header permalinks while div.post has no ID', () => {
  const html = shell('<span class="nav"><a href="' + origin + '/nivel_web-b83.0/">Nivel Web</a></span>' + message(1330367, 0) + message(1344063, 1));
  const result = parseTopic(html, topic, 271199);
  assert.deepEqual(result.messages.map(m => m.id), [1330367, 1344063]);
  assert.deepEqual(result.messages.map(m => m.ordinal), [0, 1]);
  assert.equal(result.messages[0]?.author.name, 'Researcher');
  assert.equal(result.messages[0]?.body.text, 'Synthetic message body');
  assert.doesNotMatch(result.messages[0]!.body.text, /signature/);
  assert.equal(result.messages[0]?.published.localDateTime, '2009-10-18T23:13:00');
  assert.match(result.messages[0]!.modifiedRaw!, /Última modificación/);
  assert.equal(result.board.id, 83);
  assert.equal(result.coverage.originalMessageIncluded, true);
  assert.equal(result.coverage.completeTopic, true);
  assert.equal(result.coverage.replyParentsKnown, false);
});

test('specific-message page position comes from native navigation and reply ordinal, not misleading .0 URL', () => {
  const html = shell(navigation('topic', 5, [1, 2, 3, 4]) + message(1358140, 40) + message(1358146, 41));
  const result = parseTopic(html, topic + ';msg1358140', 271199, 0);
  assert.equal(result.pagination.offset, 40);
  assert.equal(result.pagination.currentPage, 5);
  assert.equal(result.pagination.lastPage, 5);
  assert.equal(result.pagination.previousOffset, 30);
  assert.equal(result.pagination.nextOffset, null);
  assert.equal(result.coverage.originalMessageIncluded, false);
  assert.equal(result.coverage.completeTopic, false);
});

test('intermediate topic page exposes native continuation, preserving flat reply order', () => {
  const result = parseTopic(shell(navigation('topic', 2, [1, 3, 4, 5]) + message(1358000, 10) + message(1358001, 11)), topic, 271199, 10);
  assert.equal(result.pagination.nextOffset, 20);
  assert.equal(result.pagination.hasMore, true);
  assert.equal(result.coverage.threadModel, 'flat_chronological');
  assert.deepEqual(result.messages.map(m => m.ordinal), [10, 11]);
});

test('topic parser rejects wrong-topic bodies, missing messages and public error shells', () => {
  assert.throws(() => parseTopic(shell(message(1330367, 0)), topic, 42), { code: 'PARSE_ERROR' });
  assert.throws(() => parseTopic(shell('<div>Loading…</div>'), topic, 271199), { code: 'PARSE_ERROR' });
  assert.throws(() => parseTopic(shell('<div class="error">El tema no existe</div>', 'Un error ha ocurrido'), topic, 271199), { code: 'NOT_FOUND' });
});

test('body extraction separates quoted claims/code and ignores active markup', () => {
  const body = parseBody('<p>Own response</p><script>danger()</script><iframe src="https://evil.test"></iframe><div class="quoteheader">Cita de: Earlier author</div><div class="quote">Quoted statement</div><pre class="javascript geshi">const x = &quot;inert&quot;;<br>return x;</pre><p>Conclusion</p><a href="javascript:alert(1)">bad scheme</a><a href="https://owasp.org/">Reference</a><a href="https://owasp.org/">Duplicate</a><img src="https://example.test/image.png" alt="Screenshot">', topic);
  assert.match(body.text, /Own response/);
  assert.match(body.text, /\[quote 1\]/);
  assert.match(body.text, /\[code block 1\]/);
  assert.doesNotMatch(body.text, /danger\(\)|Quoted statement|const x/);
  assert.equal(body.quotes[0]?.attribution, 'Cita de: Earlier author');
  assert.equal(body.quotes[0]?.text, 'Quoted statement');
  assert.equal(body.codeBlocks[0]?.language, 'javascript');
  assert.equal(body.codeBlocks[0]?.text, 'const x = "inert";\nreturn x;');
  assert.deepEqual(body.links.map(l => l.url), ['https://owasp.org/']);
  assert.deepEqual(body.media, [{ url: 'https://example.test/image.png', alt: 'Screenshot' }]);
});

test('code indentation survives GeSHi numbered line markup', () => {
  const body = parseBody('<pre class="python geshi"><ol><li><div>if ready:</div></li><li><div>    run()</div></li></ol></pre>', topic);
  assert.equal(body.codeBlocks[0]?.text, 'if ready:\n    run()');
});

test('bounded body extraction reports omitted references instead of claiming completeness', () => {
  const body = parseBody(Array.from({ length: 205 }, (_, i) => '<a href="https://example.test/' + i + '">ref</a>').join(''), topic);
  assert.equal(body.links.length, 200);
  assert.equal(body.extractionTruncated, true);
});

test('board rows exclude unrelated featured-topic banners and preserve index date semantics', () => {
  const html = shell('<div>Tema destacado: <a href="' + origin + '/random/featured-t999.0.html">Unrelated featured topic</a></div>' + navigation('board', 1, [2, 3]) + '<table>' + boardRow() + boardRow() + '</table>', 'Nivel Web');
  const result = parseBoard(html, origin + '/nivel_web-b83.0/');
  assert.equal(result.topics.length, 1);
  assert.equal(result.topics[0]?.id, 507362);
  assert.equal(result.topics[0]?.views, 57477);
  assert.equal(result.topics[0]?.replies, 8);
  assert.equal(result.topics[0]?.pinned, true);
  assert.equal(result.topics[0]?.lastPost.date.localDateTime, '2025-12-13T22:23:00');
  assert.match(result.countSemantics, /not the original publication date/);
  assert.equal(result.pagination.nextOffset, 45);
});

test('board parser rejects empty HTML shells but accepts native explicitly empty board', () => {
  assert.throws(() => parseBoard(shell(''), origin + '/nivel_web-b83.0/'), { code: 'PARSE_ERROR' });
  assert.equal(parseBoard(shell('No hay temas'), origin + '/nivel_web-b83.0/').topics.length, 0);
});

test('board discovery uses full jump-list hierarchy and only native board options', () => {
  const html = shell('<a href="' + origin + '/featured-b999.0/">Irrelevant banner</a><select name="jumpto"><option value="#2">Seguridad Informática</option><option value="?board=44.0"> =&gt; Hacking</option><option value="?board=32.0"> ===&gt; Bugs y Exploits</option><option value="?board=83.0"> =====&gt; Nivel Web</option><option value="?action=logout">Logout</option></select>');
  const boards = parseBoards(html);
  assert.deepEqual(boards.map(b => [b.id, b.name, b.depth]), [[44, 'Hacking', 0], [32, 'Bugs y Exploits', 1], [83, 'Nivel Web', 2]]);
  assert.ok(boards.every(b => b.category === 'Seguridad Informática'));
  assert.throws(() => parseBoards(shell('No board jump-list')), { code: 'PARSE_ERROR' });
});

test('search result rows preserve matching message source, board, date and snippet-only semantics', () => {
  const result = parseSearch(shell(navigation('search', 1, [2, 3]) + '<table>' + searchRow() + '</table>', 'Resultados de la búsqueda'), origin + '/index.php?action=search2;search=xss');
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0]?.topicId, 271199);
  assert.equal(result.results[0]?.messageId, 1330367);
  assert.equal(result.results[0]?.board.id, 83);
  assert.equal(result.results[0]?.author.name, 'Researcher');
  assert.equal(result.results[0]?.snippetOnly, true);
  assert.match(result.results[0]!.messageUrl!, /;msg1330367#msg1330367$/);
  assert.equal(result.pagination.nextOffset, 25);
  assert.equal(result.coverage.totalMatches, null);
  assert.equal(result.coverage.exhaustive, false);
});

test('title-only matches remain search results when the backend omits the snippet div', () => {
  const withoutSnippet = searchRow().replace(/<div class="quote">[^<]*<\/div>/, '');
  const result = parseSearch(shell('<table>' + withoutSnippet + '</table>', 'Resultados de la búsqueda'), origin + '/index.php?action=search2;search=xss');
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0]?.messageId, 1330367);
  assert.equal(result.results[0]?.snippet, '');
  assert.equal(result.noResults, false);
});

test('no-match words quoted inside a legitimate search result do not label it an empty search', () => {
  const result = parseSearch(shell('<table>' + searchRow('A page can say No se encontraron resultados while discussing search behavior.') + '</table>', 'Resultados de la búsqueda'), origin + '/index.php?action=search2;search=xss');
  assert.equal(result.results.length, 1);
  assert.equal(result.noResults, false);
});

test('search explicitly distinguishes native no-match responses from access or markup failure', () => {
  const noMatches = parseSearch(shell('<div>No se encontraron resultados</div>', 'Resultados de la búsqueda'), origin + '/index.php?action=search2;search=unique');
  assert.equal(noMatches.noResults, true);
  assert.deepEqual(noMatches.results, []);
  assert.throws(() => parseSearch(shell('<div>Debes esperar antes de realizar otra búsqueda</div>'), origin), { code: 'SEARCH_UNAVAILABLE' });
  assert.throws(() => parseSearch(shell('<div>Login form</div>', 'Ingresar'), origin), { code: 'UPSTREAM_PAGE_ERROR' });
});

test('RSS preserves exact post URL and timezone-bearing timestamp without fetching links', () => {
  const xml = '<?xml version="1.0"?><rss version="2.0"><channel><title>Feed</title><item><title><![CDATA[Synthetic XSS &amp; report]]></title><link>' + topic + ';msg1330367#msg1330367</link><pubDate>Mon, 20 Oct 2025 10:00:00 +0200</pubDate><description><![CDATA[<p>Feed body</p><a href="https://owasp.org/">Reference</a>]]></description></item></channel></rss>';
  const result = parseFeed(xml);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0]?.topicId, 271199);
  assert.equal(result.items[0]?.messageId, 1330367);
  assert.equal(result.items[0]?.publishedAt, '2025-10-20T08:00:00.000Z');
  assert.match(result.items[0]!.body.text, /Feed body/);
  assert.equal(result.coverage.recentWindowOnly, true);
  assert.throws(() => parseFeed(shell('<div>HTML shell</div>')), { code: 'PARSE_ERROR' });
});
