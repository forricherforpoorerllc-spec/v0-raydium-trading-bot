import {FreeToolPage} from "@/components/marketing/FreeToolPage"
import {LaunchCostCalculator} from "@/components/marketing/LaunchCostCalculator"
import type {LaunchFeeOption} from "@/lib/marketing/launch-budget"
import {getPublicTool} from "@/lib/marketing/public-tool-content"
import {createMarketingMetadata} from "@/lib/marketing/metadata"
import {seoTargets} from "@/lib/marketing/seo-targets"
import {mintOnlyPlatformFeeSol,launchPlatformFeeSol,LAUNCH_ADDITIONAL_WALLET_FEE_LAMPORTS} from "@/src/launch/launchPricing"
const slug="solana-token-cost-calculator"
const tool=getPublicTool(slug)
export const metadata=createMarketingMetadata({path:"/"+slug,title:seoTargets[slug].seoTitle,description:seoTargets[slug].seoDescription})
const options:LaunchFeeOption[]=[
  {id:"spl",label:"Classic SPL Token Creator",platformFeeSol:mintOnlyPlatformFeeSol("spl"),href:"/dashboard/create-token"},
  {id:"token2022",label:"Token-2022 Creator",platformFeeSol:mintOnlyPlatformFeeSol("token2022"),href:"/dashboard/create-token"},
  {id:"pumpfun",label:"Pump.fun Token Launch",platformFeeSol:launchPlatformFeeSol("pumpfun"),href:"/dashboard/pumpfun",creatorBuy:true,buyers:"optional-fixed"},
  {id:"launchlab",label:"Raydium LaunchLab Token Launch",platformFeeSol:launchPlatformFeeSol("launchlab"),href:"/dashboard/launchlab",creatorBuy:true},
  {id:"raydium-cpmm",label:"Raydium CPMM Pool Creation",platformFeeSol:launchPlatformFeeSol("raydium-cpmm"),href:"/dashboard/create-pool?mode=pool",liquidity:true},
  {id:"raydium-amm-v4",label:"Raydium AMM V4 Pool + Initial Buy",platformFeeSol:launchPlatformFeeSol("raydium-amm-v4"),href:"/dashboard/create-pool?mode=pool%2Bsnipe",liquidity:true,buyers:"required-variable"},
  {id:"pumpswap",label:"PumpSwap Pool Creation",platformFeeSol:launchPlatformFeeSol("pumpswap"),href:"/dashboard/pumpswap",liquidity:true},
]
export default function Page(){return <FreeToolPage slug={slug}><LaunchCostCalculator options={options} walletFeeSol={LAUNCH_ADDITIONAL_WALLET_FEE_LAMPORTS/1e9}/></FreeToolPage>}
