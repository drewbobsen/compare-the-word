import { NextRequest, NextResponse } from 'next/server';

// Content-Security-Policy with a fresh nonce per request (#33). Next.js reads
// the nonce from the CSP request header and adds it to the scripts it renders,
// so script-src needs no 'unsafe-inline': an injected script without the
// nonce won't run. 'strict-dynamic' lets those scripts load Next.js's other
// chunks. Pages must be rendered per request for this, which the root layout
// ensures.

// Start in report-only mode: violations are logged in the browser console but
// nothing is blocked. Once the live site shows no CSP warnings, set this to true.
const ENFORCE_CSP = false;

const isDev = process.env.NODE_ENV !== 'production';

function contentSecurityPolicy(nonce: string): string {
  return [
    "default-src 'self'",
    // The dev server also needs 'unsafe-eval' (React's debugging); production doesn't.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    // Styles keep 'unsafe-inline': adding a nonce here would switch it off,
    // and injected styles are a much smaller risk than scripts.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export function proxy(request: NextRequest) {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const nonce = btoa(String.fromCharCode(...bytes));

  const header = ENFORCE_CSP ? 'Content-Security-Policy' : 'Content-Security-Policy-Report-Only';
  const policy = contentSecurityPolicy(nonce);

  // On the request, so Next.js can find the nonce while rendering.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(header, policy);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set(header, policy);
  return response;
}

export const config = {
  matcher: [
    {
      // Pages only: not the API, Next.js's static files, or metadata files.
      source: '/((?!api|_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|icon-.*\.png|manifest.webmanifest|robots.txt|sitemap.xml).*)',
      // Prefetches return data, not HTML, so they need no policy.
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
