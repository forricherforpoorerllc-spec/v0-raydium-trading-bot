/** @type {import('next').NextConfig} */
const nextConfig = {
  // Ignore the bot source files during Next.js build
  experimental: {},
  typescript: {
    ignoreBuildErrors: false,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
}

export default nextConfig
