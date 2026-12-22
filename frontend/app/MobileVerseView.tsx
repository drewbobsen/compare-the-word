'use client';

import { useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { VerseDiffResponse, VerseText } from './VerseText';

// A horizontal drag this long (px), and mostly sideways, counts as a swipe.
const SWIPE_MIN_DISTANCE = 50;

interface Props {
  verses: VerseDiffResponse[];
  book: string;
  bookName: string;
  chapter: number;
  chapterCount: number;
  t1: string;
  t2: string;
}

/**
 * Small-screen comparison: one verse at a time, the two translations stacked.
 * Move with the buttons or by swiping; at either end of the chapter they go on
 * to the next or previous chapter. The verse shown is kept in `?verse=`, so a
 * refresh or a shared link opens on it.
 */
export default function MobileVerseView({ verses, book, bookName, chapter, chapterCount, t1, t2 }: Props) {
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
  const hasPrevChapter = chapter > 1;
  const hasNextChapter = chapter < chapterCount;

  const chapterUrl = (target: number, verse?: string) => {
    const params = new URLSearchParams({ book, chapter: String(target), t1, t2 });
    if (verse) params.set('verse', verse);
    return `/?${params.toString()}`;
  };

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
    else if (hasPrevChapter) router.push(chapterUrl(chapter - 1, 'last'));
  };

  const goNext = () => {
    if (!isLast) showVerse(index + 1);
    else if (hasNextChapter) router.push(chapterUrl(chapter + 1));
  };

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
    'flex-1 min-h-11 px-3 rounded-md border border-zinc-800 bg-zinc-900 text-sm text-zinc-300 active:bg-zinc-800 disabled:opacity-40';

  return (
    <div ref={rootRef} className="flex flex-col gap-4 scroll-mt-4">
      {/* Navigation */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={goPrev}
          disabled={isFirst && !hasPrevChapter}
          className={navButton}
          aria-label={isFirst ? 'Previous chapter' : 'Previous verse'}
        >
          ‹ {isFirst && hasPrevChapter ? `Ch. ${chapter - 1}` : 'Prev'}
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
          disabled={isLast && !hasNextChapter}
          className={navButton}
          aria-label={isLast ? 'Next chapter' : 'Next verse'}
        >
          {isLast && hasNextChapter ? `Ch. ${chapter + 1}` : 'Next'} ›
        </button>
      </div>

      {/* The verse in both translations. pan-y leaves vertical scrolling to the
          browser and hands horizontal drags to the swipe handler. */}
      <div
        className="group flex flex-col gap-3 touch-pan-y"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        onTouchCancel={() => (touchStart.current = null)}
        aria-live="polite"
      >
        {[
          { code: t1, tokens: current.text_1 },
          { code: t2, tokens: current.text_2 },
        ].map(({ code, tokens }, i) => (
          <section key={i} className="p-4 rounded-lg border border-zinc-800/70 bg-zinc-900/40">
            <h2 className="mb-2 flex justify-between text-xs font-mono text-zinc-500 select-none">
              <span>{code.toUpperCase()}</span>
              <span>{current.verse}</span>
            </h2>
            <p className="text-lg leading-relaxed">
              <VerseText tokens={tokens} />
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
