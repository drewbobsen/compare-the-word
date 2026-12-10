import { MetadataRoute } from 'next';
import { fetchJson } from './api';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
    // If the API is unavailable, fall back to a sitemap with just the homepage.
    const books = (await fetchJson<{ book: string }[]>('/api/books', { cache: 'force-cache' })) ?? [];

    const routes: MetadataRoute.Sitemap = [
        {
            url: 'https://comparetheword.app',
            lastModified: new Date(),
            changeFrequency: 'monthly',
            priority: 1,
        }
    ];

    books.forEach((book: {book: string})=> {
        routes.push({
            url: `https://comparetheword.app/?book=${book.book}&amp;chapter=1&amp;t1=kjv&amp;t2=web`,
            lastModified: new Date(),
            changeFrequency: 'monthly',
            priority: 0.8,
        });
    });

    return routes;
}