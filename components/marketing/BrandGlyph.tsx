type BrandGlyphProps = {
  className?: string
  width?: number
  height?: number
}

/** The same three-bar mark is used in the header and generated brand images. */
export function BrandGlyph({ className, width = 90, height = 76 }: BrandGlyphProps) {
  return <svg aria-hidden="true" className={className} width={width} height={height} viewBox="0 0 90 76" fill="none">
    <defs>
      <linearGradient id="slx-brand-cyan" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#00ffcc"/><stop offset="1" stopColor="#08b6e9"/></linearGradient>
      <linearGradient id="slx-brand-mid" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#b865fd"/><stop offset="1" stopColor="#00cef0"/></linearGradient>
      <linearGradient id="slx-brand-purple" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#ee5de0"/><stop offset="1" stopColor="#9a5df8"/></linearGradient>
    </defs>
    <path d="M25 4H82L67 21H10Z" fill="url(#slx-brand-cyan)"/>
    <path d="M9 29H66L81 46H24Z" fill="url(#slx-brand-mid)"/>
    <path d="M23 54H80L65 71H8Z" fill="url(#slx-brand-purple)"/>
  </svg>
}
