'use client';

import { useRouter } from 'next/navigation';
import { MAX_TRANSLATIONS, MIN_TRANSLATIONS, chapterHref } from './comparison';
import type { BookInfo, Comparison, TranslationInfo } from './comparison';

interface Props {
  books: BookInfo[];
  translations: TranslationInfo[];
  currentBook: string;
  currentChapter: number;
  /** Codes of the translations shown, base first. */
  currentTranslations: string[];
  chapterCount: number;
  bookMap: Record<string, string>;
}

export default function ControlBar({ 
  books, 
  translations, 
  currentBook, 
  currentChapter, 
  currentTranslations, 
  chapterCount, 
  bookMap 
}: Props) {
  const router = useRouter();
  const chapters = Array.from({ length: chapterCount }, (_, i) => i + 1);

  // This function updates the URL parameters when a dropdown changes
  const updateParams = (updates: Partial<Comparison>) => {
    const ref = { book: updates.book ?? currentBook, chapter: updates.chapter ?? currentChapter };
    router.push(chapterHref(ref, updates.translations ?? currentTranslations)); // Triggers a server-side re-render!
  };

  const addTranslation = () => {
    // Start the new column on a translation that isn't shown yet, if there is one.
    const next = translations.find((t) => !currentTranslations.includes(t.code)) ?? translations[0];
    updateParams({ translations: [...currentTranslations, next.code] });
  };

  const selectClass =
    'min-w-0 border border-zinc-800 rounded-md p-2 bg-zinc-900 text-zinc-200 font-medium text-sm lg:text-base outline-none focus:border-zinc-600';
  // Capped on desktop so the controls fit on one row where possible.
  const [translationWidth, bookWidth] =
    currentTranslations.length > MIN_TRANSLATIONS
      ? ['lg:max-w-44', 'lg:max-w-40']
      : ['lg:max-w-52 xl:max-w-none', 'lg:max-w-40 xl:max-w-none'];
  const buttonClass =
    'shrink-0 px-3 border border-zinc-800 rounded-md bg-zinc-900 text-sm text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 transition-colors';

  const translationSelect = (index: number) => (
    <select
      value={currentTranslations[index]}
      onChange={(e) => updateParams({ translations: currentTranslations.map((code, i) => (i === index ? e.target.value : code)) })}
      aria-label={index === 0 ? 'Base translation' : `Translation ${index + 1}`}
      className={`${selectClass} flex-1 ${translationWidth}`}
    >
      {translations.map((t) => (
        <option key={t.code} value={t.code}>{t.name}</option>
      ))}
    </select>
  );

  return (
<header className="bg-zinc-950/90 backdrop-blur-sm border-b border-zinc-800 p-4 lg:px-8 lg:min-h-20 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shrink-0 z-20">
      <h1 className="font-bold text-lg tracking-tight text-zinc-100 text-center lg:text-left">
        COMPARETHEWORD
      </h1>
      
      {/* 2-column Grid on Mobile, Horizontal Row on Desktop (wrapping if it runs out of room) */}
      <div className="grid grid-cols-2 lg:flex lg:flex-wrap lg:justify-end gap-2">
        {/* Translation 1, the base */}
        <div className="order-3 lg:order-1 flex min-w-0">{translationSelect(0)}</div>

        {/* Book */}
        <select 
          value={currentBook} 
          onChange={(e) => updateParams({ book: e.target.value, chapter: 1 })}
          aria-label="Book"
          className={`order-1 lg:order-2 ${selectClass} ${bookWidth}`}
        >
          {books.map((b) => (
            <option key={b.book} value={b.book}>{bookMap[b.book] || b.book}</option>
          ))}
        </select>

        {/* Chapter */}
        <select 
          value={currentChapter} 
          onChange={(e) => updateParams({ chapter: Number(e.target.value) })}
          aria-label="Chapter"
          className={`order-2 lg:order-3 ${selectClass}`}
        >
          {chapters.map((num) => (
            <option key={num} value={num}>Ch. {num}</option>
          ))}
        </select>

        {/* The other translations; any past the second can be removed */}
        {currentTranslations.slice(1).map((code, i) => {
          const index = i + 1;
          return (
            <div key={index} className="order-4 flex min-w-0 gap-1">
              {translationSelect(index)}
              {index >= MIN_TRANSLATIONS && (
                <button
                  type="button"
                  onClick={() => updateParams({ translations: currentTranslations.filter((_, j) => j !== index) })}
                  aria-label={`Remove ${code.toUpperCase()}`}
                  title="Remove this translation"
                  className={buttonClass}
                >
                  ✕
                </button>
              )}
            </div>
          );
        })}

        {currentTranslations.length < MAX_TRANSLATIONS && (
          <button
            type="button"
            onClick={addTranslation}
            aria-label="Add a translation"
            title="Add a translation"
            className={`order-5 min-h-10 ${currentTranslations.length % 2 === 0 ? 'col-span-2' : ''} ${buttonClass}`}
          >
            + <span className="lg:hidden">Add translation</span>
          </button>
        )}
      </div>
    </header>
  );
}
