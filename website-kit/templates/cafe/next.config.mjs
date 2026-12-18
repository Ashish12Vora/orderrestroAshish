const security = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
];
export default {
  output: "standalone",
  poweredByHeader: false,
  compress: true,
  async redirects() {
    return [{ source: '/order', destination: '/menu', permanent: true }];
  },
  async headers() {
    return [
      { source: '/:path*', headers: security },
      { source: '/photos/:file*', headers: [{ key: 'Cache-Control', value: 'public, max-age=2592000, stale-while-revalidate=86400' }] },
    ];
  },
};
