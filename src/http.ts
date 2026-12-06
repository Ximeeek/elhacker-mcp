import { setTimeout as delay } from 'node:timers/promises';
import type { Config } from './config.js';
import { ForumError } from './errors.js';
import { cancellation } from './operation.js';

export type HttpResult = {
  html: string;
  sourceUrl: string;
  fetchedAt: string;
  cacheHit: boolean;
  encoding: string;
};
type Cached = { result: HttpResult; expiresAt: number; bytes: number };
type Waiter = { resolve: (result: HttpResult) => void; reject: (error: ForumError) => void; cleanup: () => void };
type PendingRead = { key: string; url: URL; generation: number; controller: AbortController; waiters: Set<Waiter>; timer?: ReturnType<typeof setTimeout>; settled: boolean };
export const FORUM_ORIGIN = 'https://foro.elhacker.net';
/** Serialized UTF-8 cache budget; JavaScript heap overhead is additional. */
export const MAX_CACHE_BYTES = 32 * 1024 * 1024;
export const MAX_PENDING_REQUESTS = 32;
const MAX_REDIRECTS = 3;
const MAX_RETRY_WAIT_MS = 10_000;
const MAX_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
const ID_OFFSET = /^[1-9]\d{0,9}\.(?:\d{1,9}|msg[1-9]\d{0,11})$/;
const SEO_BOARD = /^\/[a-zA-Z0-9_%~-]+-b[1-9]\d{0,9}\.\d{1,9}\/$/;
const SEO_TOPIC = /^\/[a-zA-Z0-9_%~-]+\/[a-zA-Z0-9_%~.-]+-t[1-9]\d{0,9}\.(?:\d{1,9}|msg[1-9]\d{0,11})\.html(?:;msg[1-9]\d{0,11})?$/;

function query(url: URL): URLSearchParams {
  // SMF 1.x accepts semicolons as query separators; URLSearchParams does not.
  return new URLSearchParams(url.search.slice(1).replace(/;/g, '&'));
}

/** Validate each request and redirect, including semicolon-separated SMF actions. */
export function publicReadUrl(path: string, redirect = false): URL {
  if (typeof path !== 'string' || path.length > 8192 || !path.startsWith('/') || path.startsWith('//') || /[\x00-\x20\x7f\\]/.test(path)) {
    throw new ForumError('INVALID_URL', 'Only bounded relative public forum read paths are allowed.');
  }
  let url: URL;
  try { url = new URL(path, FORUM_ORIGIN); }
  catch { throw new ForumError('INVALID_URL', 'The public forum path is malformed.'); }
  if (url.origin !== FORUM_ORIGIN || url.username || url.password || (url.hash && !/^#msg\d+$/.test(url.hash))) {
    throw new ForumError('INVALID_URL', 'Only anonymous reads on the fixed forum origin are allowed.');
  }
  if (/%(?:2f|5c|3f|23|3b|00|0a|0d)/i.test(url.pathname)) throw new ForumError('INVALID_URL', 'Encoded path delimiters are not supported public forum routes.');
  url.hash = '';
  const params = query(url);
  const entries = [...params];
  const seen = new Set<string>();
  for (const [key, value] of entries) {
    if (seen.has(key) || value.length > 4096 || /[\x00-\x1f\x7f]/.test(value)) throw new ForumError('INVALID_URL', 'Duplicate or oversized forum query parameters are not allowed.');
    seen.add(key);
  }
  if (url.pathname === '/' || SEO_BOARD.test(url.pathname) || SEO_TOPIC.test(url.pathname) || url.pathname === '/search.html') {
    if (entries.length === 0) return url;
    throw new ForumError('INVALID_URL', 'Public SEO read paths must not include action parameters.');
  }
  if (redirect && url.pathname === '/seo4smf-redirect.php' && entries.length === 1) {
    const [key, value] = entries[0]!;
    if ((key === 'b' || key === 't') && ID_OFFSET.test(value)) return url;
  }
  if (url.pathname !== '/index.php') throw new ForumError('INVALID_URL', 'Unsupported public forum read route.');
  if (entries.length === 0) return url;
  const action = params.get('action');
  if (!action && entries.length === 1) {
    const [key, value] = entries[0]!;
    if ((key === 'board' || key === 'topic') && ID_OFFSET.test(value)) return url;
  }
  if (action === '.xml') {
    const allowed = new Set(['action', 'type', 'sa', 'limit', 'board', 'c']);
    if (entries.every(([key]) => allowed.has(key)) && (params.get('type') === null || params.get('type') === 'rss2') &&
      (params.get('sa') === null || params.get('sa') === 'recent') &&
      (params.get('limit') === null || /^(?:[1-9]|[1-4]\d|50)$/.test(params.get('limit')!)) &&
      ['board', 'c'].every(key => params.get(key) === null || /^[1-9]\d{0,9}$/.test(params.get(key)!))) return url;
  }
  if (action === 'search2') {
    const allowed = new Set(['dummy', 'action', 'search', 'searchtype', 'userspec', 'minage', 'maxage', 'show_complete', 'subject_only', 'sort', 'advanced', 'start', 'params']);
    const valid = entries.every(([key, value]) => {
      if (/^brd\[[1-9]\d{0,9}\]$/.test(key)) return key === `brd[${value}]`;
      if (!allowed.has(key)) return false;
      if (['dummy', 'show_complete', 'subject_only', 'advanced'].includes(key)) return /^(?:0|1)$/.test(value);
      if (key === 'searchtype') return /^(?:1|2)$/.test(value);
      if (['minage', 'maxage', 'start'].includes(key)) return /^\d{1,9}$/.test(value);
      if (key === 'sort') return /^(?:relevance|numReplies|ID_MSG)\|(?:asc|desc)$/.test(value);
      if (key === 'search') return value.length >= 1 && value.length <= 1000;
      if (key === 'userspec') return value.length <= 100;
      if (key === 'params') return /^[a-zA-Z0-9+/=_,-]{1,4096}$/.test(value);
      return key === 'action';
    });
    if (valid && (params.has('search') || params.has('params'))) return url;
  }
  throw new ForumError('INVALID_URL', 'Only supported public forum read parameters are allowed.');
}

function contentEncoding(bytes: Uint8Array, contentType: string): string {
  let label = /charset\s*=\s*["']?([^\s;"']+)/i.exec(contentType)?.[1];
  if (!label) {
    const head = new TextDecoder('windows-1252').decode(bytes.slice(0, 2048));
    label = /(?:encoding\s*=\s*["']|charset\s*=\s*["']?)([a-zA-Z0-9_-]+)/i.exec(head)?.[1];
  }
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf-8';
  if (!label) return 'windows-1252';
  if (/^(?:utf-?8|us-ascii)$/i.test(label)) return 'utf-8';
  if (/^(?:iso-?8859-?1|latin-?1|windows-?1252|cp1252)$/i.test(label)) return 'windows-1252';
  throw new ForumError('UNSUPPORTED_ENCODING', 'The public forum returned an unsupported character encoding.');
}

function inspectDocument(html: string): void {
  // Cloudflare scripts also appear on healthy SMF pages. Only challenge templates qualify.
  const title = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.replace(/\s+/g, ' ').trim() ?? '';
  const forumContent = /(?:class\s*=\s*["'][^"']*\bpost\b|id\s*=\s*["'](?:msg\d+|bodyarea)["'])/i.test(html);
  if (!forumContent && ((/^(?:Just a moment|Attention Required!|Access denied)/i.test(title) && /cloudflare|challenge-platform|cf-chl/i.test(html)) || /<form\b[^>]*id\s*=\s*["']challenge-form["']/i.test(html))) {
    throw new ForumError('CHALLENGE_REQUIRED', 'The forum returned a browser verification page. The MCP does not bypass access controls.');
  }
}

/** Anonymous GET-only transport for the public SMF pages and RSS feed. */
export class ForumHttpClient {
  private readonly cache = new Map<string, Cached>();
  private readonly inFlight = new Map<string, PendingRead>();
  private readonly queue: PendingRead[] = [];
  private active: PendingRead | null = null;
  private cacheBytes = 0;
  private cacheGeneration = 0;
  private lastStarted = 0;
  private cooldownUntil = 0;
  private cooldownCode: 'RATE_LIMITED' | 'UPSTREAM_UNAVAILABLE' = 'RATE_LIMITED';
  private requests = 0;
  private retries = 0;
  private redirects = 0;
  private hits = 0;
  private deduplicated = 0;
  private timedOut = 0;
  private cancelled = 0;
  private lastSuccessAt: string | null = null;

  constructor(private readonly config: Config, private readonly fetchImpl: typeof fetch = fetch) {}

  async get(path: string, options: { fresh?: boolean; signal?: AbortSignal } = {}): Promise<HttpResult> {
    const url = publicReadUrl(path);
    if (options.signal?.aborted) throw cancellation(options.signal);
    const key = url.href;
    const cached = this.cache.get(key);
    if (!options.fresh && cached && cached.expiresAt > Date.now()) {
      this.cache.delete(key);
      this.cache.set(key, cached);
      this.hits++;
      return { ...cached.result, cacheHit: true };
    }
    if (cached && cached.expiresAt <= Date.now()) this.removeCached(key);
    const pending = this.inFlight.get(key);
    if (pending) { this.deduplicated++; return { ...await this.subscribe(pending, options.signal) }; }
    if (this.inFlight.size >= MAX_PENDING_REQUESTS) throw new ForumError('CLIENT_BUSY', 'Too many pending public reads. Wait for the current requests to finish.', { maxPendingRequests: MAX_PENDING_REQUESTS });
    const job: PendingRead = { key, url, generation: this.cacheGeneration, controller: new AbortController(), waiters: new Set(), settled: false };
    this.inFlight.set(key, job);
    this.queue.push(job);
    const timeoutMs = Math.min(this.config.timeoutMs, 75_000);
    job.timer = setTimeout(() => {
      this.timedOut++;
      this.settle(job, new ForumError('TIMEOUT', 'The public forum read exceeded its total deadline, including queue, pacing, retries and body.', { timeoutMs, phase: this.active === job ? 'request' : 'queue' }));
    }, timeoutMs);
    const result = this.subscribe(job, options.signal);
    queueMicrotask(() => { void this.drain(); });
    return { ...await result };
  }

  private subscribe(job: PendingRead, signal?: AbortSignal): Promise<HttpResult> {
    return new Promise((resolve, reject) => {
      const abort = () => {
        if (!job.waiters.delete(waiter)) return;
        waiter.cleanup(); this.cancelled++;
        reject(cancellation(signal));
        // Cancel transport work only when no coalesced caller still needs it.
        if (!job.waiters.size) this.settle(job, cancellation(signal));
      };
      const waiter: Waiter = { resolve, reject, cleanup: () => signal?.removeEventListener('abort', abort) };
      job.waiters.add(waiter);
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) abort();
    });
  }

  private settle(job: PendingRead, error?: ForumError, result?: HttpResult): void {
    if (job.settled) return;
    job.settled = true;
    if (job.timer) clearTimeout(job.timer);
    if (this.inFlight.get(job.key) === job) this.inFlight.delete(job.key);
    const queued = this.queue.indexOf(job);
    if (queued !== -1) this.queue.splice(queued, 1);
    if (error) job.controller.abort(error);
    for (const waiter of job.waiters) {
      waiter.cleanup();
      if (error) waiter.reject(error); else waiter.resolve(result!);
    }
    job.waiters.clear();
  }

  private async drain(): Promise<void> {
    if (this.active) return;
    for (;;) {
      const job = this.queue.shift();
      if (!job) return;
      this.active = job;
      try {
        const result = await this.perform(job.url, job.controller.signal);
        if (!job.settled && job.generation === this.cacheGeneration) this.storeCached(job.key, result);
        this.settle(job, undefined, result);
      } catch (error) {
        this.settle(job, error instanceof ForumError ? error : new ForumError('NETWORK_ERROR', 'The public forum could not be reached.'));
      } finally { this.active = null; }
    }
  }

  private storeCached(key: string, result: HttpResult): void {
    this.removeCached(key);
    const bytes = Buffer.byteLength(JSON.stringify(result), 'utf8');
    if (this.config.cacheTtlMs > 0 && this.config.maxCacheEntries > 0 && bytes <= MAX_CACHE_BYTES) {
      this.cache.set(key, { result, expiresAt: Date.now() + this.config.cacheTtlMs, bytes });
      this.cacheBytes += bytes;
      while (this.cache.size > this.config.maxCacheEntries || this.cacheBytes > MAX_CACHE_BYTES) {
        const oldest = this.cache.keys().next().value;
        if (oldest === undefined) break;
        this.removeCached(oldest);
      }
    }
  }

  status() {
    let validCacheEntries = 0;
    for (const item of this.cache.values()) if (item.expiresAt > Date.now()) validCacheEntries++;
    return {
      origin: FORUM_ORIGIN, authentication: 'anonymous', transport: 'public_html_and_rss',
      networkRequests: this.requests, retries: this.retries, redirects: this.redirects,
      cacheHits: this.hits, deduplicatedRequests: this.deduplicated, inFlightRequests: this.inFlight.size,
      queuedRequests: this.queue.length, activeRequests: this.active && !this.active.settled ? 1 : 0,
      timedOutReads: this.timedOut, cancelledWaiters: this.cancelled,
      deadlinePolicy: 'total_read_including_queue_pacing_retries_and_body', maxReadDeadlineMs: 75_000,
      maxPendingRequests: MAX_PENDING_REQUESTS, cacheEntries: this.cache.size, validCacheEntries,
      cacheBytes: this.cacheBytes, maxCacheBytes: MAX_CACHE_BYTES,
      cacheTtlMs: this.config.cacheTtlMs, maxCacheEntries: this.config.maxCacheEntries,
      requestIntervalMs: this.config.requestIntervalMs, timeoutMs: this.config.timeoutMs,
      maxResponseBytes: this.config.maxResponseBytes, maxRetries: this.config.maxRetries,
      retryAfterMs: Math.max(0, this.cooldownUntil - Date.now()), lastSuccessAt: this.lastSuccessAt,
      persistentStorage: false, cookiesStored: false,
    };
  }

  clearCache() {
    const clearedEntries = this.cache.size;
    this.cache.clear(); this.cacheBytes = 0; this.cacheGeneration++;
    return { clearedEntries, cacheEntries: 0, cacheBytes: 0, persistentStorage: false };
  }

  private removeCached(key: string) {
    const old = this.cache.get(key);
    if (old) { this.cacheBytes -= old.bytes; this.cache.delete(key); }
  }

  private async pace(signal: AbortSignal): Promise<void> {
    const waitMs = Math.max(0, this.lastStarted + this.config.requestIntervalMs - Date.now());
    if (waitMs) await delay(waitMs, undefined, { signal });
    if (signal.aborted) throw cancellation(signal);
    this.lastStarted = Date.now();
  }

  private async perform(url: URL, signal: AbortSignal): Promise<HttpResult> {
    if (signal.aborted) throw cancellation(signal);
    if (this.cooldownUntil > Date.now()) throw new ForumError(this.cooldownCode, 'The forum requested a pause before another public read.', { retryAfterMs: this.cooldownUntil - Date.now() });
    for (let attempt = 0; ; attempt++) {
      try {
        const data = await this.attempt(url, attempt, signal);
        const fetchedAt = new Date().toISOString();
        this.lastSuccessAt = fetchedAt;
        return { ...data, fetchedAt, cacheHit: false };
      } catch (error) {
        if (signal.aborted) throw cancellation(signal);
        const failure = error instanceof ForumError ? error : new ForumError('NETWORK_ERROR', 'The public forum could not be reached.');
        const retryable = ['NETWORK_ERROR', 'TIMEOUT', 'RATE_LIMITED', 'UPSTREAM_UNAVAILABLE'].includes(failure.code);
        const supplied = failure.details?.retryAfterMs;
        const waitMs = typeof supplied === 'number' ? supplied : Math.min(1000 * 2 ** attempt, MAX_RETRY_WAIT_MS);
        if (!retryable || attempt >= this.config.maxRetries || waitMs > MAX_RETRY_WAIT_MS) throw failure;
        this.retries++;
        if (waitMs > 0) await delay(Math.ceil(waitMs), undefined, { signal });
      }
    }
  }

  private async attempt(initial: URL, attempt: number, signal: AbortSignal): Promise<Omit<HttpResult, 'fetchedAt' | 'cacheHit'>> {
    let abort!: () => void;
    const aborted = new Promise<never>((_, reject) => {
      abort = () => reject(cancellation(signal));
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
    });
    const operation = (async () => {
      let url = initial;
      const visited = new Set<string>();
      for (let hop = 0; ; hop++) {
        if (signal.aborted) throw cancellation(signal);
        if (visited.has(url.href)) throw new ForumError('UNSAFE_REDIRECT', 'The public forum returned a redirect loop.');
        visited.add(url.href);
        await this.pace(signal);
        if (signal.aborted) throw cancellation(signal);
        this.requests++;
        const response = await this.fetchImpl(url, {
          method: 'GET', headers: { Accept: 'text/html,application/rss+xml,application/xml;q=0.9', 'User-Agent': this.config.userAgent },
          redirect: 'manual', signal, credentials: 'omit',
        });
        if (signal.aborted) { this.cancel(response); throw cancellation(signal); }
        if (response.status >= 300 && response.status < 400) {
          this.cancel(response);
          if (hop >= MAX_REDIRECTS) throw new ForumError('UNSAFE_REDIRECT', 'The public forum returned too many redirects.');
          const location = response.headers.get('location');
          if (!location || /[\x00-\x20\x7f\\]/.test(location)) throw new ForumError('UNSAFE_REDIRECT', 'The public forum returned an invalid redirect.');
          let next: URL;
          try {
            const resolved = new URL(location, url);
            if (resolved.origin !== FORUM_ORIGIN || resolved.username || resolved.password) throw new Error('off origin');
            next = publicReadUrl(resolved.pathname + resolved.search + resolved.hash, true);
          } catch { throw new ForumError('UNSAFE_REDIRECT', 'The public forum attempted a redirect outside the supported public read routes.'); }
          this.redirects++; url = next; continue;
        }
        if (!response.ok) {
          this.cancel(response);
          const status = response.status;
          if (status === 429 || status >= 500) {
            const header = response.headers.get('retry-after');
            const retryAfterMs = this.retryAfter(header, attempt);
            const code = status === 429 ? 'RATE_LIMITED' : 'UPSTREAM_UNAVAILABLE';
            if (status === 429 || header !== null) {
              this.cooldownCode = code;
              this.cooldownUntil = Math.max(this.cooldownUntil, Date.now() + retryAfterMs);
            }
            throw new ForumError(code, status === 429 ? 'The public forum rate limit was reached.' : 'The public forum is temporarily unavailable.', { status, retryAfterMs });
          }
          if (status === 404 || status === 410) throw new ForumError('NOT_FOUND', 'The requested public forum page was not found.', { status });
          if (status === 401) throw new ForumError('LOGIN_REQUIRED', 'The forum requires authentication for this resource.', { status });
          if (status === 403) throw new ForumError('ACCESS_DENIED', 'The forum denied this public read request.', { status });
          throw new ForumError('HTTP_ERROR', 'The public forum returned an unsuccessful response.', { status });
        }
        const contentType = response.headers.get('content-type') ?? '';
        if (!/^(?:text\/(?:html|xml)|application\/(?:rss\+xml|atom\+xml|xml|xhtml\+xml))\b/i.test(contentType)) {
          this.cancel(response);
          throw new ForumError('UNEXPECTED_CONTENT', 'Expected a public forum HTML or XML page.');
        }
        const bytes = await this.readBytes(response, signal);
        const encoding = contentEncoding(bytes, contentType);
        let html: string;
        try { html = new TextDecoder(encoding, { fatal: true }).decode(bytes); }
        catch { throw new ForumError('INVALID_ENCODING', 'The public forum returned malformed encoded content.'); }
        if (!html.trim()) throw new ForumError('UNEXPECTED_CONTENT', 'The public forum returned an empty page.');
        inspectDocument(html);
        return { html, sourceUrl: url.href, encoding };
      }
    })();
    try { return await Promise.race([operation, aborted]); }
    catch (error) {
      if (error instanceof ForumError) throw error;
      if (signal.aborted) throw cancellation(signal);
      throw new ForumError('NETWORK_ERROR', 'The public forum could not be reached.');
    } finally { signal.removeEventListener('abort', abort); }
  }

  private cancel(response: Response): void { void response.body?.cancel().catch(() => undefined); }

  private retryAfter(header: string | null, attempt: number): number {
    if (header !== null) {
      const trimmed = header.trim();
      if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
        const ms = Number(trimmed) * 1000;
        if (Number.isFinite(ms)) return Math.min(ms, MAX_COOLDOWN_MS);
      }
      const date = Date.parse(trimmed);
      if (Number.isFinite(date)) return Math.min(Math.max(0, date - Date.now()), MAX_COOLDOWN_MS);
    }
    return Math.min(1000 * 2 ** attempt, MAX_RETRY_WAIT_MS);
  }

  private async readBytes(response: Response, signal: AbortSignal): Promise<Uint8Array> {
    if (signal.aborted) { this.cancel(response); throw cancellation(signal); }
    const declared = Number(response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > this.config.maxResponseBytes) {
      this.cancel(response);
      throw new ForumError('RESPONSE_TOO_LARGE', 'The forum page exceeds the configured byte limit.', { maxResponseBytes: this.config.maxResponseBytes });
    }
    const reader = response.body?.getReader();
    if (!reader) throw new ForumError('UNEXPECTED_CONTENT', 'The public forum returned an empty page.');
    const chunks: Uint8Array[] = [];
    let size = 0;
    const abort = () => { void reader.cancel().catch(() => undefined); };
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (signal.aborted) throw cancellation(signal);
        if (done) break;
        size += value.byteLength;
        if (size > this.config.maxResponseBytes) {
          void reader.cancel().catch(() => undefined);
          throw new ForumError('RESPONSE_TOO_LARGE', 'The forum page exceeds the configured byte limit.', { maxResponseBytes: this.config.maxResponseBytes });
        }
        chunks.push(value);
      }
    } finally { signal.removeEventListener('abort', abort); reader.releaseLock(); }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return bytes;
  }
}
