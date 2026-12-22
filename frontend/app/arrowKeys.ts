// Shared by the chapter navigation and the small-screen verse view.

/** Tailwind's `md` breakpoint: the side-by-side grid shows at this width and up. */
export const WIDE_SCREEN_QUERY = '(min-width: 48rem)';

/**
 * Which way a keydown asks to move: "prev" for ←, "next" for →, or null when
 * the key should be left alone. Arrows are left alone with a modifier held
 * (Alt+← is the browser's Back), while typing or choosing in a form field,
 * and while a dialog such as search is open.
 */
export function arrowDirection(e: KeyboardEvent): 'prev' | 'next' | null {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return null;
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return null;

  const target = e.target;
  if (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.closest('input, textarea, select'))
  ) {
    return null;
  }
  if (document.querySelector('[aria-modal="true"]')) return null;

  return e.key === 'ArrowLeft' ? 'prev' : 'next';
}
