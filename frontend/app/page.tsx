import { Suspense } from 'react';
import ControlBar from './ControlBar';
import { Metadata } from 'next';
import SearchOverlay from './SearchOverlay';
import VerseAnchor from './VerseAnchor';
import { fetchJson } from './api';
import { DEFAULT_BOOK, DEFAULT_CHAPTER, defaultTranslations } from './defaults';
// 1. UPDATED Interfaces for the Diff Engine
export interface DiffToken {
  text: string;
  has_diff: boolean;
}

export interface VerseDiffResponse {
  verse: number;
  text_1: DiffToken[];
  text_2: DiffToken[];
}

interface BookInfo {
  book: string;
  chapter_count: number;
}

interface TranslationInfo {
  code: string;
  name: string;
}

export interface SearchResult {
  book: string;
  chapter: number;
  verse: number;
  text: string;
  highlight: string | null;
}

// 2. The OSIS Translation Map 
const BOOK_MAP: Record<string, string> = {
  // Old Testament
  "Gen": "Genesis",
  "Exod": "Exodus",
  "Lev": "Leviticus",
  "Num": "Numbers",
  "Deut": "Deuteronomy",
  "Josh": "Joshua",
  "Judg": "Judges",
  "Ruth": "Ruth",
  "1Sam": "1 Samuel",
  "2Sam": "2 Samuel",
  "1Kgs": "1 Kings",
  "2Kgs": "2 Kings",
  "1Chr": "1 Chronicles",
  "2Chr": "2 Chronicles",
  "Ezra": "Ezra",
  "Neh": "Nehemiah",
  "Esth": "Esther",
  "Job": "Job",
  "Ps": "Psalms",
  "Prov": "Proverbs",
  "Eccl": "Ecclesiastes",
  "Song": "Song of Solomon",
  "Isa": "Isaiah",
  "Jer": "Jeremiah",
  "Lam": "Lamentations",
  "Ezek": "Ezekiel",
  "Dan": "Daniel",
  "Hos": "Hosea",
  "Joel": "Joel",
  "Amos": "Amos",
  "Obad": "Obadiah",
  "Jonah": "Jonah",
  "Mic": "Micah",
  "Nah": "Nahum",
  "Hab": "Habakkuk",
  "Zeph": "Zephaniah",
  "Hag": "Haggai",
  "Zech": "Zechariah",
  "Mal": "Malachi",

  // New Testament
  "Matt": "Matthew",
  "Mark": "Mark",
  "Luke": "Luke",
  "John": "John",
  "Acts": "Acts",
  "Rom": "Romans",
  "1Cor": "1 Corinthians",
  "2Cor": "2 Corinthians",
  "Gal": "Galatians",
  "Eph": "Ephesians",
  "Phil": "Philippians",
  "Col": "Colossians",
  "1Thess": "1 Thessalonians",
  "2Thess": "2 Thessalonians",
  "1Tim": "1 Timothy",
  "2Tim": "2 Timothy",
  "Titus": "Titus",
  "Phlm": "Philemon",
  "Heb": "Hebrews",
  "Jas": "James",
  "1Pet": "1 Peter",
  "2Pet": "2 Peter",
  "1John": "1 John",
  "2John": "2 John",
  "3John": "3 John",
  "Jude": "Jude",
  "Rev": "Revelation",

  // Deuterocanonical
  "Tob": "Tobit",
  "Jdt": "Judith",
  "Wis": "Wisdom of Solomon",
  "Sir": "Sirach (Ecclesiasticus)",
  "Bar": "Baruch",
  "EpJer": "Epistle of Jeremiah",
  "AddDan": "Additions to Daniel",
  "Sus": "Susanna",
  "BelTh": "Bel and the Dragon",
  "1Macc": "1 Maccabees",
  "2Macc": "2 Maccabees",
  "3Macc": "3 Maccabees",
  "4Macc": "4 Maccabees",
  "1Esd": "1 Esdras",
  "PrMan": "Prayer of Manasseh",
  "Ps151": "Psalm 151",
  "Lao": "Epistle to the Laodiceans",
  "PssSol": "Psalms of Solomon",
};

const CANONICAL_ORDER = Object.keys(BOOK_MAP);

// Position of a book in Bible order. Books missing from BOOK_MAP go after all known books.
const canonicalRank = (book: string) => {
  const index = CANONICAL_ORDER.indexOf(book);
  return index === -1 ? CANONICAL_ORDER.length : index;
};

// NEW: Helper function to render the diff tokens
const renderTokens = (tokens: DiffToken[]) => {
  // Fallback if a verse is entirely missing from a translation
  if (!tokens || tokens.length === 0) {
    return <span className="italic text-zinc-600">Omitted</span>;
  }

  return tokens.map((token, index) => (
    <span
      key={index}
      className={
        token.has_diff
          ? "diff-token text-zinc-200 font-medium decoration-zinc-600 underline underline-offset-4 cursor-default rounded px-0.5 transition-all duration-200 group-has-[.diff-token:hover]:text-white group-has-[.diff-token:hover]:bg-zinc-700 group-has-[.diff-token:hover]:decoration-zinc-300"
          : "text-zinc-500 transition-colors hover:text-zinc-400"
      }
    >
      {token.text}
    </span>
  ));
};

export async function generateMetadata({
  searchParams,
}:{
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}): Promise<Metadata> {
  const params = await searchParams;

  // Same cached request as the page's, so metadata and page pick the same defaults.
  const translations = await fetchJson<TranslationInfo[]>('/api/translations', { cache: 'force-cache' });
  const [defaultT1, defaultT2] = defaultTranslations(translations?.map((t) => t.code));

  const bookCode = (params.book as string) || DEFAULT_BOOK;
  const chapter = Number(params.chapter) || DEFAULT_CHAPTER;
  const t1 = ((params.t1 as string) || defaultT1).toUpperCase();
  const t2 = ((params.t2 as string) || defaultT2).toUpperCase();

  const bookName = BOOK_MAP[bookCode] || "Genesis";
  const canonicalUrl = `https://comparetheword.app/?book=${bookCode}&chapter=${chapter}&t1=${t1.toLowerCase()}&t2=${t2.toLowerCase()}`;

  return {
    title: `${bookName} ${chapter}: ${t1} vs ${t2} | CompareTheWord`,
    description: `Read and Compare ${bookName} chapter ${chapter} side-by-side in the ${t1} and ${t2} translations. Spot the Differences Instantly!`,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title: `${bookName} ${chapter} Comparison`,
      description: `Side-by-side comparison of ${t1} and ${t2}.`,
      url: canonicalUrl,
      siteName: 'CompareTheWord',
      locale: 'en_US',
      type: 'website',
    }
  }
}

export default async function ComparePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>; 
}) {
  const params = await searchParams;

  const book = (params.book as string) || DEFAULT_BOOK;
  const chapter = Number(params.chapter) || DEFAULT_CHAPTER;

  const [rawBooks, translations] = await Promise.all([
    fetchJson<BookInfo[]>('/api/books', { cache: 'force-cache' }),
    fetchJson<TranslationInfo[]>('/api/translations', { cache: 'force-cache' }),
  ]);

  if (!rawBooks || !translations) {
    return (
      <div className="flex flex-col items-center justify-center h-screen gap-4 bg-zinc-950 text-zinc-300 font-sans p-8 text-center">
        <h1 className="font-bold text-lg tracking-tight text-zinc-100">COMPARETHEWORD</h1>
        <p className="text-zinc-400">The service is temporarily unavailable. Please try again in a moment.</p>
        <a
          href=""
          className="text-sm text-zinc-500 hover:text-zinc-300 decoration-zinc-700 underline underline-offset-4 transition-colors duration-200"
        >
          Try again
        </a>
      </div>
    );
  }

  const sortedBooks = rawBooks.sort((a, b) => canonicalRank(a.book) - canonicalRank(b.book));

  const [defaultT1, defaultT2] = defaultTranslations(translations.map((t) => t.code));
  const currentT1 = (params.t1 as string) || defaultT1;
  const currentT2 = (params.t2 as string) || defaultT2;

  // Update verse array to expect the new Diff objects
  let verses: VerseDiffResponse[] = [];
  let versesFailed = false;
  if (currentT1 && currentT2) {
    const path = `/api/compare?book=${encodeURIComponent(book)}&chapter=${chapter}&t1=${encodeURIComponent(currentT1)}&t2=${encodeURIComponent(currentT2)}`;
    const result = await fetchJson<VerseDiffResponse[]>(path, { cache: 'no-store' });
    if (result) {
      verses = result;
    } else {
      versesFailed = true;
    }
  }

  const currentBookData = sortedBooks.find((b) => b.book === book);
  const chapterCount = currentBookData ? currentBookData.chapter_count : 1;

  return (
    <div className="flex flex-col h-screen overflow-hidden bg-zinc-950 text-zinc-300 font-sans selection:bg-zinc-700">
      
      {/* The ControlBar naturally keeps the Book/Chapter selectors grouped as configured */}
      <ControlBar 
        books={sortedBooks}
        translations={translations}
        currentBook={book}
        currentChapter={chapter}
        currentT1={currentT1}
        currentT2={currentT2}
        chapterCount={chapterCount}
        bookMap={BOOK_MAP}
      />

      <main className="flex-1 overflow-y-auto p-4 lg:p-8 custom-scrollbar">
        <SearchOverlay translation={currentT1} t2={currentT2} />
        <Suspense fallback={null}>
          <VerseAnchor />
        </Suspense>
        <div className="max-w-6xl mx-auto overflow-x-auto pb-4">
          {versesFailed ? (
            <div className="text-zinc-500 mt-8">This chapter couldn&apos;t be loaded right now. Please try again in a moment.</div>
          ) : verses.length === 0 ? (
            <div className="text-zinc-500 mt-8">No verses found.</div>
          ) : (
            <div className="min-w-[600px] lg:min-w-0 grid grid-cols-2 gap-x-8 lg:gap-x-12 gap-y-4">
              {verses.map((verseData) => (
                <div key={verseData.verse} className="contents group">
                  
                  {/* Left Column - Updated to use renderTokens */}
                  <div
                    id={`verse-${verseData.verse}`}
                    className="flex gap-4 p-3 rounded-lg transition-colors group-hover:bg-zinc-900/80"
                  >
                    <span className="text-xs font-mono text-zinc-600 mt-1.5 shrink-0 select-none group-hover:text-zinc-400">
                      {verseData.verse}
                    </span>
                    <p className="text-lg leading-relaxed">
                      {renderTokens(verseData.text_1)}
                    </p>
                  </div>

                  {/* Right Column - Updated to use renderTokens */}
                  <div className="flex gap-4 p-3 rounded-lg transition-colors group-hover:bg-zinc-900/80">
                    <span className="text-xs font-mono text-zinc-600 mt-1.5 shrink-0 select-none group-hover:text-zinc-400">
                      {verseData.verse}
                    </span>
                    <p className="text-lg leading-relaxed">
                      {renderTokens(verseData.text_2)}
                    </p>
                  </div>

                </div>
              ))}
            </div>
          )}
        </div>
        {/* NON-OBSTRUCTIVE FOOTER */}
        <footer className="mt-16 mb-4 text-center">
          <p className="text-sm text-zinc-600">
            CompareTheWord is open-source.
          </p>
          <div className="mt-2 flex items-center justify-center space-x-3 text-sm text-zinc-500">
            <a 
              href="https://github.com/drewbobsen/compare-the-word" 
              target="_blank" 
              rel="noopener noreferrer"
              className="hover:text-zinc-300 decoration-zinc-700 underline underline-offset-4 transition-colors duration-200"
            >
              Contribute on GitHub
            </a>
            <a
              href="https://drewbobsen.com"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-zinc-300 decoration-zinc-700 underline underline-offset-4 transition-colors duration-200"
            >
              Maintained by DrewBobsen
            </a>
          </div>
        </footer>
      </main>
    </div>
  );
}