import Image from "next/image"

type ProofImage = {
  src: string
  alt: string
  caption: string
  width: number
  height: number
}
const screenshots: Record<string,ProofImage> = {
  "solana-token-creator": {
    src: "/marketing/token-creator-ui.webp",
    alt: "Actual token creator wizard showing Classic SPL and Token-2022 program options, name, symbol, supply and image upload",
    caption: "Token creation wizard captured from the development application.",
    width: 718, height: 682,
  },
  "token-2022-creator": {
    src: "/marketing/token-creator-ui.webp",
    alt: "Actual token creation interface with Classic SPL and Token-2022 token program selection",
    caption: "Program selection in the actual development app. Token-2022 is an available option; this capture shows Classic SPL selected.",
    width: 718, height: 682,
  },
  "raydium-pool-creator": {
    src: "/marketing/raydium-pool-only-ui.webp",
    alt: "Actual Create Liquidity Pool wizard in CPMM pool-only mode, showing token address lookup and four setup stages",
    caption: "Raydium CPMM pool-only form, read-only development capture.",
    width: 660, height: 378,
  },
  "pump-fun-token-creator": {
    src: "/marketing/pumpfun-token-form-ui.webp",
    alt: "Actual pump.fun token launch form showing token name, symbol, description, image and review steps",
    caption: "Token details for a Pump.fun launch, read-only development capture.",
    width: 660, height: 582,
  },
}
export function hasProductScreenshot(slug: string): boolean {
  return Object.prototype.hasOwnProperty.call(screenshots,slug)
}
export function ProductScreenshot({slug}:{slug:string}) {
  const evidence=screenshots[slug]
  if (!evidence) return null
  return <figure className="sl-panel relative overflow-hidden border border-primary/30 bg-[#050e15] shadow-[0_15px_55px_-30px_hsl(174_100%_44%/.36)]">
    <div className="flex items-center justify-between gap-2 border-b border-border bg-[#071822] px-4 py-3">
      <span className="flex items-center gap-2 text-[10px] font-bold tracking-widest text-primary"><span className="h-2 w-2 rounded-full bg-primary"/>REAL APP PREVIEW</span>
      <span className="text-[10px] text-muted-foreground">NO TRANSACTION</span>
    </div>
    <div className="p-3 sm:p-4">
      <Image src={evidence.src} alt={evidence.alt} width={evidence.width} height={evidence.height}
        sizes="(max-width: 1023px) 90vw, 34vw" className="mx-auto h-auto w-full rounded-lg border border-[#1a4350]" priority />
    </div>
    <figcaption className="border-t border-border px-4 py-3 text-xs leading-5 text-muted-foreground">{evidence.caption} The screenshot was cropped for legibility; no token or liquidity transaction was submitted.</figcaption>
  </figure>
}
