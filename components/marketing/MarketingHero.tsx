import Link from "next/link"
import Image from "next/image"
import { ArrowRight, Play, Rocket, Coins, Droplets, BarChart3, Settings2, Check } from "lucide-react"
import { MarketingHeroChart } from "./MarketingHeroChart"

const features=[
 {href:"/dashboard/create-token",icon:Coins,title:"Create Token",subtitle:"SPL & Token-2022"},
 {href:"/dashboard/launch",icon:Rocket,title:"Launch Token",subtitle:"Pump.fun & LaunchLab"},
 {href:"/dashboard/create-pool",icon:Droplets,title:"Add Liquidity",subtitle:"Raydium & PumpSwap"},
 {href:"/dashboard/volume",icon:BarChart3,title:"Volume Bot",subtitle:"Trading session tools"},
 {href:"#freeze",icon:Settings2,title:"Manage Tokens",subtitle:"Burn · Freeze · Update"},
]
export function MarketingHero() {
 return <div className="slx-wrap">
   <section className="slx-hero" aria-labelledby="slx-hero-heading">
     <div className="slx-art" aria-label="Illustrative Solana coin and decorative candlestick chart">
       <span className="slx-art-glow" aria-hidden="true"/><span className="slx-art-floor" aria-hidden="true"/>
       <MarketingHeroChart/>
       <span className="slx-coin-ring" aria-hidden="true"/>
       <Image className="slx-coin" src="/marketing/solana-coin.webp" alt="" width={620} height={622} loading="lazy" sizes="(max-width: 800px) 52vw, 35vw"/>
       <span className="slx-chart-badge"><span className="slx-bars" aria-hidden="true"><i/><i/><i/></span><span><strong>From Creation to Launch</strong></span></span>
     </div>
     <div className="slx-copy">
      <p className="slx-eyebrow">SOLANA TOKEN CREATION & LAUNCH TOOLS</p>
      <h1 id="slx-hero-heading"><span>Create · Launch · Manage</span><strong>Solana Tokens</strong></h1>
      <p className="slx-subtitle">Create Solana tokens, launch through Pump.fun or Raydium LaunchLab, add liquidity to compatible tokens, and manage them in one place.</p>
      <div className="slx-actions"><Link prefetch={false} href="/dashboard/volume" className="slx-button slx-button-primary"><Rocket size={25}/>Launch Volume Bot <ArrowRight size={21}/></Link><Link href="/dashboard" className="slx-button slx-button-secondary"><Play size={23} fill="currentColor"/>Open Dashboard</Link></div>
      <div className="slx-bullets"><span><Check size={15}/>SPL & Token-2022</span><span><Check size={15}/>Pump.fun & Raydium</span><span><Check size={15}/>Volume Bot tools</span></div>
     </div>
   </section>
   <nav aria-label="Explore five core features" id="features" className="slx-feature-grid">{features.map(({href,icon:Icon,title,subtitle})=><a key={title} href={href} className="slx-feature"><span className="slx-feature-icon"><Icon size={40} strokeWidth={1.9}/></span><span className="slx-feature-content"><strong>{title}</strong><span>{subtitle}</span></span></a>)}</nav>
 </div>
}
