import type { NextConfig } from "next";

// The Content-Security-Policy is set per request in proxy.ts, since it
// carries a fresh nonce each time (#33).
const securityHeaders = [
  // Clickjacking protection for browsers that ignore frame-ancestors (and while the CSP is report-only).
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
  // HSTS is left to nginx-proxy / Cloudflare, which terminate TLS, to avoid sending it twice.
];

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  async rewrites() {
    const apiUrl = process.env.INTERNAL_API_URL || "http://api:8080";
    return [
      {
        source: "/api/:path*",
        destination: `${apiUrl}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
