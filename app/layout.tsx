import type { Metadata, Viewport } from "next"
import { Inter, JetBrains_Mono } from "next/font/google"
import "./globals.css"

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
})

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
})

export const metadata: Metadata = {
  title: "RaydiumPump — Free Solana Volume Bot | Raydium, pump.fun & DexScreener Token Launcher",
  description:
    "Free Solana volume bot used by top DexScreener tokens. Launch on pump.fun or Raydium, generate real trading volume with multi-wallet bots, manage freeze authority & recover funds. Raydium AMM, CLMM, CPMM & PumpSwap supported.",
  keywords: [
    "raydium", "raydium volume bot", "raydium dex", "raydium exchange", "raydium crypto",
    "pump fun", "pump swap", "pumpfun launch", "pump fun token",
    "solana volume bot", "solana trading bot", "solana token launcher",
    "volume bot", "volume bot crypto", "volume trading bot", "crypto volume bot",
    "dex volume bot", "dex trading bot",
    "dexscreener", "dex screener", "dexscreener token", "dexscreener crypto",
    "raydium sniper", "solana sniper bot", "jito bundle",
    "token launch solana", "create solana token", "SPL token creator",
    "raydium CPMM", "raydium AMM", "raydium CLMM",
    "freeze authority", "solana freeze thaw",
    "solana defi", "solana tools", "solana bot free",
  ],
  authors: [{ name: "RaydiumPump" }],
  metadataBase: new URL("https://raydiumPump.com"),
  alternates: { canonical: "/" },
  openGraph: {
    title: "RaydiumPump — Free Solana Volume Bot | Raydium, pump.fun & DexScreener",
    description:
      "Launch tokens on pump.fun or Raydium. Generate real DexScreener volume with multi-wallet bots. Manage freeze authority. Always free.",
    type: "website",
    siteName: "RaydiumPump",
    locale: "en_US",
    url: "https://raydiumPump.com",
  },
  twitter: {
    card: "summary_large_image",
    title: "RaydiumPump — Free Solana Volume Bot | DexScreener & Raydium",
    description: "Top DexScreener volume on pump.fun & Raydium. Multi-wallet trading bot, token launcher, freeze authority. Always free.",
    creator: "@raydiumPump",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-video-preview": -1, "max-image-preview": "large", "max-snippet": -1 },
  },
  icons: {
    icon: [
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/icon2', sizes: '48x48', type: 'image/png' },
      { url: '/icon', sizes: '192x192', type: 'image/png' },
      { url: '/icon3', sizes: '512x512', type: 'image/png' },
    ],
    apple: [
      { url: '/apple-icon', sizes: '180x180', type: 'image/png' },
    ],
    shortcut: '/favicon.svg',
  },
}

export const viewport: Viewport = {
  themeColor: "#00ffff",
  width: "device-width",
  initialScale: 1,
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "SoftwareApplication",
              name: "RaydiumPump",
              url: "https://raydiumPump.com",
              applicationCategory: "FinanceApplication",
              operatingSystem: "Web",
              description: "Free Solana volume bot and token launcher. Supports Raydium AMM, CLMM, CPMM, pump.fun, and PumpSwap.",
              offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
              featureList: [
                "Token launch on pump.fun and Raydium CPMM",
                "Multi-wallet volume trading bot",
                "Freeze/thaw authority management",
                "Session recovery with 6 checkpoints",
                "Jito MEV-protected bundles",
              ],
            }),
          }}
        />
      </head>
      <body className="font-sans bg-background text-foreground antialiased min-h-screen">
        {children}
      </body>
    </html>
  )
}
