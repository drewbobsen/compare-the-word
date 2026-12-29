// Shared by the server-rendered chapter grid and the client-side mobile view.

export interface DiffToken {
  text: string;
  has_diff: boolean;
}

export interface VerseDiffResponse {
  verse: number;
  /** One per translation shown, in column order; the first is the base. */
  texts: DiffToken[][];
}

/** A verse's diff tokens; differing words are underlined and light up together on hover. */
export function VerseText({ tokens }: { tokens: DiffToken[] }) {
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
}
