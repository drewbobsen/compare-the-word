import type { MetadataRoute } from 'next';

// Web app manifest: lets Chrome (and others) offer "Install app". Icons are
// rendered from icon.svg on the app's dark background; the maskable one has
// extra padding so Android's circle/squircle crop doesn't cut into the letters.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Compare the Word',
    short_name: 'CompareTheWord',
    description: 'Compare the different versions of the Bible.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#0a0a0a',
    theme_color: '#0a0a0a',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
