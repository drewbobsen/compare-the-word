import { Suspense } from 'react';
import ControlBar from './ControlBar';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import SearchOverlay from './SearchOverlay';
import VerseAnchor from './VerseAnchor';
import MobileVerseView from './MobileVerseView';
import { VerseDiffResponse, VerseText } from './VerseText';
import { fetchJson } from './api';
import ChapterNav from './ChapterNav';
import { BookInfo, ChapterLink, ChapterRef, SearchParams, TranslationInfo, adjacentChapters, resolveComparison } from './comparison';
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

// Both fetches are cached and shared with the page, so metadata and page
// resolve the URL against the same lists.
async function fetchLists() {
  return Promise.all([
    fetchJson<BookInfo[]>('/api/books', { cache: 'force-cache' }),
    fetchJson<TranslationInfo[]>('/api/translations', { cache: 'force-cache' }),
  ]);
}

export async function generateMetadata({
  searchParams,
}:{
  searchParams: Promise<SearchParams>;
}): Promise<Metadata> {
  const params = await searchParams;
  const [books, translations] = await fetchLists();

  // API unavailable: nothing can be checked, so describe nothing from the URL
  // and keep this temporary page out of search results.
  if (!books || !translations) {
    return { robots: { index: false } };
  }

  const comparison = resolveComparison(params, books, translations);
  if (!comparison) notFound();

  const { book: bookCode, chapter } = comparison;
  const t1 = comparison.t1.toUpperCase();
  const t2 = comparison.t2.toUpperCase();

  const bookName = BOOK_MAP[bookCode] ?? bookCode;
  const canonicalUrl = `https://comparetheword.app/?book=${encodeURIComponent(bookCode)}&chapter=${chapter}&t1=${encodeURIComponent(comparison.t1)}&t2=${encodeURIComponent(comparison.t2)}`;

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
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const [rawBooks, translations] = await fetchLists();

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

  const comparison = resolveComparison(params, rawBooks, translations);
  if (!comparison) notFound();
  const { book, chapter, t1: currentT1, t2: currentT2 } = comparison;

  const sortedBooks = rawBooks.sort((a, b) => canonicalRank(a.book) - canonicalRank(b.book));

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

  // Neighbouring chapters, crossing book boundaries, named for their buttons.
  const withLabel = (ref: ChapterRef | null): ChapterLink | null =>
    ref && { ...ref, label: `${BOOK_MAP[ref.book] ?? ref.book} ${ref.chapter}` };
  const adjacent = adjacentChapters(sortedBooks, book, chapter);
  const prevChapter = withLabel(adjacent.prev);
  const nextChapter = withLabel(adjacent.next);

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

      {/* Keyed by chapter: the chapter scrolls inside <main>, not the window,
          so Next.js would otherwise keep the old scroll position and open the
          next chapter at the bottom. A translation change keeps its place. */}
      <main key={`${book}-${chapter}`} className="flex-1 overflow-y-auto p-4 lg:p-8 custom-scrollbar">
        <SearchOverlay translation={currentT1} t2={currentT2} />
        <Suspense fallback={null}>
          <VerseAnchor />
        </Suspense>
        <div className="max-w-6xl mx-auto pb-4">
          <ChapterNav prev={prevChapter} next={nextChapter} t1={currentT1} t2={currentT2} position="top" />
          {versesFailed ? (
            <div className="text-zinc-500 mt-8">This chapter couldn&apos;t be loaded right now. Please try again in a moment.</div>
          ) : verses.length === 0 ? (
            <div className="text-zinc-500 mt-8">No verses found.</div>
          ) : (
            <>
            {/* Small screens: one verse at a time. Keyed by chapter so moving
                to another chapter starts fresh, while a translation change
                stays on the same verse. */}
            <div className="md:hidden">
              <MobileVerseView
                key={`${book}-${chapter}`}
                verses={verses}
                book={book}
                bookName={BOOK_MAP[book] ?? book}
                chapter={chapter}
                prevChapter={prevChapter}
                nextChapter={nextChapter}
                t1={currentT1}
                t2={currentT2}
              />
            </div>

            {/* Wider screens: the whole chapter side by side. Always rendered,
                so the full chapter text is in the page for search engines. */}
            <div className="hidden md:grid grid-cols-2 gap-x-8 lg:gap-x-12 gap-y-4">
              {verses.map((verseData) => (
                <div key={verseData.verse} className="contents group">
                  
                  {/* Left Column */}
                  <div
                    id={`verse-${verseData.verse}`}
                    className="flex gap-4 p-3 rounded-lg transition-colors group-hover:bg-zinc-900/80"
                  >
                    <span className="text-xs font-mono text-zinc-600 mt-1.5 shrink-0 select-none group-hover:text-zinc-400">
                      {verseData.verse}
                    </span>
                    <p className="text-lg leading-relaxed">
                      <VerseText tokens={verseData.text_1} />
                    </p>
                  </div>

                  {/* Right Column */}
                  <div className="flex gap-4 p-3 rounded-lg transition-colors group-hover:bg-zinc-900/80">
                    <span className="text-xs font-mono text-zinc-600 mt-1.5 shrink-0 select-none group-hover:text-zinc-400">
                      {verseData.verse}
                    </span>
                    <p className="text-lg leading-relaxed">
                      <VerseText tokens={verseData.text_2} />
                    </p>
                  </div>

                </div>
              ))}
            </div>
            </>
          )}
          <ChapterNav prev={prevChapter} next={nextChapter} t1={currentT1} t2={currentT2} position="bottom" />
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