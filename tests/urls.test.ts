import test from 'node:test';
import assert from 'node:assert/strict';
import { boardPath, boardReference, encodeSearch, id, offset, publicLink, searchPath, topicIdFromLink, topicPath, topicReference } from '../src/urls.js';

test('numeric IDs normalize without allowing zero, fractions or overflowing values', () => {
  assert.equal(id('00083'), 83);
  for (const value of [0, -1, 1.5, NaN, Infinity, '83.0', '1;action=delete', 2_147_483_648]) assert.throws(() => id(value));
  assert.equal(offset(0), 0);
  assert.equal(offset(1_000_000), 1_000_000);
  for (const value of [-1, 0.5, NaN, 1_000_001]) assert.throws(() => offset(value));
});

test('board references accept ID, canonical SEO and legacy HTTP URLs but produce HTTPS reads', () => {
  assert.deepEqual(boardReference(83), { id: 83, offset: 0 });
  assert.deepEqual(boardReference('https://foro.elhacker.net/nivel_web-b83.45/'), { id: 83, offset: 45 });
  assert.deepEqual(boardReference('http://foro.elhacker.net/index.php?board=83.90'), { id: 83, offset: 90 });
  assert.equal(boardPath(83, 45), '/index.php?board=83.45');
});

test('topic references preserve explicit page offsets and exact message markers', () => {
  assert.deepEqual(topicReference('271199'), { id: 271199, offset: 0, messageId: null });
  assert.deepEqual(topicReference('https://foro.elhacker.net/nivel_web/example-t271199.40.html'), { id: 271199, offset: 40, messageId: null });
  assert.deepEqual(topicReference('https://foro.elhacker.net/nivel_web/example-t271199.0.html;msg1358140#msg1358140'), { id: 271199, offset: 0, messageId: 1358140 });
  assert.deepEqual(topicReference('https://foro.elhacker.net/index.php?topic=271199.msg1358140#msg1358140'), { id: 271199, offset: 0, messageId: 1358140 });
  assert.equal(topicPath(271199, 40), '/index.php?topic=271199.40');
  assert.equal(topicPath(271199, 0, 1358140), '/index.php?topic=271199.msg1358140');
});

test('topic and board inputs reject off-origin URLs, credentials, actions and local protocols', () => {
  const bad = [
    'https://evil.test/example-t271199.0.html',
    'https://foro.elhacker.net.evil.test/example-t271199.0.html',
    'https://user:secret@foro.elhacker.net/example-t271199.0.html',
    'https://foro.elhacker.net:444/example-t271199.0.html',
    'file:///tmp/example-t271199.0.html',
    'javascript:alert(1)',
    'https://foro.elhacker.net/index.php?topic=271199.0;action=remove',
    'https://foro.elhacker.net/index.php?topic=271199.0;PHPSESSID=secret',
    'https://foro.elhacker.net/index.php?topic=271199.0&url=https://evil.test',
  ];
  for (const value of bad) assert.throws(() => topicReference(value), value);
  assert.throws(() => boardReference('https://foro.elhacker.net/index.php?board=83.0;action=login'));
  assert.throws(() => boardReference('https://evil.test/nivel_web-b83.0/'));
  assert.equal(topicIdFromLink('https://evil.test/example-t271199.0.html'), null);
});

test('topic references reject conflicting markers, duplicate selectors and unsupported fragments', () => {
  const invalid = [
    '/index.php?topic=123.msg456#msg789',
    '/index.php?topic=123.0;topic=999.0',
    '/index.php?topic=123.0&topic=123.0',
    '/index.php?topic=123.msg456#anything',
    '/test-t123.0.html;msg456#msg789',
    '/test-t123.msg456.html;msg789#msg456',
    '/test-t123.msg456.html;msg456;msg456',
    '/test-t123.0.html?topic=123.0',
    '/test-t123.0.html?topic=999.0',
    '/test-t123.0.html#new',
  ];
  for (const path of invalid) assert.throws(() => topicReference('https://foro.elhacker.net' + path), { code: 'INVALID_URL' }, path);
  assert.deepEqual(topicReference('https://foro.elhacker.net/test-t123.msg456.html;msg456#msg456'), { id: 123, offset: 0, messageId: 456 });
  assert.deepEqual(topicReference('https://foro.elhacker.net/index.php?topic=123.0#msg456'), { id: 123, offset: 0, messageId: 456 });
  assert.deepEqual(topicReference('https://foro.elhacker.net/test-t123.0.html;msg0456#msg456'), { id: 123, offset: 0, messageId: 456 });
});

test('board references reject duplicate selectors, redundant friendly selectors and fragments', () => {
  const invalid = ['/index.php?board=83.0;board=7.0', '/index.php?board=83.0&board=83.0', '/nivel_web-b83.0/?board=7.0', '/nivel_web-b83.0/#msg456', '/index.php?board=83.0#anything'];
  for (const path of invalid) assert.throws(() => boardReference('https://foro.elhacker.net' + path), { code: 'INVALID_URL' }, path);
});

test('link extraction allows inert HTTP references but excludes credentials, script and control URLs', () => {
  assert.equal(publicLink('/nivel_web-b83.0/'), 'https://foro.elhacker.net/nivel_web-b83.0/');
  assert.equal(publicLink('https://owasp.org/test'), 'https://owasp.org/test');
  for (const value of ['javascript:alert(1)', 'data:text/html,hello', 'ftp://example.com/file', 'https://user:secret@example.com/', 'https://example.com/\nsecret']) assert.equal(publicLink(value), null);
  assert.equal(publicLink('x'.repeat(4097)), null);
});

test('legacy search encoder emits Windows-1252 percent bytes and NFC-normalized accents', () => {
  assert.equal(encodeSearch('programación'), 'programaci%F3n');
  assert.equal(encodeSearch('programacio\u0301n'), 'programaci%F3n');
  assert.equal(encodeSearch('señal € — “sí”'), 'se%F1al%20%80%20%97%20%93s%ED%94');
  assert.equal(encodeSearch('abc;action=delete&x=%'), 'abc%3Baction%3Ddelete%26x%3D%25');
  assert.throws(() => encodeSearch('łódź'), { code: 'UNSUPPORTED_QUERY_ENCODING' });
  assert.throws(() => encodeSearch('東京'), { code: 'UNSUPPORTED_QUERY_ENCODING' });
  assert.throws(() => encodeSearch('abc\u0000def'), { code: 'INVALID_ARGUMENT' });
});

test('search URL builds native filters and deduplicates board IDs without UTF-8 corruption', () => {
  const path = searchPath({ query: 'programación xss', boardIds: [83, 83, 7], start: 25, titleOnly: true, match: 'any', sort: 'newest', minAgeDays: 2, maxAgeDays: 365, author: 'José' });
  assert.match(path, /^\/index\.php\?action=search2;/);
  assert.match(path, /search=programaci%F3n%20xss/);
  assert.match(path, /searchtype=2/);
  assert.match(path, /userspec=Jos%E9/);
  assert.match(path, /sort=ID_MSG%7Cdesc/);
  assert.match(path, /start=25/);
  assert.match(path, /subject_only=1/);
  assert.match(path, /minage=2;maxage=365/);
  assert.equal((path.match(/brd\[83\]=83/g) ?? []).length, 1);
  assert.match(path, /brd\[7\]=7/);
});

test('invalid search bounds fail before producing a request URL', () => {
  const cases = [
    { query: 'xx' }, { query: 'x'.repeat(201) }, { query: 'xss', start: -1 },
    { query: 'xss', minAgeDays: 100, maxAgeDays: 1 }, { query: 'xss', maxAgeDays: 100000 },
    { query: 'xss', boardIds: [0] }, { query: 'xss', boardIds: Array(21).fill(83) },
    { query: 'xss', author: ' ' }, { query: 'xss', author: 'a'.repeat(81) },
  ];
  for (const options of cases) assert.throws(() => searchPath(options));
});
