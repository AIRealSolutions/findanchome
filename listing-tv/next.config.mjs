/** @type {import('next').NextConfig} */
const nextConfig = {
  async rewrites() {
    // The TV page is a single lightweight static HTML file (no React) so the Pi stays fast.
    return [{ source: '/display/:slug', destination: '/display.html' }];
  },
  async headers() {
    const frame = process.env.EMBED_ORIGINS || "https://findanchome.com https://www.findanchome.com";
    return [
      { source: '/display.html', headers: [{ key: 'Cache-Control', value: 'public, max-age=300' }] },
      // Let the findanchome.com property pages embed the Q&A chat in an iframe.
      { source: '/ask/:slug', headers: [{ key: 'Content-Security-Policy', value: `frame-ancestors 'self' ${frame}` }] },
    ];
  },
};

export default nextConfig;
