import { MetadataRoute } from 'next';
import { fetchJson } from './api';
import { DEFAULT_CHAPTER, defaultTranslations } from './defaults';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
    // If the API is unavailable, fall back to a sitemap with just the homepage.
    const [books, translations] = await Promise.all([
        fetchJson<{ book: string }[]>('/api/books', { cache: 'force-cache' }),
        fetchJson<{ code: string }[]>('/api/translations', { cache: 'force-cache' }),
    ]);
    const [t1, t2] = defaultTranslations(translations?.map((t) => t.code));

    const routes: MetadataRoute.Sitemap = [
        {
            url: 'https://comparetheword.app',
            lastModified: new Date(),
            changeFrequency: 'monthly',
            priority: 1,
        }
    ];

    (books ?? []).forEach((book: {book: string})=> {
        routes.push({
            // Next.js puts `url` into <loc> without XML-escaping it, so the `&`s
            // must be written as `&amp;` here. A plain `&` makes the sitemap invalid XML.
            url: `https://comparetheword.app/?book=${book.book}&amp;chapter=${DEFAULT_CHAPTER}&amp;t1=${t1}&amp;t2=${t2}`,
            lastModified: new Date(),
            changeFrequency: 'monthly',
            priority: 0.8,
        });
    });

    return routes;
}