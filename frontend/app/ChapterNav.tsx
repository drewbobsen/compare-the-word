'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChapterLink, chapterHref } from './comparison';
import { WIDE_SCREEN_QUERY, arrowDirection } from './arrowKeys';

interface Props {
  prev: ChapterLink | null;
  next: ChapterLink | null;
  translations: string[];
  /** Where it sits: "top" above the verses, "bottom" after them. */
  position: 'top' | 'bottom';
}

/**
 * Previous/next chapter links for the side-by-side view, crossing into the
 * neighbouring book at either end. The bottom copy also listens for ← / →, so
 * one key press moves one chapter. On small screens the verse view handles
 * the arrow keys instead.
 */
export default function ChapterNav({ prev, next, translations, position }: Props) {
  const router = useRouter();
  const prevHref = prev && chapterHref(prev, translations);
  const nextHref = next && chapterHref(next, translations);

  const handlesKeys = position === 'bottom';

  useEffect(() => {
    if (!handlesKeys) return;
    const wide = window.matchMedia(WIDE_SCREEN_QUERY);
    const onKeyDown = (e: KeyboardEvent) => {
      if (!wide.matches) return;
      const direction = arrowDirection(e);
      const href = direction === 'prev' ? prevHref : direction === 'next' ? nextHref : null;
      if (!href) return;
      e.preventDefault();
      router.push(href);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlesKeys, router, prevHref, nextHref]);

  const linkClass =
    'flex items-center gap-2 px-4 py-2 rounded-md border border-zinc-800 bg-zinc-900 text-sm text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100 transition-colors';

  return (
    <nav
      aria-label={position === 'top' ? 'Chapters' : 'Chapters (end of chapter)'}
      className={`hidden md:flex justify-between gap-4 ${position === 'top' ? 'mb-6' : 'mt-10'}`}
    >
      {prev && prevHref ? (
        <Link href={prevHref} className={linkClass} title="Previous chapter (←)" rel="prev">
          ‹ {prev.label}
        </Link>
      ) : (
        <span />
      )}
      {next && nextHref ? (
        <Link href={nextHref} className={linkClass} title="Next chapter (→)" rel="next">
          {next.label} ›
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}
