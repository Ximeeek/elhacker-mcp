import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTopic } from '../src/parser.js';

const url = 'https://foro.elhacker.net/desarrollo_web/test-t510427.0.html';
const annotation = '« Última modificación: 28 Mayo 2021, 08:30 am por #!drvy »';
const topic = (metadata: string) => `<title>OAuth</title><table><tr><td><b>#!drvy</b></td><td><table><tr><td><a href="${url};msg2243088#msg2243088">OAuth</a><div class="smalltext">« en: 28 Mayo 2021, 08:27 am »</div></td></tr></table><div class="post">Original source text</div></td></tr><tr>${metadata}</tr></table>`;

test('nested edit metadata is emitted once and excludes sibling online status', () => {
  const html = topic(`<td class="smalltext"><div class="smalltext"><i>${annotation}</i><span>En línea</span></div></td><td class="smalltext">En línea</td>`);
  const message = parseTopic(html, url, 510427).messages[0]!;
  assert.equal(message.modifiedRaw, annotation);
  assert.equal(message.published.localDateTime, '2021-05-28T08:27:00');
  assert.equal(message.published.timeZone, null);
  assert.equal(message.body.text, 'Original source text');
});

test('edit delimiters exclude presence text within one smalltext element', () => {
  const message = parseTopic(topic(`<td class="smalltext" id="modified_2243088">${annotation}<br>En línea</td>`), url, 510427).messages[0]!;
  assert.equal(message.modifiedRaw, annotation);
});

test('an edit without delimiters preserves the original displayed record', () => {
  const raw = 'Última modificación: 28 Mayo 2021, 08:30 am por #!drvy';
  const message = parseTopic(topic(`<td><div class="smalltext"><i>${raw}</i><span>En línea</span></div></td>`), url, 510427).messages[0]!;
  assert.equal(message.modifiedRaw, raw);
});

test('online status alone does not invent edit metadata', () => {
  const message = parseTopic(topic('<td class="smalltext"><div class="smalltext">En línea</div></td>'), url, 510427).messages[0]!;
  assert.equal(message.modifiedRaw, null);
});
