import {FreeToolPage} from "@/components/marketing/FreeToolPage"
import {LaunchCostCalculator,type LaunchFeeOption} from "@/components/marketing/LaunchCostCalculator"
import {getPublicTool} from "@/lib/marketing/public-tool-content"
import {createMarketingMetadata} from "@/lib/marketing/metadata"
import {seoTargets} from "@/lib/marketing/seo-targets"
import {mintOnlyPlatformFeeSol,launchPlatformFeeSol,LAUNCH_ADDITIONAL_WALLET_FEE_LAMPORTS} from "@/src/launch/launchPricing"
const slug="solana-token-cost-calculator"
const tool=getPublicTool(slug)
export const metadata=createMarketingMetadata({path:"/"+slug,title:seoTargets[slug].seoTitle,description:tool.desc})
const options:LaunchFeeOption[]=[
  {id:"spl",label:"Classic SPL Token Creator",kind:"mint",platformFeeSol:mintOnlyPlatformFeeSol("spl"),href:"/dashboard/create-token",additionalBuyerOption:false},
  {id:"token2022",label:"Token-2022 Creator",kind:"mint",platformFeeSol:mintOnlyPlatformFeeSol("token2022"),href:"/dashboard/create-token",additionalBuyerOption:false},
  {id:"pumpfun",label:"Pump.fun Token Launch",kind:"launch",platformFeeSol:launchPlatformFeeSol("pumpfun"),href:"/dashboard/pumpfun",additionalBuyerOption:true},
  {id:"launchlab",label:"Raydium LaunchLab Token Launch",kind:"launch",platformFeeSol:launchPlatformFeeSol("launchlab"),href:"/dashboard/launchlab",additionalBuyerOption:true},
  {id:"raydium-cpmm",label:"Raydium CPMM Pool Creation",kind:"pool",platformFeeSol:launchPlatformFeeSol("raydium-cpmm"),href:"/dashboard/create-pool?mode=pool",additionalBuyerOption:false},
  {id:"pumpswap",label:"PumpSwap Pool Creation",kind:"pool",platformFeeSol:launchPlatformFeeSol("pumpswap"),href:"/dashboard/pumpswap",additionalBuyerOption:false},
]
export default function Page(){return <FreeToolPage slug={slug}><LaunchCostCalculator options={options} walletFeeSol={LAUNCH_ADDITIONAL_WALLET_FEE_LAMPORTS/1e9}/></FreeToolPage>}
