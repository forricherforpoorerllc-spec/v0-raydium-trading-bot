import type { Metadata, Viewport } from "next"
import { Inter, JetBrains_Mono } from "next/font/google"
import "./globals.css"
import { marketingSite } from "@/lib/marketing/site-config"

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
})

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
})

export const metadata: Metadata = {
  title: { default: "Solana Launch Tools", template: "%s | Solana Launch Tools" },
  description: marketingSite.description,
  metadataBase: new URL(marketingSite.origin),
  robots: { index: false, follow: false },
  openGraph: { type: "website", siteName: marketingSite.name, locale: marketingSite.locale },
  twitter: { card: "summary_large_image" },
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/icon2", sizes: "48x48", type: "image/png" },
      { url: "/icon", sizes: "192x192", type: "image/png" },
      { url: "/icon3", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-icon", sizes: "180x180", type: "image/png" }],
    shortcut: "/favicon.svg",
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
