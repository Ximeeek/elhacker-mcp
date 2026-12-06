import { ForumError } from './errors.js';

export const ORIGIN = 'https://foro.elhacker.net';
export type TopicReference = { id: number; offset: number; messageId: number | null };
export function id(value: number | string, label = 'ID'): number {
  if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(Number(value)) || Number(value) < 1 || Number(value) > 2_147_483_647) {
    throw new ForumError('INVALID_ARGUMENT', label + ' must be a positive integer no greater than 2147483647.');
  }
  return Number(value);
}
export function offset(value: number, label = 'offset'): number {
  if (!Number.isInteger(value) || value < 0 || value > 1_000_000) throw new ForumError('INVALID_ARGUMENT', label + ' must be between 0 and 1000000.');
  return value;
}
function inputUrl(input: string): URL {
  let url: URL;
  try { url = new URL(input); } catch { throw new ForumError('INVALID_URL', 'Use a numeric ID or a public elhacker forum URL.'); }
  if (!['https:', 'http:'].includes(url.protocol) || url.hostname !== 'foro.elhacker.net' || url.port || url.username || url.password) throw new ForumError('INVALID_URL', 'Only public foro.elhacker.net URLs are accepted.');
  url.protocol = 'https:';
  return url;
}
function referenceQuery(url: URL, key: 'topic' | 'board'): URLSearchParams {
  const query = new URLSearchParams(url.search.slice(1).replace(/;/g, '&'));
  if ([...query.keys()].some(name => name !== key) || query.getAll(key).length > 1) throw new ForumError('INVALID_URL', 'Reference URLs cannot include duplicate selectors, actions, sessions or other query parameters.');
  if (url.pathname !== '/index.php' && query.size > 0) throw new ForumError('INVALID_URL', 'Friendly reference URLs cannot also contain a query selector.');
  return query;
}
export function topicReference(input: number | string): TopicReference {
  if (/^\d+$/.test(String(input))) return { id: id(input, 'topic'), offset: 0, messageId: null };
  const url = inputUrl(String(input));
  const query = referenceQuery(url, 'topic');
  const value = url.pathname === '/index.php' ? query.get('topic') : null;
  const match = value?.match(/^(\d+)\.(\d+|msg\d+)$/) ?? url.pathname.match(/-t(\d+)\.(\d+|msg\d+)\.html(?:;msg(\d+))?$/);
  if (!match) throw new ForumError('INVALID_URL', 'Expected an elhacker topic URL or numeric topic ID.');
  if (url.hash && !/^#msg\d+$/.test(url.hash)) throw new ForumError('INVALID_URL', 'Topic fragments must identify an exact message as #msgID.');
  const markers = [/^msg(\d+)$/.exec(match[2] ?? '')?.[1], match[3], /^#msg(\d+)$/.exec(url.hash)?.[1]].filter((marker): marker is string => marker !== undefined).map(marker => id(marker, 'message'));
  if (new Set(markers).size > 1) throw new ForumError('INVALID_URL', 'The topic URL contains conflicting exact message identifiers.');
  return { id: id(match[1]!, 'topic'), offset: /^\d+$/.test(match[2]!) ? offset(Number(match[2])) : 0, messageId: markers[0] ?? null };
}
export function boardReference(input: number | string): { id: number; offset: number } {
  if (/^\d+$/.test(String(input))) return { id: id(input, 'board'), offset: 0 };
  const url = inputUrl(String(input));
  const query = referenceQuery(url, 'board');
  if (url.hash) throw new ForumError('INVALID_URL', 'Board URLs cannot include fragments.');
  const match = url.pathname === '/index.php' ? query.get('board')?.match(/^(\d+)\.(\d+)$/) : url.pathname.match(/-b(\d+)\.(\d+)\/$/);
  if (!match) throw new ForumError('INVALID_URL', 'Expected an elhacker board URL or numeric board ID.');
  return { id: id(match[1]!, 'board'), offset: offset(Number(match[2])) };
}
export function topicPath(topic: number, start = 0, messageId?: number | null): string {
  return '/index.php?topic=' + id(topic) + '.' + (messageId ? 'msg' + id(messageId) : offset(start));
}
export const boardPath = (board: number, start = 0): string => '/index.php?board=' + id(board) + '.' + offset(start);
export function publicLink(raw: string | undefined, base = ORIGIN): string | null {
  if (!raw || raw.length > 4096 || /[\x00-\x1f\x7f]/.test(raw)) return null;
  try { const url = new URL(raw, base); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null; } catch { return null; }
}
export function topicIdFromLink(raw: string | undefined): number | null {
  try { return raw ? topicReference(raw).id : null; } catch { return null; }
}
export function boardIdFromLink(raw: string | undefined): number | null {
  try { return raw ? boardReference(raw).id : null; } catch { return null; }
}

// SMF's native search decodes percent bytes in its legacy Windows-1252 encoding.
const extra = new Map<number, number>([
  [0x20ac, 0x80], [0x201a, 0x82], [0x192, 0x83], [0x201e, 0x84], [0x2026, 0x85], [0x2020, 0x86], [0x2021, 0x87],
  [0x2c6, 0x88], [0x2030, 0x89], [0x160, 0x8a], [0x2039, 0x8b], [0x152, 0x8c], [0x17d, 0x8e], [0x2018, 0x91],
  [0x2019, 0x92], [0x201c, 0x93], [0x201d, 0x94], [0x2022, 0x95], [0x2013, 0x96], [0x2014, 0x97], [0x2dc, 0x98],
  [0x2122, 0x99], [0x161, 0x9a], [0x203a, 0x9b], [0x153, 0x9c], [0x17e, 0x9e], [0x178, 0x9f],
]);
export function encodeSearch(value: string): string {
  let result = '';
  for (const character of value.normalize('NFC')) {
    const cp = character.codePointAt(0)!;
    const byte = cp < 0x80 || cp >= 0xa0 && cp <= 0xff ? cp : extra.get(cp);
    if (byte === undefined) throw new ForumError('UNSUPPORTED_QUERY_ENCODING', 'Native forum search uses Windows-1252. Use Spanish/English terms; characters outside this encoding cannot be searched without corruption.');
    if (byte < 32 || byte === 127) throw new ForumError('INVALID_ARGUMENT', 'Search terms cannot contain control characters.');
    result += /^[A-Za-z0-9_.~-]$/.test(character) ? character : '%' + byte.toString(16).toUpperCase().padStart(2, '0');
  }
  return result;
}
export type SearchOptions = { query: string; boardIds?: number[]; start?: number; titleOnly?: boolean; match?: 'all' | 'any'; sort?: 'relevance' | 'newest' | 'oldest' | 'most_replies'; minAgeDays?: number; maxAgeDays?: number; author?: string };
export function searchPath(options: SearchOptions): string {
  const query = options.query.trim();
  if (query.length < 3 || query.length > 200) throw new ForumError('INVALID_ARGUMENT', 'Native search query must contain 3–200 characters.');
  const minAge = options.minAgeDays ?? 0, maxAge = options.maxAgeDays ?? 9999;
  if (![minAge, maxAge].every(n => Number.isInteger(n) && n >= 0 && n <= 99999) || minAge > maxAge) throw new ForumError('INVALID_ARGUMENT', 'Age filters must satisfy 0 <= minAgeDays <= maxAgeDays <= 99999.');
  const sorts = { relevance: 'relevance|desc', newest: 'ID_MSG|desc', oldest: 'ID_MSG|asc', most_replies: 'numReplies|desc' };
  const sort = sorts[options.sort ?? 'relevance'];
  if (!sort) throw new ForumError('INVALID_ARGUMENT', 'Unknown native search sort.');
  if (options.match !== undefined && !['all', 'any'].includes(options.match)) throw new ForumError('INVALID_ARGUMENT', 'Unknown search match mode.');
  if ((options.boardIds?.length ?? 0) > 20) throw new ForumError('INVALID_ARGUMENT', 'At most 20 board filters are allowed.');
  const author = options.author ?? '*';
  if (!author.trim() || author.length > 80) throw new ForumError('INVALID_ARGUMENT', 'Author filter must contain 1–80 characters.');
  const pairs: [string, string][] = [['action', 'search2'], ['search', query], ['advanced', '1'], ['searchtype', options.match === 'any' ? '2' : '1'], ['userspec', author], ['minage', String(minAge)], ['maxage', String(maxAge)], ['sort', sort], ['start', String(offset(options.start ?? 0))]];
  if (options.titleOnly) pairs.push(['subject_only', '1']);
  for (const board of new Set(options.boardIds)) pairs.push(['brd[' + id(board, 'board') + ']', String(board)]);
  return '/index.php?' + pairs.map(([key, value]) => key + '=' + encodeSearch(value)).join(';');
}
