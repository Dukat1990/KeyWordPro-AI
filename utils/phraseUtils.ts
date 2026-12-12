const COMBINING_MARKS_CHECK_RE = /[\u0300-\u036f]/;
const INVISIBLE_CHARS_CHECK_RE = /[\u200B-\u200D\uFEFF\u00AD]/;
const INVISIBLE_CHARS_STRIP_RE = /[\u200B-\u200D\uFEFF\u00AD]/g;
const DIRTY_WHITESPACE_CHECK_RE = /[^\S ]|  /;
const MULTI_WHITESPACE_RE = /\s+/g;

const NORM_CACHE_MAX = 60000;
const normCache = new Map<string, string>();

/**
 * Canonical phrase normalization for exact duplicate detection across groups and within groups.
 * Normalizes Unicode composition (NFC), strips invisible zero-width chars, trims,
 * lowercases, and collapses all whitespace variants (including NBSP, tabs, newlines, multiple spaces).
 */
export function normalizePhraseForMatch(text: string): string {
  if (!text) return '';
  const cached = normCache.get(text);
  if (cached !== undefined) return cached;

  let s = text;
  if (COMBINING_MARKS_CHECK_RE.test(s)) {
    s = s.normalize('NFC');
  }
  if (INVISIBLE_CHARS_CHECK_RE.test(s)) {
    s = s.replace(INVISIBLE_CHARS_STRIP_RE, '');
  }
  s = s.trim().toLowerCase();
  if (!s) {
    if (text.length <= 200) {
      if (normCache.size >= NORM_CACHE_MAX) normCache.clear();
      normCache.set(text, '');
    }
    return '';
  }
  if (DIRTY_WHITESPACE_CHECK_RE.test(s)) {
    s = s.replace(MULTI_WHITESPACE_RE, ' ');
  }

  if (text.length <= 200) {
    if (normCache.size >= NORM_CACHE_MAX) normCache.clear();
    normCache.set(text, s);
  }
  return s;
}
