import { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Page not found | CompareTheWord',
  robots: { index: false },
};

// Shown for unknown paths, and for comparisons naming a book, chapter or
// translation that doesn't exist (#24).
export default function NotFound() {
  return (
    <div className="flex flex-col items-center justify-center h-screen gap-4 bg-zinc-950 text-zinc-300 font-sans p-8 text-center">
      <h1 className="font-bold text-lg tracking-tight text-zinc-100">COMPARETHEWORD</h1>
      <p className="text-zinc-400">
        We couldn&rsquo;t find that page. The book, chapter or translation in the link may not exist.
      </p>
      <Link
        href="/"
        className="text-sm text-zinc-500 hover:text-zinc-300 decoration-zinc-700 underline underline-offset-4 transition-colors duration-200"
      >
        Go to the start page
      </Link>
    </div>
  );
}
