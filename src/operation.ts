import { ForumError } from './errors.js';

export const TOOL_DEADLINE_MS = 75_000;

export function cancellation(signal?: AbortSignal): ForumError {
  return signal?.reason instanceof ForumError ? signal.reason : new ForumError('CANCELLED', 'The public forum read was cancelled.');
}

/** One bounded budget shared by every read composing a tool call. */
export function operation(parent?: AbortSignal, timeoutMs = TOOL_DEADLINE_MS) {
  const controller = new AbortController();
  const abort = () => controller.abort(cancellation(parent));
  parent?.addEventListener('abort', abort, { once: true });
  if (parent?.aborted) abort();
  const timer = setTimeout(() => controller.abort(new ForumError('TIMEOUT', 'The public research operation exceeded its total deadline.', { timeoutMs })), timeoutMs);
  return { signal: controller.signal, close() { clearTimeout(timer); parent?.removeEventListener('abort', abort); } };
}

export async function runRead<T>(signal: AbortSignal, task: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const scope = operation(signal);
  try { return await task(scope.signal); }
  finally { scope.close(); }
}
