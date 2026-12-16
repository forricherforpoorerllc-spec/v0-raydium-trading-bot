/** Planned brand identity, isolated from the live root layout until release. */
export const marketingSite = Object.freeze({
  name: "Solana Launch Tools",
  origin: "https://solanalaunchtools.com",
  legacyOrigin: "https://raydiumpump.com",
  description: "Create and manage supported Solana tokens, launch on supported platforms, and explore liquidity and token management tools.",
  locale: "en_US",
  language: "en",
})

export function marketingUrl(path: string): string {
  if (!path.startsWith("/") || path.startsWith("//") || /[?#\\]/.test(path)) throw new Error("Expected canonical relative path")
  return new URL(path, marketingSite.origin).href
}
