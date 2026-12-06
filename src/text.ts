/** Offsets and budgets use UTF-16 units, but chunks never bisect a scalar. */
export function isTextBoundary(text: string, offset: number): boolean {
  if (offset <= 0 || offset >= text.length) return true;
  const previous = text.charCodeAt(offset - 1), next = text.charCodeAt(offset);
  return !(previous >= 0xd800 && previous <= 0xdbff && next >= 0xdc00 && next <= 0xdfff);
}

export function textBoundaryBefore(text: string, offset: number): number {
  const end = Math.max(0, Math.min(text.length, Math.floor(offset)));
  return isTextBoundary(text, end) ? end : end - 1;
}

export function textPrefix(text: string, maxUnits: number): string {
  return text.slice(0, textBoundaryBefore(text, maxUnits));
}
