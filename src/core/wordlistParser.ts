/**
 * Parse raw wordlist text (plain lines, CSV, or MaiMemo exported text)
 * into deduplicated, normalized lowercase English word keys.
 */
export function parseWordlistText(rawText: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const rawLine of rawText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) {
      continue;
    }

    // Handle CSV/TSV or "word - meaning" / "word\tmeaning" formats
    const firstCol = line.split(/[\t,;，；]/)[0]?.trim() ?? '';
    // Strip leading numbering like "1. apple" or "1) apple"
    const stripped = firstCol.replace(/^\d+[.)、\s]+/, '').trim();

    // Extract leading English word or short hyphenated/spaced phrase
    const match = stripped.match(/^([A-Za-z][A-Za-z' -]{0,48}[A-Za-z]|[A-Za-z])$/);
    const candidate = match ? match[1] : stripped.match(/^[A-Za-z][A-Za-z'-]{0,40}/)?.[0];
    if (!candidate) {
      continue;
    }

    const normalized = candidate.trim().replace(/\s+/g, ' ').toLowerCase();
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    result.push(normalized);
  }

  return result;
}
