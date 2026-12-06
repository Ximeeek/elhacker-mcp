import { load, type CheerioAPI, type Cheerio } from 'cheerio';
import type { AnyNode } from 'domhandler';
import { ForumError } from './errors.js';
import { textPrefix } from './text.js';
import { ORIGIN, boardIdFromLink, publicLink, topicIdFromLink, topicPath, topicReference } from './urls.js';

type Selection = Cheerio<AnyNode>;
export const clean = (text: string): string => text.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
export type ForumDate = { raw: string; localDateTime: string | null; timeZone: null };
const months = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export function forumDate(text: string): ForumDate {
  const raw = clean(text).replace(/^«\s*(?:Respuesta\s*#\d+\s*)?en:\s*/i, '').replace(/\s*»$/, '');
  const m = /\b(\d{1,2})\s+(\p{L}+)\s+(\d{4}),\s*(\d{1,2}):(\d{2})(?::(\d{2}))?/iu.exec(raw);
  const month = months.indexOf(m?.[2]?.toLowerCase() ?? '') + 1;
  const valid = m && month && Number(m[1]) >= 1 && Number(m[1]) <= 31 && Number(m[4]) <= 23 && Number(m[5]) <= 59;
  const pad = (s: string | number) => String(s).padStart(2, '0');
  return { raw, localDateTime: valid ? `${m[3]}-${pad(month)}-${pad(m[1]!)}T${pad(m[4]!)}:${m[5]}:${m[6] ?? '00'}` : null, timeZone: null };
}
function plain($: CheerioAPI, root: Selection, preserveSpaces = false): string {
  const copy = root.clone();
  copy.find('script,style,noscript,iframe,object,embed,form,input,button').remove();
  copy.find('br').replaceWith('\n');
  copy.find('p,div,li,ul,ol,tr,pre,blockquote,h1,h2,h3,h4,hr').each((_, e) => { $(e).append('\n'); });
  copy.find('td,th').each((_, e) => { $(e).append(' '); });
  const value = copy.text().replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
  if (preserveSpaces) return value.replace(/^\n+|\n+$/g, '');
  return value.split('\n').map(s => s.replace(/[\t ]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
export type Body = { text: string; codeBlocks: { language: string | null; text: string; quoted: boolean }[]; quotes: { attribution: string; text: string }[]; links: { url: string; text: string }[]; media: { url: string; alt: string }[]; extractionTruncated: boolean };
export function parseBody(html: string, base: string): Body {
  const $ = load('<section id="body-root">' + html + '</section>');
  const root = $('#body-root');
  root.find('script,style,noscript,iframe,object,embed,form').remove();
  const links = new Map<string, { url: string; text: string }>();
  root.find('a[href]').each((_, e) => { if ($(e).parents('pre.geshi').length) return; const url = publicLink($(e).attr('href'), base); if (url && !links.has(url)) links.set(url, { url, text: textPrefix(clean($(e).text()), 300) }); });
  const media = new Map<string, { url: string; alt: string }>();
  root.find('img[src]').each((_, e) => { const url = publicLink($(e).attr('src'), base); if (url) media.set(url, { url, alt: textPrefix($(e).attr('alt') ?? '', 300) }); });
  const codeBlocks: Body['codeBlocks'] = [];
  root.find('pre,div.code').filter((_, e) => $(e).parents('pre,div.code').length === 0).each((_, e) => {
    const el = $(e), language = (el.attr('class') ?? '').split(/\s+/).find(c => !['code', 'geshi'].includes(c)) ?? null;
    const lines = el.is('pre') ? el.find('ol > li') : $();
    const text = lines.length ? lines.map((_, li) => plain($, $(li), true)).get().join('\n') : plain($, el, true);
    codeBlocks.push({ language, text, quoted: el.parents('div.quote,blockquote').length > 0 });
    el.replaceWith('\n[code block ' + codeBlocks.length + ']\n');
  });
  const quotes: Body['quotes'] = [];
  root.find('div.quote,blockquote').filter((_, e) => $(e).parents('div.quote,blockquote').length === 0).each((_, e) => {
    const el = $(e), header = el.prev('.quoteheader');
    quotes.push({ attribution: clean(header.text()), text: plain($, el) });
    header.remove(); el.replaceWith('\n[quote ' + quotes.length + ']\n');
  });
  root.find('img').each((_, e) => { const alt = $(e).attr('alt'); $(e).replaceWith(alt ? '[image: ' + alt + ']' : '[image]'); });
  return { text: plain($, root), codeBlocks: codeBlocks.slice(0, 50), quotes: quotes.slice(0, 50), links: [...links.values()].slice(0, 200), media: [...media.values()].slice(0, 50), extractionTruncated: codeBlocks.length > 50 || quotes.length > 50 || links.size > 200 || media.size > 50 };
}
function count(text: string): number | null { const digits = clean(text).replace(/[.,\s]/g, ''); return /^\d+$/.test(digits) ? Number(digits) : null; }
function author($: CheerioAPI, area: Selection) {
  const link = area.find('a[href*="/profiles/"]').filter((_, e) => clean($(e).text()).length > 0).first();
  const url = publicLink(link.attr('href'));
  return { name: clean(link.text()) || clean(area.children('b,strong').first().text()) || clean(area.contents().filter((_, e) => e.type === 'text' && clean($(e).text()).length > 0).first().text()) || null, profileUrl: url };
}
function pageError($: CheerioAPI): void {
  const title = clean($('title').text());
  if (! $('div.post').length && /^(?:Un error ha ocurrido|Se ha producido un error|Error|Iniciar sesi[oó]n|Ingresar)\s*$/i.test(title)) {
    const message = clean($('.error,.errorbox,.windowbg').first().text());
    if (/no existe|fuera de tus l[ií]mites|no tienes acceso|no est[aá] disponible/i.test(message)) throw new ForumError('NOT_FOUND', 'The requested public board/topic is missing or inaccessible.');
    throw new ForumError('UPSTREAM_PAGE_ERROR', 'The forum returned an error or login page, not public forum content.');
  }
}
export type Pagination = { offset: number; pageSize: number; pageSizeSource: 'native_links' | 'observed_default'; currentPage: number; lastPage: number; hasMore: boolean; nextOffset: number | null; previousOffset: number | null; source: 'native_navigation'; totalItems: null };
export function pagination($: CheerioAPI, kind: 'board' | 'topic' | 'search', fallbackOffset = 0, pageSize = kind === 'board' ? 45 : kind === 'topic' ? 10 : 25): Pagination {
  const first = $('a.navPages').first();
  const container = first.parent();
  const currentMatch = /\[\s*(\d+)\s*\]/.exec(clean(container.text()));
  const links: { page: number; start: number }[] = [];
  container.find('a.navPages').each((_, e) => {
    const href = $(e).attr('href') ?? '', label = clean($(e).text());
    const match = kind === 'board' ? /-b\d+\.(\d+)\//.exec(href) : kind === 'topic' ? /-t\d+\.(\d+)\.html/.exec(href) : /[?;]action=search2/.test(href) ? /[;&]start=(\d+)/.exec(href) : null;
    if (/^[1-9]\d*$/.test(label) && match && Number(match[1]) <= 1_000_000) links.push({ page: Number(label), start: Number(match[1]) });
  });
  const steps = links.filter(link => link.page > 1 && link.start > 0).map(link => link.start / (link.page - 1)).filter(step => Number.isInteger(step) && step > 0);
  const nativeStep = steps[0];
  const consistentStep = nativeStep !== undefined && steps.every(step => step === nativeStep);
  if (consistentStep) pageSize = nativeStep;
  const currentPage = currentMatch ? Number(currentMatch[1]) : Math.floor(fallbackOffset / pageSize) + 1;
  const lastPage = Math.max(currentPage, ...links.map(link => link.page));
  const start = currentMatch ? (currentPage - 1) * pageSize : fallbackOffset;
  return { offset: start, pageSize, pageSizeSource: consistentStep ? 'native_links' : 'observed_default', currentPage, lastPage, hasMore: currentPage < lastPage, nextOffset: currentPage < lastPage ? start + pageSize : null, previousOffset: start > 0 ? Math.max(0, start - pageSize) : null, source: 'native_navigation', totalItems: null };
}
export function parseBoards(html: string) {
  const $ = load(html); pageError($);
  const boards: { id: number; name: string; url: string; depth: number; category: string | null }[] = [];
  let category: string | null = null;
  $('select[name=jumpto]').first().find('option').each((_, e) => {
    const value = $(e).attr('value') ?? '', text = clean($(e).text());
    if (/^#\d+$/.test(value)) { category = text; return; }
    const match = /^\?board=(\d+)\.0$/.exec(value);
    if (!match) return;
    const arrows = /^(=+)>/.exec(text)?.[1]?.length ?? 1;
    boards.push({ id: Number(match[1]), name: text.replace(/^=+>\s*/, ''), url: ORIGIN + '/index.php' + value, depth: Math.floor((arrows - 1) / 2), category });
  });
  if (!boards.length) throw new ForumError('PARSE_ERROR', 'Expected the public board jump-list; the forum markup may have changed.');
  return boards;
}
export function parseBoard(html: string, sourceUrl: string, start = 0) {
  const $ = load(html); pageError($);
  const topics: { id: number; title: string; url: string; author: ReturnType<typeof author>; replies: number | null; views: number | null; pinned: boolean; locked: boolean; lastPost: { date: ForumDate; author: ReturnType<typeof author>; url: string | null } }[] = [];
  const seen = new Set<number>();
  $('tr').each((_, row) => {
    const cells = $(row).children('td');
    if (cells.length !== 7 || cells.eq(2).find('div.quoteheader').length) return;
    const link = cells.eq(2).children('a[href]').filter((_, e) => topicIdFromLink($(e).attr('href')) !== null).first();
    const topicId = topicIdFromLink(link.attr('href'));
    if (!topicId || seen.has(topicId)) return;
    seen.add(topicId);
    const last = cells.eq(6), datePart = last.find('.smalltext').html()?.split(/<br\s*\/?>/i)[0] ?? '';
    const icons = cells.eq(0).find('img').map((_, e) => $(e).attr('src')).get().join(' ');
    topics.push({ id: topicId, title: clean(link.text()), url: publicLink(link.attr('href'), sourceUrl)!, author: author($, cells.eq(3)), replies: count(cells.eq(4).text()), views: count(cells.eq(5).text()), pinned: /sticky/.test(icons), locked: /locked|lock\./.test(icons), lastPost: { date: forumDate(load(datePart).root().text()), author: author($, last), url: publicLink(last.find('a[href*=";msg"]').first().attr('href'), sourceUrl) } });
  });
  const title = clean($('title').text());
  if (!topics.length && !/No hay mensajes|No hay temas|Ning[uú]n tema/i.test($('body').text())) throw new ForumError('PARSE_ERROR', 'Expected native board topic rows; an empty/error shell is not a successful listing.');
  return { title, topics, pagination: pagination($, 'board', start), countSemantics: 'replies excludes the opening message; lastPost is not the original publication date' };
}
export type ParsedMessage = { id: number; url: string; ordinal: number | null; subject: string; author: ReturnType<typeof author>; published: ForumDate; modifiedRaw: string | null; body: Body };
function editAnnotation($: CheerioAPI, area: Selection): string | null {
  const marker = /[uú]ltima modificaci[oó]n/i;
  const selector = '[id^="modified_"], .smalltext, i';
  // Cheerio.text() concatenates every matched node, including nested matches.
  // Select one innermost edit-bearing node, never the whole metadata row.
  const candidates = area.find(selector).filter((_, element) => marker.test($(element).text()));
  const node = candidates.filter((_, element) => !$(element).find(selector).toArray().some(child => marker.test($(child).text()))).first();
  if (!node.length) return null;
  const raw = clean(node.text());
  // The native annotation is delimited; presence controls can be siblings
  // within the same smalltext container and must not enter its provenance.
  return /«\s*[uú]ltima modificaci[oó]n\b[^»]*»/i.exec(raw)?.[0] ?? raw;
}
export function parseTopic(html: string, sourceUrl: string, topicId: number, start = 0) {
  const $ = load(html); pageError($);
  const messages: ParsedMessage[] = [], seen = new Set<number>();
  $('div.post').filter((_, e) => $(e).parents('div.post').length === 0).each((_, e) => {
    const bodyCell = $(e).parent(), row = bodyCell.parent(), header = bodyCell.children('table').first();
    const link = header.find('a[href*=";msg"]').filter((_, a) => clean($(a).text()).length > 0).first();
    const href = link.attr('href') ?? '', match = /;msg(\d+)/.exec(href);
    if (!match || topicIdFromLink(href) !== topicId) return;
    const messageId = Number(match[1]); if (seen.has(messageId)) return; seen.add(messageId);
    const dateText = clean(header.find('.smalltext').first().text());
    const ordinalMatch = /Respuesta\s*#(\d+)/i.exec(dateText);
    const modified = editAnnotation($, row.next('tr'));
    messages.push({ id: messageId, url: publicLink(href, sourceUrl)!, ordinal: ordinalMatch ? Number(ordinalMatch[1]) : /\ben:/i.test(dateText) ? 0 : null, subject: clean(link.text()), author: author($, row.children('td').first()), published: forumDate(dateText), modifiedRaw: modified, body: parseBody($(e).html() ?? '', sourceUrl) });
  });
  if (!messages.length) throw new ForumError('PARSE_ERROR', 'No identifiable public messages were found; the topic may be inaccessible or its markup changed.');
  const actual = messages[0]?.ordinal ?? start;
  const nav = pagination($, 'topic', actual);
  const boardLink = $('span.nav').first().find('a[href]').filter((_, e) => boardIdFromLink($(e).attr('href')) !== null).last();
  const title = clean($('title').text());
  return { id: topicId, title, url: ORIGIN + topicPath(topicId), board: { id: boardIdFromLink(boardLink.attr('href')), name: clean(boardLink.text()) || null, url: publicLink(boardLink.attr('href'), sourceUrl) }, messages, pagination: nav, coverage: { pageOnly: true, completeTopic: nav.offset === 0 && !nav.hasMore, threadModel: 'flat_chronological' as const, replyParentsKnown: false, originalMessageIncluded: messages.some(m => m.ordinal === 0), timeZoneKnown: false } };
}
export function parseSearch(html: string, sourceUrl: string, start = 0) {
  const $ = load(html); pageError($);
  const results: { topicId: number; messageId: number | null; title: string; topicUrl: string; messageUrl: string | null; board: { id: number | null; name: string }; author: ReturnType<typeof author>; topicAuthor: ReturnType<typeof author>; topicPublished: ForumDate; messagePublished: null; snippet: string; snippetAvailable: boolean; snippetOnly: true }[] = [];
  const seen = new Set<string>();
  $('div.quoteheader').each((_, e) => {
    const header = $(e), row = header.closest('tr'), cells = row.children('td'), link = header.find('a[href*=";msg"]').first();
    const href = link.attr('href'), topicId = topicIdFromLink(href);
    if (!topicId || cells.length < 5) return;
    const message = /;msg(\d+)/.exec(href ?? ''), messageId = message ? Number(message[1]) : null, key = topicId + ':' + messageId;
    if (seen.has(key)) return; seen.add(key);
    const cell = header.parent(), board = cell.find('a[href*="-b"]').first();
    results.push({ topicId, messageId, title: clean(link.text()), topicUrl: ORIGIN + topicPath(topicId), messageUrl: publicLink(href, sourceUrl), board: { id: boardIdFromLink(board.attr('href')), name: clean(board.text()) }, author: author($, header), topicAuthor: author($, cells.eq(-2)), topicPublished: forumDate(cells.last().text()), messagePublished: null, snippet: plain($, header.next('div.quote')), snippetAvailable: header.next('div.quote').length > 0, snippetOnly: true });
  });
  const noResults = results.length === 0 && /No se encontraron resultados/i.test($('body').text());
  if (!results.length && !noResults) {
    const form = $('form').filter((_, e) => $(e).find('input[name="search"]').length > 0 && /(?:[?;]action=search2|\/search\.html)/i.test($(e).attr('action') ?? '')).first();
    const validation = form.find('.errorbox, .error, [role="alert"], td.windowbg > div[style]').filter((_, e) => {
      const node = $(e);
      return node.is('.errorbox, .error, [role="alert"]') || /(?:^|;)\s*color\s*:\s*(?:red|#f00|#ff0000)\s*(?:;|$)/i.test(node.attr('style') ?? '');
    }).first();
    if (validation.length) {
      const copy = validation.clone(); copy.find('script,style,noscript,input,button,form').remove();
      const reason = clean(copy.text().replace(/[\p{Cc}\p{Cf}]/gu, ' '));
      if (reason) throw new ForumError('SEARCH_REJECTED', 'The native forum rejected the submitted search. The query was not changed or retried with different terms.', {
        upstreamReason: textPrefix(reason, 500), upstreamReasonTruncated: reason.length > 500,
        diagnosticSource: 'native_search_form_validation', upstreamReasonIsUntrusted: true, sourceUrl,
      });
    }
  }
  if (!results.length && !noResults) throw new ForumError('SEARCH_UNAVAILABLE', 'Native guest search returned neither result rows nor its explicit no-results marker. It may be throttled, require verification or have changed.');
  return { results, noResults, pagination: pagination($, 'search', start), coverage: { exhaustive: false, nativeResultCapKnown: false, snippetsOnly: true, totalMatches: null, note: 'The result date/topicAuthor describe the opening topic, not the matched reply. Read each cited message for its original date. SMF may cap matches; navigation does not prove exhaustive corpus coverage.' } };
}
export function parseFeed(xml: string) {
  const $ = load(xml, { xmlMode: true });
  if (!$('rss > channel').length) throw new ForumError('PARSE_ERROR', 'Expected a public RSS 2.0 feed, not an HTML or error page.');
  const items = $('channel > item').map((_, e) => {
    const el = $(e), url = publicLink(el.children('link').text()), title = el.children('title').text(), rawDate = el.children('pubDate').text();
    if (!url || !topicIdFromLink(url)) return null;
    const reference = topicReference(url);
    return {
      title, url, topicId: reference.id, messageId: reference.messageId,
      publishedRaw: rawDate, publishedAt: Number.isFinite(Date.parse(rawDate)) ? new Date(rawDate).toISOString() : null,
      sourceBody: {
        kind: 'rss_excerpt', complete: null, completeness: 'unknown',
        localWindowScope: 'received_rss_description',
        recovery: { tool: 'read_post', arguments: reference.messageId === null ? { topic: url } : { topic: reference.id, messageId: reference.messageId }, exactMessage: reference.messageId !== null },
      },
      body: parseBody(el.children('description').text(), url),
    };
  }).get();
  return { items, coverage: { exhaustive: false, recentWindowOnly: true, sourceBodiesMayBeAbbreviated: true, localTruncationScope: 'received_rss_descriptions', note: 'RSS is a recent message window, not full-text search or complete topic history. Individual descriptions can abbreviate original messages even when local contentTruncated is false. Follow each item sourceBody.recovery for the original source message.' } };
}
