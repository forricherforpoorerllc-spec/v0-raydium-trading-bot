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
  title: "RayVolume — Free Solana Volume Bot | Raydium & pump.fun Token Launcher",
  description:
    "The most powerful free Solana volume bot. Launch tokens on pump.fun or Raydium CPMM, generate organic trading volume with multi-wallet bots, manage freeze authority, and recover funds. Supports Raydium AMM, CLMM, CPMM & PumpSwap.",
  keywords: [
    "raydium", "raydium volume bot", "raydium dex", "raydium exchange", "raydium crypto",
    "pump fun", "pump swap", "pumpfun launch", "pump fun token",
    "solana volume bot", "solana trading bot", "solana token launcher",
    "volume bot", "volume bot crypto", "volume trading bot", "crypto volume bot",
    "dex volume bot", "dex trading bot",
    "raydium sniper", "solana sniper bot", "jito bundle",
    "token launch solana", "create solana token", "SPL token creator",
    "raydium CPMM", "raydium AMM", "raydium CLMM",
    "freeze authority", "solana freeze thaw",
    "solana defi", "solana tools", "solana bot free",
  ],
  authors: [{ name: "RayVolume" }],
  metadataBase: new URL("https://rayvolume.com"),
  alternates: { canonical: "/" },
  openGraph: {
    title: "RayVolume — Free Solana Volume Bot & Token Launcher",
    description:
      "Launch tokens on pump.fun or Raydium. Generate organic volume with multi-wallet trading. Manage freeze authority. All free, all on-chain.",
    type: "website",
    siteName: "RayVolume",
    locale: "en_US",
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "RayVolume — Solana Volume Bot" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "RayVolume — Free Solana Volume Bot",
    description: "Launch, trade & manage Solana tokens. Raydium + pump.fun + PumpSwap. Always free.",
    images: ["/og-image.png"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-video-preview": -1, "max-image-preview": "large", "max-snippet": -1 },
  },
  icons: {
    icon: [
      { url: '/favicon.svg', type: 'image/svg+xml' },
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
              name: "RayVolume",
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
