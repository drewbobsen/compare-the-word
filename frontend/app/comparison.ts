import { DEFAULT_BOOK, DEFAULT_CHAPTER, defaultTranslations } from './defaults';

export interface BookInfo {
  book: string;
  chapter_count: number;
}

export interface TranslationInfo {
  code: string;
  name: string;
}

/** A book, chapter and pair of translations known to exist. */
export interface Comparison {
  book: string;
  chapter: number;
  t1: string;
  t2: string;
}

export type SearchParams = { [key: string]: string | string[] | undefined };

/**
 * Works out which comparison the URL asks for, filling in defaults for missing
 * values. Returns null when any value is unknown: an unlisted book or
 * translation, a chapter the book doesn't have, or a repeated parameter.
 * Only checked values reach the page title and canonical URL, so arbitrary
 * query-string text can't end up in indexable pages (#24).
 */
export function resolveComparison(
  params: SearchParams,
  books: BookInfo[],
  translations: TranslationInfo[],
): Comparison | null {
  const bookParam = single(params.book);
  const chapterParam = single(params.chapter);
  const t1Param = single(params.t1);
  const t2Param = single(params.t2);
  if (bookParam === null || chapterParam === null || t1Param === null || t2Param === null) return null;

  const bookCode = bookParam ?? (books.some((b) => b.book === DEFAULT_BOOK) ? DEFAULT_BOOK : books[0]?.book);
  const book = books.find((b) => b.book === bookCode);
  if (!book) return null;

  let chapter = DEFAULT_CHAPTER;
  if (chapterParam !== undefined) {
    if (!/^[1-9][0-9]{0,3}$/.test(chapterParam)) return null;
    chapter = Number(chapterParam);
  }
  if (chapter > book.chapter_count) return null;

  const [defaultT1, defaultT2] = defaultTranslations(translations.map((t) => t.code));
  const t1 = t1Param === undefined ? defaultT1 : findTranslation(t1Param, translations);
  const t2 = t2Param === undefined ? defaultT2 : findTranslation(t2Param, translations);
  if (!t1 || !t2) return null;

  return { book: book.book, chapter, t1, t2 };
}

/** A parameter's single value: undefined when absent or empty, null when repeated. */
function single(value: string | string[] | undefined): string | undefined | null {
  if (Array.isArray(value)) return null;
  return value || undefined;
}

/** The listed translation code matching `code`, ignoring case. */
function findTranslation(code: string, translations: TranslationInfo[]): string | undefined {
  const wanted = code.toLowerCase();
  return translations.find((t) => t.code.toLowerCase() === wanted)?.code;
}

/** A chapter of a book, e.g. John 3. */
export interface ChapterRef {
  book: string;
  chapter: number;
}

/** A neighbouring chapter with its display name, e.g. "Acts 1". */
export interface ChapterLink extends ChapterRef {
  label: string;
}

/**
 * The chapters before and after `book` `chapter` in reading order, crossing
 * into the neighbouring book at either end. `books` must be in Bible order.
 * Null before the first chapter of the first book and after the last.
 */
export function adjacentChapters(
  books: BookInfo[],
  book: string,
  chapter: number,
): { prev: ChapterRef | null; next: ChapterRef | null } {
  const i = books.findIndex((b) => b.book === book);
  if (i === -1) return { prev: null, next: null };

  let prev: ChapterRef | null = null;
  if (chapter > 1) prev = { book, chapter: chapter - 1 };
  else if (i > 0) prev = { book: books[i - 1].book, chapter: books[i - 1].chapter_count };

  let next: ChapterRef | null = null;
  if (chapter < books[i].chapter_count) next = { book, chapter: chapter + 1 };
  else if (i < books.length - 1) next = { book: books[i + 1].book, chapter: 1 };

  return { prev, next };
}

/** The page URL for a chapter; `verse` may be a number or "last". */
export function chapterHref(ref: ChapterRef, t1: string, t2: string, verse?: string): string {
  const params = new URLSearchParams({ book: ref.book, chapter: String(ref.chapter), t1, t2 });
  if (verse) params.set('verse', verse);
  return `/?${params.toString()}`;
}
