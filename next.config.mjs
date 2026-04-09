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
  serverExternalPackages: [
    '@solana/web3.js',
    '@solana/spl-token',
    'bs58',
    '@raydium-io/raydium-sdk-v2',
    'bn.js',
  ],
}

export default nextConfig
