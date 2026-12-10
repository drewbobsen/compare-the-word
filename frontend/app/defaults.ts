// Shown when the URL doesn't specify them. Used by the page, its metadata and
// the sitemap, so they all describe the same comparison.
export const DEFAULT_BOOK = "Gen";
export const DEFAULT_CHAPTER = 1;
export const DEFAULT_T1 = "kjv";
export const DEFAULT_T2 = "web";

/**
 * The two translations to show when the URL doesn't name them. Uses the
 * preferred defaults when the database has them, and otherwise falls back to
 * the first available translations, so missing data can't leave the page empty.
 * With no list (API unavailable), returns the preferred defaults.
 */
export function defaultTranslations(available: string[] | null | undefined): [string, string] {
  if (!available || available.length === 0) return [DEFAULT_T1, DEFAULT_T2];

  const t1 = available.includes(DEFAULT_T1) ? DEFAULT_T1 : available[0];
  const t2 = available.includes(DEFAULT_T2) && DEFAULT_T2 !== t1
    ? DEFAULT_T2
    : available.find((code) => code !== t1) ?? t1;
  return [t1, t2];
}
