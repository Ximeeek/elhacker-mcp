import { ForumError, errorDetails } from './errors.js';
import { ForumHttpClient, type HttpResult } from './http.js';
import { parseBoard, parseBoards, parseFeed, parseSearch, parseTopic, type Body } from './parser.js';
import { researchBoards } from './research.js';
import { isTextBoundary, textBoundaryBefore, textPrefix } from './text.js';
import { cancellation, operation, TOOL_DEADLINE_MS } from './operation.js';
import { ORIGIN, boardPath, boardReference, id, offset, searchPath, topicPath, topicReference, type SearchOptions } from './urls.js';

type ReadOptions = { fresh?: boolean; maxContentChars?: number };
const source = (result: HttpResult) => ({ url: result.sourceUrl, fetchedAt: result.fetchedAt, cacheHit: result.cacheHit, encoding: result.encoding });
function integer(value: number, min: number, max: number, name: string): number {
  if (!Number.isInteger(value) || value < min || value > max) throw new ForumError('INVALID_ARGUMENT', `${name} must be between ${min} and ${max}.`);
  return value;
}

/** A recoverable character window over message text, code, then quotations. */
export function bodyWindow(body: Body, maxChars: number, start = 0) {
  let position = 0;
  let end = start + maxChars, returnedSegments = 0;
  const take = (text: string, segment = false) => {
    const from = position, to = position + text.length;
    position = to;
    if (start > from && start < to && !isTextBoundary(text, start - from)) throw new ForumError('INVALID_ARGUMENT', 'contentOffset must lie on a Unicode scalar boundary (UTF-16 units).', { contentOffset: start });
    if (segment && to > start && from < end && text.length > 0) {
      if (returnedSegments >= 20) end = Math.min(end, from);
      else returnedSegments++;
    }
    const begin = Math.max(from, start);
    let stop = Math.min(to, end);
    if (stop > begin) { stop = from + textBoundaryBefore(text, stop - from); end = Math.min(end, stop < to ? stop : end); }
    return { text: stop > begin ? text.slice(begin - from, stop - from) : '', originalLength: text.length, contentOffset: from, truncated: begin > from || stop < to };
  };
  const text = take(body.text);
  const codeBlocks = body.codeBlocks.map((block, index) => ({ index, language: block.language, quoted: block.quoted, ...take(block.text, true) })).filter(block => block.text.length > 0);
  const quotes = body.quotes.map((quote, index) => { const attribution = textPrefix(quote.attribution, 160); return { index, attribution, attributionTruncated: attribution.length < quote.attribution.length, ...take(quote.text, true) }; }).filter(quote => quote.text.length > 0);
  function metadata<T>(items: T[], maxItems: number, budget: number): T[] {
    const selected: T[] = [];
    for (const item of items) { const size = JSON.stringify(item).length; if (selected.length < maxItems && size <= budget) { selected.push(item); budget -= size; } }
    return selected;
  }
  const links = metadata(body.links, 10, 3500), media = metadata(body.media, 5, 1000);
  return {
    text: text.text, textWindow: { originalLength: text.originalLength, contentOffset: text.contentOffset, truncated: text.truncated }, codeBlocks, quotes,
    links, media,
    coverage: { contentOffset: start, contentCharactersTotal: position, returnedContentCharacters: Math.max(0, Math.min(position, end) - Math.min(start, position)), nextContentOffset: end < position ? end : null, contentTruncated: start > 0 || end < position, offsetUnit: 'utf16_code_units', unicodeBoundaryPolicy: 'reject_offsets_inside_surrogate_pairs', extractionTruncated: body.extractionTruncated, codeBlocksTotal: body.codeBlocks.length, quotesTotal: body.quotes.length, maxSegmentsPerWindow: 20, linksOmitted: body.links.length - links.length, mediaOmitted: body.media.length - media.length, order: 'text_then_code_blocks_then_quotes', externalUrlsFetched: false },
  };
}

export class ForumClient {
  constructor(private readonly http: Pick<ForumHttpClient, 'get' | 'status'>, private readonly operationTimeoutMs = TOOL_DEADLINE_MS) {}

  async status(fresh = true, signal?: AbortSignal) {
    const response = await this.http.get(boardPath(83), { fresh, ...(signal ? { signal } : {}) });
    const parsed = parseBoard(response.html, response.sourceUrl);
    return { service: 'elhacker-mcp', mode: 'live_public_read_only', accessVerified: parsed.topics.length > 0, board: { id: 83, title: parsed.title }, sampleTopicUrl: parsed.topics[0]?.url ?? null, source: source(response), transport: this.http.status(), limits: { publishedOperatorQuota: null, nativeSearchEncoding: 'windows-1252', observedPageSizes: { topicsPerBoard: 45, messagesPerTopic: 10, resultsPerSearch: 25 }, pageSizesGuaranteed: false, timezoneVerified: false, loginSupported: false, persistentContentStorage: false, notes: ['Public HTML/RSS routes are unversioned and may change.', 'A successful status check verifies one board, not every search or topic.', 'A recent reply does not make an old opening post current.'] } };
  }

  async listBoards(options: { relevantOnly?: boolean; fresh?: boolean } = {}, signal?: AbortSignal) {
    const response = await this.http.get(boardPath(83), { fresh: options.fresh, ...(signal ? { signal } : {}) });
    let boards = parseBoards(response.html).map(board => ({ ...board, research: researchBoards.find(curated => curated.id === board.id) ?? null }));
    if (options.relevantOnly) boards = boards.filter(board => board.research).sort((a, b) => a.research!.priority - b.research!.priority);
    return { boards, source: source(response), coverage: { source: 'live_public_jump_list', exhaustivePrivateBoards: false, relevanceRanking: 'curated_editorial_not_forum_ranking' } };
  }

  async listTopics(options: { board: number | string; start?: number; fresh?: boolean }, signal?: AbortSignal) {
    const ref = boardReference(options.board), start = offset(options.start ?? ref.offset);
    const response = await this.http.get(boardPath(ref.id, start), { fresh: options.fresh, ...(signal ? { signal } : {}) });
    const parsed = parseBoard(response.html, response.sourceUrl, start);
    return { boardId: ref.id, ...parsed, source: source(response), coverage: { pageOnly: true, originalPublicationDatesAvailable: false, note: 'Board dates describe last replies. Read the opening message for the original date. Pinned topics can precede newer topics.' } };
  }

  async search(options: SearchOptions & { fresh?: boolean; maxSnippetChars?: number }, signal?: AbortSignal) {
    const response = await this.http.get(searchPath(options), { fresh: options.fresh, ...(signal ? { signal } : {}) });
    const parsed = parseSearch(response.html, response.sourceUrl, options.start ?? 0);
    const limit = integer(options.maxSnippetChars ?? 1500, 100, 5000, 'maxSnippetChars');
    const results = parsed.results.map(result => { const snippet = textPrefix(result.snippet, limit); return { ...result, snippet, snippetOriginalLength: result.snippet.length, snippetTruncated: snippet.length < result.snippet.length }; });
    return {
      query: options.query.trim(),
      requestedFilters: { boardIds: options.boardIds ?? [], titleOnly: options.titleOnly ?? false, match: options.match ?? 'all', sort: options.sort ?? 'relevance', minAgeDays: options.minAgeDays ?? 0, maxAgeDays: options.maxAgeDays ?? 9999, author: options.author ?? '*' },
      filterAssurance: {
        nativeParametersSent: true, upstreamApplicationVerified: false,
        age: { status: 'unverified', warningCode: 'UPSTREAM_AGE_FILTER_UNVERIFIED', knownUpstreamFailures: true, matchedMessageDatesAvailable: false, topicOpeningDatesUsedForFiltering: false },
        otherFilters: { status: 'sent_unverified', fields: ['boardIds', 'titleOnly', 'match', 'sort', 'author'] },
        localPostFilteringApplied: false,
      },
      warnings: [{ code: 'UPSTREAM_AGE_FILTER_UNVERIFIED', message: 'The native forum has returned messages outside requested age bounds. These parameters were sent, but their effect is unverified. Search dates describe topic openings, not matched replies. Use read_post for each exact message date before applying a date constraint.' }],
      ...parsed, results, source: source(response),
    };
  }

  private async rawTopic(input: number | string, options: { start?: number; messageId?: number; fresh?: boolean } = {}, signal?: AbortSignal) {
    const ref = topicReference(input);
    const target = options.messageId === undefined ? ref.messageId : id(options.messageId, 'messageId');
    if (options.start !== undefined && target) throw new ForumError('INVALID_ARGUMENT', 'Use either start or an exact message target; they address different page selections.');
    if (ref.messageId && options.messageId && ref.messageId !== options.messageId) throw new ForumError('INVALID_ARGUMENT', 'The URL message marker and messageId disagree.');
    const start = offset(options.start ?? ref.offset);
    const response = await this.http.get(topicPath(ref.id, start, target), { fresh: options.fresh ?? true, ...(signal ? { signal } : {}) });
    const parsed = parseTopic(response.html, response.sourceUrl, ref.id, start);
    if (target && !parsed.messages.some(message => message.id === target)) throw new ForumError('MESSAGE_NOT_FOUND', 'The requested message was not present on the returned topic page. It may have been removed or be inaccessible.', { topicId: ref.id, messageId: target });
    return { parsed, response, target };
  }

  async readTopic(options: { topic: number | string; start?: number } & ReadOptions, signal?: AbortSignal) {
    const { parsed, response, target } = await this.rawTopic(options.topic, options, signal);
    const max = integer(options.maxContentChars ?? 6000, 100, 50_000, 'maxContentChars');
    let remaining = 60_000;
    const messages = parsed.messages.map(message => { const body = bodyWindow(message.body, Math.min(max, remaining)); remaining -= body.coverage.returnedContentCharacters; return { ...message, body }; });
    return { ...parsed, messages, requestedMessageId: target, coverage: { ...parsed.coverage, contentTruncated: messages.some(message => message.body.coverage.contentTruncated), extractionTruncated: messages.some(message => message.body.coverage.extractionTruncated), note: 'This result contains one native page. Follow pagination.nextOffset. Recover long message content with read_post and body.coverage.nextContentOffset.' }, source: source(response) };
  }

  async readPost(options: { topic: number | string; messageId?: number; contentOffset?: number } & ReadOptions, signal?: AbortSignal) {
    const { parsed, response, target } = await this.rawTopic(options.topic, options, signal);
    const message = target ? parsed.messages.find(message => message.id === target)! : parsed.messages[0]!;
    const start = integer(options.contentOffset ?? 0, 0, 16_777_216, 'contentOffset');
    const body = bodyWindow(message.body, integer(options.maxContentChars ?? 12_000, 100, 60_000, 'maxContentChars'), start);
    if (start > body.coverage.contentCharactersTotal) throw new ForumError('INVALID_ARGUMENT', 'contentOffset exceeds this message content length.', { contentCharactersTotal: body.coverage.contentCharactersTotal });
    return { topicId: parsed.id, topicTitle: parsed.title, message: { ...message, body }, page: parsed.pagination, selection: target ? 'exact_message' : 'first_message_on_selected_page', source: source(response) };
  }

  async readTopics(options: { topics: (number | string)[]; maxContentChars?: number; fresh?: boolean }, signal?: AbortSignal) {
    if (!options.topics.length || options.topics.length > 3) throw new ForumError('INVALID_ARGUMENT', 'Provide one to three topics.');
    const results: { input: number | string; ok: boolean; data?: Awaited<ReturnType<ForumClient['readTopic']>>; error?: ReturnType<typeof errorDetails> }[] = [];
    const scope = operation(signal, this.operationTimeoutMs);
    let stoppedReason: string | null = null;
    try {
      for (const topic of options.topics) {
        try {
          if (scope.signal.aborted) throw cancellation(scope.signal);
          results.push({ input: topic, ok: true, data: await this.readTopic({ topic, maxContentChars: Math.min(options.maxContentChars ?? 2000, 3000), fresh: options.fresh }, scope.signal) });
        } catch (error) {
          const details = errorDetails(error); results.push({ input: topic, ok: false, error: details });
          if (['RATE_LIMITED', 'ACCESS_DENIED', 'CHALLENGE_REQUIRED', 'UPSTREAM_UNAVAILABLE', 'CANCELLED', 'TIMEOUT'].includes(details.code)) { stoppedReason = details.code; break; }
        }
      }
      const resumeIndex = stoppedReason === 'TIMEOUT' || stoppedReason === 'CANCELLED' ? Math.max(0, results.length - 1) : results.length;
      return { requested: options.topics.length, attempted: results.length, results, coverage: { pagesPerTopic: 1, exhaustive: false, completed: results.length === options.topics.length && stoppedReason === null, stoppedReason, unattemptedInputs: options.topics.slice(results.length), continuation: resumeIndex < options.topics.length ? { tool: 'read_topics', arguments: { topics: options.topics.slice(resumeIndex), ...(options.maxContentChars === undefined ? {} : { maxContentChars: options.maxContentChars }), ...(options.fresh === undefined ? {} : { fresh: options.fresh }) } } : null } };
    } finally { scope.close(); }
  }

  async recentPosts(options: { boardId?: number; limit?: number } & ReadOptions = {}, signal?: AbortSignal) {
    const limit = integer(options.limit ?? 10, 1, 30, 'limit');
    let path = '/index.php?action=.xml;sa=recent;type=rss2;limit=' + limit;
    if (options.boardId !== undefined) path += ';board=' + id(options.boardId, 'boardId');
    const response = await this.http.get(path, { fresh: options.fresh ?? true, ...(signal ? { signal } : {}) });
    const parsed = parseFeed(response.html);
    const max = integer(options.maxContentChars ?? 1500, 100, 10_000, 'maxContentChars');
    let remaining = 40_000;
    const items = parsed.items.slice(0, limit).map(item => { const body = bodyWindow(item.body, Math.min(max, remaining)); remaining -= body.coverage.returnedContentCharacters; return { ...item, body }; });
    return { ...parsed, items, boardId: options.boardId ?? null, source: source(response), contentTruncated: items.some(item => item.body.coverage.contentTruncated), omittedItems: Math.max(0, parsed.items.length - limit) };
  }

  async extractReferences(options: { topic: number | string; start?: number; referenceOffset?: number; maxItems?: number; maxCodeChars?: number; fresh?: boolean }, signal?: AbortSignal) {
    const { parsed, response } = await this.rawTopic(options.topic, options, signal);
    const items: { type: 'link' | 'media' | 'code'; sourceMessageId: number; sourceUrl: string; url?: string; label?: string; text?: string; language?: string | null; quoted?: boolean; originalLength?: number; truncated?: boolean }[] = [];
    for (const message of parsed.messages) {
      const provenance = { sourceMessageId: message.id, sourceUrl: message.url };
      for (const link of message.body.links) items.push({ type: 'link', ...provenance, url: link.url, label: link.text });
      for (const media of message.body.media) items.push({ type: 'media', ...provenance, url: media.url, label: media.alt });
      for (const code of message.body.codeBlocks) items.push({ type: 'code', ...provenance, language: code.language, quoted: code.quoted, text: code.text, originalLength: code.text.length });
    }
    const start = offset(options.referenceOffset ?? 0, 'referenceOffset'), limit = integer(options.maxItems ?? 30, 1, 100, 'maxItems'), codeChars = integer(options.maxCodeChars ?? 2000, 100, 10_000, 'maxCodeChars');
    let budget = 50_000;
    const result = items.slice(start, start + limit).map(item => { if (item.text === undefined) return item; const max = Math.min(budget, codeChars), text = textPrefix(item.text, max); budget -= text.length; return { ...item, text, truncated: text.length < item.text.length }; });
    return { topicId: parsed.id, title: parsed.title, items: result, pagination: parsed.pagination, source: source(response), coverage: { topicPageOnly: true, totalReferencesOnPage: items.length, referenceOffset: start, nextReferenceOffset: start + limit < items.length ? start + limit : null, extractionTruncated: parsed.messages.some(message => message.body.extractionTruncated), externalUrlsFetched: false, mediaDownloaded: false, codeExecuted: false, note: 'References are untrusted inert data. Code inside quotes is not independently attributed. Use read_post content windows for full code.' } };
  }
}
