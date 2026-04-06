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
  title: "RayVolume — Raydium Volume Bot",
  description:
    "The most powerful Raydium volume bot on Solana. Boost your token's trading volume and maker count with automated multi-wallet trading strategies.",
  keywords: ["Raydium", "Solana", "volume bot", "trading bot", "DeFi", "SOL"],
  authors: [{ name: "RayVolume" }],
  openGraph: {
    title: "RayVolume — Raydium Volume Bot",
    description: "Boost your Solana token's volume and maker count with automated trading.",
    type: "website",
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
      <body className="font-sans bg-background text-foreground antialiased min-h-screen">
        {children}
      </body>
    </html>
  )
}
