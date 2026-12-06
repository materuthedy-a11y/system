/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: process.env.NEXT_DIST_DIR || '.next',
  reactStrictMode: true,
  swcMinify: true,
  compress: true,
  // Keep standalone packaging for deployments, but allow local Windows builds
  // to skip symlink-based tracing when the OS does not permit creating symlinks.
  output: process.env.NEXT_OUTPUT_MODE === 'standard' ? undefined : 'standalone',

  async rewrites() {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002/api/v1';
    return [
      {
        source: '/api/v1/:path*',
        destination: `${apiUrl.replace(/\/$/, '')}/:path*`,
      },
    ];
  },
  
  images: {
    unoptimized: false,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**',
      },
      {
        protocol: 'http',
        hostname: 'localhost',
      },
    ],
  },

  headers: async () => {
    const isDev = process.env.NODE_ENV !== 'production';
    // Next 14 renders inline bootstrap scripts, so script-src keeps 'unsafe-inline' (no nonces yet).
    // The policy still blocks framing, plugins, foreign scripts/connections and base-tag hijacking.
    const contentSecurityPolicy = [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      `connect-src 'self'${isDev ? ' ws: wss:' : ''}`,
      "media-src 'self' blob:",
      "worker-src 'self'",
      "manifest-src 'self'",
      "frame-ancestors 'none'",
      // Only blob: — the export preview shows a PDF our own page downloaded from our API.
      "frame-src blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; ');
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: contentSecurityPolicy },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
        ],
      },
      {
        source: '/api/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'private, no-store, max-age=0, must-revalidate',
          },
        ],
      },
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
    ];
  },

  env: {
    NEXT_PUBLIC_API_URL: (() => {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL ||
        (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:3002/api/v1');
      if (process.env.NODE_ENV === 'production') {
        let parsed;
        try {
          parsed = new URL(apiUrl);
        } catch {
          throw new Error('Set NEXT_PUBLIC_API_URL to the deployed HTTPS backend URL ending in /api/v1.');
        }
        if (parsed.protocol !== 'https:' || parsed.pathname.replace(/\/$/, '') !== '/api/v1' || /localhost|127\.0\.0\.1|your[-_. ]?(domain|url)|example\.com|placeholder/i.test(apiUrl)) {
          throw new Error('NEXT_PUBLIC_API_URL must be a real HTTPS production API URL ending in /api/v1, not localhost or a placeholder.');
        }
      }
      return apiUrl;
    })(),
  },

  experimental: {
    serverComponentsExternalPackages: ['pdfkit'],
  },
};

module.exports = nextConfig;
