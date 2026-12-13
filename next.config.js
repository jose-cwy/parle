/** @type {import('next').NextConfig} */
// OneDrive on Windows can break the default `.next` folder (readlink EINVAL).
// Keep an alternate distDir for local Windows only; Vercel must use `.next`.
// Split dev vs build/start so `next build` cannot clobber a running `next dev`.
const { resolveWindowsDistDir } = require('./lib/parle/nextDistDir')
const windowsDistDir = resolveWindowsDistDir()

const nextConfig = {
  reactStrictMode: true,
  ...(windowsDistDir ? { distDir: windowsDistDir } : {}),
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ]
  },
  async redirects() {
    return [
      {
        source: '/settings',
        destination: '/chat',
        permanent: true,
      },
    ]
  },
}

module.exports = nextConfig
