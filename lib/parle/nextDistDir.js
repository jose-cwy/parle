function resolveWindowsDistDir(argv = process.argv, env = process.env, platform = process.platform) {
  if (env.VERCEL) return null
  const override = String(env.NEXT_DIST_DIR || '').trim()
  if (override) return override
  if (platform !== 'win32') return null
  const args = Array.isArray(argv) ? argv.map((part) => String(part)) : []
  if (args.some((part) => part === 'build' || part === 'start')) return '.cache/next-build'
  return '.cache/next-dev'
}

module.exports = { resolveWindowsDistDir }
