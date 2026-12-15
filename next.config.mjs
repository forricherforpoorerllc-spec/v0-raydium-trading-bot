/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {},
  typescript: {
    ignoreBuildErrors: false,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  // Allow importing from src/ in API routes
  webpack: (config, { isServer }) => {
    if (isServer) {
      config.externals = config.externals || []
      // Keep native node modules external on the server
      config.externals.push({
        'keypress': 'commonjs keypress',
        'prompt-sync': 'commonjs prompt-sync',
      })
    }
    return config
  },
  async rewrites() {
    // Only the configured owner entry is externally routable. The direct
    // /admin-console pathname remains blocked by the middleware.
    const alias = process.env.OWNER_CONSOLE_PATH?.trim()
    if (!alias || !/^[A-Za-z0-9][A-Za-z0-9_-]{2,80}$/.test(alias)) return []
    return [{ source: `/${alias}`, destination: '/admin-console' }]
  },
  serverExternalPackages: [
    '@solana/web3.js',
    '@solana/spl-token',
    'bs58',
    '@raydium-io/raydium-sdk-v2',
    'bn.js',
  ],
}

export default nextConfig
