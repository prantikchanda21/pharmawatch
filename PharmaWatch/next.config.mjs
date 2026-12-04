/** @type {import('next').NextConfig} */
export default {
  poweredByHeader: false,
  // Self-hosting / Docker: PW_STANDALONE=1 npm run build
  ...(process.env.PW_STANDALONE === '1' ? { output: 'standalone' } : {}),
  // PGlite loads its WebAssembly build from node_modules at runtime.
  serverExternalPackages: [
    '@electric-sql/pglite',
    '@electric-sql/pglite-socket',
  ],
  // Files read with fs at runtime: migrations, the sample seed and the
  // prebuilt zero-config database snapshot.
  outputFileTracingIncludes: {
    '/api/**/*': [
      './db/*.sql',
      './data/sample/seed.sql.gz',
      './data/embedded/**/*',
      './node_modules/@electric-sql/pglite/dist/pglite.wasm',
      './node_modules/@electric-sql/pglite/dist/pglite.data',
      './node_modules/@electric-sql/pglite/dist/initdb.wasm',
      './node_modules/@electric-sql/pglite/dist/pg_trgm.tar.gz',
    ],
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Frame-Options', value: 'DENY' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
          {
            key: 'Content-Security-Policy',
            value:
              "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
          },
        ],
      },
    ];
  },
};
