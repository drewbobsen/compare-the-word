export const API_URL = process.env.INTERNAL_API_URL || "http://api:8080";

/**
 * Fetches JSON from the API. Returns null instead of throwing when the API is
 * unreachable or responds with an error, so callers can render a fallback.
 */
export async function fetchJson<T>(path: string, init?: RequestInit): Promise<T | null> {
  try {
    const res = await fetch(`${API_URL}${path}`, init);
    if (!res.ok) {
      console.error(`API request failed: ${path} (${res.status})`);
      return null;
    }
    return (await res.json()) as T;
  } catch (err) {
    console.error(`API request failed: ${path}`, err);
    return null;
  }
}
