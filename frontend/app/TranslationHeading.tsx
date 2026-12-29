import Link from 'next/link';
import { MIN_TRANSLATIONS, chapterHref, withBase } from './comparison';

interface Props {
  book: string;
  chapter: number;
  translations: string[];
  /** Which of `translations` this heading is for. */
  index: number;
}

/**
 * A translation's code. With more than two shown, it also marks the base
 * translation and lets any other one take its place. With only two there's
 * nothing to choose: the differences are the same either way round.
 */
export default function TranslationHeading({ book, chapter, translations, index }: Props) {
  const code = translations[index].toUpperCase();
  if (translations.length <= MIN_TRANSLATIONS) return <span>{code}</span>;

  return (
    <span className="flex flex-wrap items-baseline gap-x-2">
      <span className="text-zinc-300">{code}</span>
      {index === 0 ? (
        <span title="The other translations are compared with this one">Base</span>
      ) : (
        <Link
          href={chapterHref({ book, chapter }, withBase(translations, index))}
          // Same chapter, so stay where the reader is.
          scroll={false}
          prefetch={false}
          rel="nofollow"
          aria-label={`Make ${code} the base translation`}
          className="underline underline-offset-4 decoration-zinc-700 hover:text-zinc-300 transition-colors"
        >
          Make base
        </Link>
      )}
    </span>
  );
}
