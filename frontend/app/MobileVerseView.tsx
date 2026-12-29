'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { VerseDiffResponse, VerseText } from './VerseText';
import { ChapterLink, chapterHref } from './comparison';
import TranslationHeading from './TranslationHeading';
import { WIDE_SCREEN_QUERY, arrowDirection } from './arrowKeys';

// A horizontal drag this long (px), and mostly sideways, counts as a swipe.
const SWIPE_MIN_DISTANCE = 50;

interface Props {
  verses: VerseDiffResponse[];
  book: string;
  bookName: string;
  chapter: number;
  /** The chapters before and after this one, possibly in another book. */
  prevChapter: ChapterLink | null;
  nextChapter: ChapterLink | null;
  translations: string[];
}

/**
 * Small-screen comparison: one verse at a time, the translations stacked.
 * Move with the buttons, by swiping or with ← / →; at either end of the
 * chapter they go on to the next or previous chapter, crossing into the
 * neighbouring book. The verse shown is kept in `?verse=`, so a
 * refresh or a shared link opens on it.
 */
export default function MobileVerseView({ verses, book, bookName, chapter, prevChapter, nextChapter, translations }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const verseParam = searchParams.get('verse');
  const rootRef = useRef<HTMLDivElement>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  // Index into `verses` that `?verse=` names; "last" names the chapter's last verse.
  const indexFor = (param: string | null): number | null => {
    if (param === 'last') return verses.length - 1;
    const i = verses.findIndex((v) => String(v.verse) === param);
    return i === -1 ? null : i;
  };

  const [index, setIndex] = useState(() => indexFor(verseParam) ?? 0);

  // Follow `?verse=` when something else changes it, such as a search result in
  // this chapter. When a change drops it (a translation change), stay put.
  const [seenParam, setSeenParam] = useState(verseParam);
  if (verseParam !== seenParam) {
    setSeenParam(verseParam);
    const i = indexFor(verseParam);
    if (i !== null && i !== index) setIndex(i);
  }

  const current = verses[Math.min(index, verses.length - 1)];
  const isFirst = index <= 0;
  const isLast = index >= verses.length - 1;

  // "Ch. 4" within this book, the full name ("Acts 1") when crossing into another.
  const chapterLabel = (target: ChapterLink) =>
    target.book === book ? `Ch. ${target.chapter}` : target.label;

  const showVerse = (i: number) => {
    setIndex(i);
    // Replace, not push: the Back button should leave the chapter, not step
    // back through every verse read.
    const url = new URL(window.location.href);
    url.searchParams.set('verse', String(verses[i].verse));
    window.history.replaceState(window.history.state, '', url);
    // A long verse may have been scrolled past its top; bring the new one into view.
    const top = rootRef.current?.getBoundingClientRect().top ?? 0;
    if (top < 0) rootRef.current?.scrollIntoView({ block: 'start' });
  };

  const goPrev = () => {
    if (!isFirst) showVerse(index - 1);
    else if (prevChapter) router.push(chapterHref(prevChapter, translations, 'last'));
  };

  const goNext = () => {
    if (!isLast) showVerse(index + 1);
    else if (nextChapter) router.push(chapterHref(nextChapter, translations));
  };

  // ← / → step through verses while this view is the one showing. The latest
  // goPrev/goNext are read through a ref so the listener is added only once.
  const navigate = useRef({ goPrev, goNext });
  useEffect(() => {
    navigate.current = { goPrev, goNext };
  });
  useEffect(() => {
    const wide = window.matchMedia(WIDE_SCREEN_QUERY);
    const onKeyDown = (e: KeyboardEvent) => {
      if (wide.matches) return;
      const direction = arrowDirection(e);
      if (!direction) return;
      e.preventDefault();
      if (direction === 'prev') navigate.current.goPrev();
      else navigate.current.goNext();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    touchStart.current = { x: t.clientX, y: t.clientY };
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < SWIPE_MIN_DISTANCE || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (dx < 0) goNext();
    else goPrev();
  };

  const navButton =
    'flex-1 min-w-0 flex justify-center items-center min-h-11 px-3 rounded-md border border-zinc-800 bg-zinc-900 text-sm text-zinc-300 active:bg-zinc-800 disabled:opacity-40';

  return (
    <div ref={rootRef} className="flex flex-col gap-4 scroll-mt-4">
      {/* Navigation */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={goPrev}
          disabled={isFirst && !prevChapter}
          className={navButton}
          aria-label={isFirst && prevChapter ? 'Previous chapter' : 'Previous verse'}
        >
          <span className="truncate">‹ {isFirst && prevChapter ? chapterLabel(prevChapter) : 'Prev'}</span>
        </button>

        <select
          value={index}
          onChange={(e) => showVerse(Number(e.target.value))}
          aria-label="Verse"
          className="flex-1 min-h-11 border border-zinc-800 rounded-md px-2 bg-zinc-900 text-zinc-200 text-sm text-center outline-none focus:border-zinc-600"
        >
          {verses.map((v, i) => (
            <option key={v.verse} value={i}>
              {bookName} {chapter}:{v.verse}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={goNext}
          disabled={isLast && !nextChapter}
          className={navButton}
          aria-label={isLast && nextChapter ? 'Next chapter' : 'Next verse'}
        >
          <span className="truncate">{isLast && nextChapter ? chapterLabel(nextChapter) : 'Next'} ›</span>
        </button>
      </div>

      {/* The verse in every translation. pan-y leaves vertical scrolling to the
          browser and hands horizontal drags to the swipe handler. */}
      <div
        className="group flex flex-col gap-3 touch-pan-y"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        onTouchCancel={() => (touchStart.current = null)}
        aria-live="polite"
      >
        {translations.map((_, i) => (
          <section key={i} className="p-4 rounded-lg border border-zinc-800/70 bg-zinc-900/40">
            <h2 className="mb-2 flex justify-between gap-2 text-xs font-mono text-zinc-500 select-none">
              <TranslationHeading book={book} chapter={chapter} translations={translations} index={i} />
              <span>{current.verse}</span>
            </h2>
            <p className="text-lg leading-relaxed">
              <VerseText tokens={current.texts[i]} />
            </p>
          </section>
        ))}
      </div>

      <p className="text-center text-xs text-zinc-600 select-none">
        Verse {index + 1} of {verses.length} · swipe to move
      </p>
    </div>
  );
}
