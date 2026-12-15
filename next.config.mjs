/** @type {import('next').NextConfig} */
// Other sites can't put SLAB pages in a frame (stops click-jacking a signed-in rep). One exception: /yt.html,
// the app's YouTube player page, is framed by the app's own game screen (a local file, so not same-origin).
// It has no session or forms, only a YouTube embed.
const frameHeader = { key: 'X-Frame-Options', value: 'SAMEORIGIN' };
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000' },
  { key: 'Permissions-Policy', value: 'camera=(), geolocation=(), microphone=(self), payment=(self)' },
];

const nextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      { source: '/', headers: [frameHeader] },
      { source: '/:path((?!yt\\.html$).+)', headers: [frameHeader] },
    ];
  },
  // The homepage is a static page (public/home/index.html: the click-through story,
  // the generic app demo in public/home/demo/app.html, the form, the wall).
  // src/app/page.tsx (HomeV2) stays as the fallback if this rewrite is removed.
  async rewrites() {
    return { beforeFiles: [{ source: '/', destination: '/home/index.html' }] };
  },
  // Explicitly use webpack to avoid Turbopack issues
  turbopack: {},
  experimental: {
    serverActions: {
      bodySizeLimit: '400mb',
    },
  },
  // Optimize for Vercel Hobby plan memory limits
  webpack: (config, { isServer }) => {
    if (isServer) {
      // Reduce memory usage
      config.optimization = {
        ...config.optimization,
        moduleIds: 'deterministic',
        minimize: true,
      }
    }
    return config
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**',
      },
      {
        protocol: 'http',
        hostname: '**',
      },
    ],
  },
};

export default nextConfig;
